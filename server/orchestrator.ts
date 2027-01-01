import type { DatabaseSync } from 'node:sqlite';
import {
  decryptSecret,
  detectSensitiveIdentityData,
  inspectForPromptInjection,
  safeId,
} from './security.ts';
import {
  analyzeDependencyGraph,
  type DependencyEdge,
  type GraphTaskNode,
} from './dependencies.ts';
import {
  buildDraftMessage,
  computePriorityFromDeadline,
  detectLanguage,
  detectOrderingCue,
  extractDurationMinutes,
  extractMultilingualDate,
  extractMultilingualTime,
  localizedGreetingNote,
  offsetISO,
  resolveAutoDueDateTime,
  type LanguageCode,
} from './multilingual.ts';
import {
  assertGoogleAppAllowed,
  GOOGLE_APP_LABELS,
  type GoogleAppKey,
} from './google.ts';
import {
  extractScheduleIntakeAnswers,
  formatScheduleIntakeReply,
  generateStudentDailyPlanBlocks,
  getMissingScheduleQuestions,
  shouldHandleStudentScheduleFlow,
} from './scheduleBuilder.ts';

export type AgentName =
  | 'Planner'
  | 'Research'
  | 'Scheduler'
  | 'Communication'
  | 'Memory'
  | 'Verification';

export interface AgentStepLog {
  id: string;
  agent: AgentName;
  action: string;
  tool?: string;
  status: 'completed' | 'waiting_approval' | 'warning' | 'failed';
  detail: string;
  timestamp: string;
}

export interface VerifiedSourceRef {
  title: string;
  jurisdiction: string;
  sourceUrl: string;
  verifiedAt: string;
  notes: string;
}

export interface OrchestratorInput {
  db: DatabaseSync;
  userId: string;
  conversationId: string;
  messageId: string;
  prompt: string;
  mode: 'normal' | 'agent';
  idempotencyKey?: string;
  languageOverride?: 'auto' | LanguageCode;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  userProfile: {
    name: string;
    timezone: string;
    workStart: string;
    workEnd: string;
  };
  defaultPriority: 'low' | 'medium' | 'high';
  defaultCategory: string;
}

export interface OrchestratorOutput {
  runId: string;
  reusedIdempotent: boolean;
  replyText: string;
  suggestedTitle: string;
  detectedLanguage: LanguageCode;
  languageLabel: string;
  tasks: Array<Record<string, unknown>>;
  dependencies: Array<Record<string, unknown>>;
  reminders: Array<Record<string, unknown>>;
  plans: Array<Record<string, unknown>>;
  drafts: Array<Record<string, unknown>>;
  approvals: Array<Record<string, unknown>>;
  agentRun: Record<string, unknown>;
}

function cleanSnippet(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^(?:from|notes? from|summary from)\s+[^:\n]{2,45}:\s*/i, '')
    .replace(/^(?:also\s+|and\s+|then\s+|please\s+)/i, '')
    .replace(/^(?:i\s+need\s+to|i\s+have\s+to|i\s+should|i\s+must|we\s+need\s+to|need\s+to|have\s+to|attend)\s+/i, (m) =>
      /^attend/i.test(m) ? 'Attend ' : ''
    )
    .replace(/^(?:remind\s+me\s+to|commander\s+to|reminder\s+to|remainder\s+to|don'?t\s+forget\s+to)\s+/i, '')
    .replace(/\b(?:at|by|on|for)\s*\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, '')
    .replace(/\b(?:at|by|on|for)\s*([01]?\d|2[0-3]):[0-5]\d\b/gi, '')
    .replace(/\b\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, '')
    .replace(/\((?:high|medium|low)\s+priority\)/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:on|at|by|for|in|to)$/i, '')
    .replace(/[.,;:]+$/, '')
    .trim();
  if (!cleaned) return '';
  const capped = cleaned.length > 88 ? `${cleaned.slice(0, 85).trimEnd()}...` : cleaned;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

function inferPriority(text: string, fallback: 'low' | 'medium' | 'high'): 'low' | 'medium' | 'high' {
  if (/\b(urgent|asap|critical|high priority|must|important|p1|passport|visa|expiry)\b/i.test(text)) {
    return 'high';
  }
  if (/\b(low priority|whenever|optional|later|p3)\b/i.test(text)) return 'low';
  return fallback;
}

function inferCategory(text: string, fallback: string): string {
  if (/\b(ejari|visa|passport|emirates id|government|license|bank|document)\b/i.test(text)) {
    return 'Admin & Legal';
  }
  if (/\b(flight|hotel|book|travel|trip|airport)\b/i.test(text)) return 'Travel';
  if (/\b(client|proposal|invoice|contract|pricing)\b/i.test(text)) return 'Client';
  if (/\b(meeting|sync|call|email|whatsapp|follow[- ]?up|office)\b/i.test(text)) {
    return 'Operations';
  }
  if (/\b(design|qa|figma|ui|review)\b/i.test(text)) return 'Design';
  if (/\b(code|bug|api|deploy|build|release)\b/i.test(text)) return 'Product';
  return fallback;
}

function inferDuration(text: string): number {
  const parsed = extractDurationMinutes(text);
  if (parsed) return Math.min(480, Math.max(10, parsed));
  if (/\b(passport|visa|ejari|emirates id|bank)\b/i.test(text)) return 90;
  if (/\b(flight|book|hotel)\b/i.test(text)) return 30;
  if (/\b(email|whatsapp|call|remind|follow[- ]?up)\b/i.test(text)) return 20;
  if (/\b(meeting|sync|review|collect)\b/i.test(text)) return 45;
  return 45;
}

function buildTitle(prompt: string): string {
  const words = prompt.replace(/\s+/g, ' ').trim().split(' ').slice(0, 5);
  if (words.length === 0) return 'New conversation';
  const base = words.join(' ');
  const titled = base.charAt(0).toUpperCase() + base.slice(1);
  return prompt.trim().split(/\s+/).length > 5 ? `${titled}…` : titled;
}

function readOptionalProviderKey(db: DatabaseSync, userId: string): {
  provider: 'openai' | 'gemini';
  apiKey: string;
} | null {
  const rows = db
    .prepare(
      'SELECT provider, encrypted_value, iv, auth_tag FROM api_secrets WHERE user_id = ? AND provider IN (?, ?)'
    )
    .all(userId, 'openai', 'gemini') as Array<{
    provider: 'openai' | 'gemini';
    encrypted_value: string;
    iv: string;
    auth_tag: string;
  }>;

  for (const r of rows) {
    try {
      const apiKey = decryptSecret(r.encrypted_value, r.iv, r.auth_tag);
      if (apiKey.length >= 10) return { provider: r.provider, apiKey };
    } catch {
      // Ignore unreadable secret entry safely.
    }
  }
  if (process.env.OPENAI_API_KEY) {
    return { provider: 'openai', apiKey: process.env.OPENAI_API_KEY };
  }
  if (process.env.GEMINI_API_KEY) {
    return { provider: 'gemini', apiKey: process.env.GEMINI_API_KEY };
  }
  return null;
}

async function tryEnhanceReplyWithLLM(params: {
  creds: { provider: 'openai' | 'gemini'; apiKey: string };
  objective: string;
  structuredSummary: string;
  language: LanguageCode;
}): Promise<string | null> {
  const { creds, objective, structuredSummary, language } = params;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const langName = language === 'ta' ? 'Tamil' : language === 'hi' ? 'Hindi' : 'English';
    const sys =
      'You are SHIELD (Smart Human Intelligence & Execution Layer), a concise, safety-first AI personal agent. Think. Plan. Protect. Execute. Summarize the verified plan/actions clearly in 2-4 sentences. Never invent government rules, never claim external actions have been executed, and always respect approval gates.';
    const user = `Objective: ${objective}\nLanguage: ${langName}\nVerified structured outcome:\n${structuredSummary}`;

    if (creds.provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          temperature: 0.2,
          messages: [
            { role: 'system', content: sys },
            { role: 'user', content: user },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      return json.choices?.[0]?.message?.content?.trim() || null;
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
        creds.apiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `${sys}\n\n${user}` }] }],
        }),
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function runMultiAgentOrchestrator(
  input: OrchestratorInput
): Promise<OrchestratorOutput> {
  const { db, userId, conversationId, messageId, mode, idempotencyKey, userProfile } = input;
  const nowIso = new Date().toISOString();

  // Idempotency guard: if an exact run already exists for this user, return it without duplicating tasks
  if (idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM agent_runs WHERE user_id = ? AND idempotency_key = ?')
      .get(userId, idempotencyKey) as Record<string, unknown> | undefined;
    if (existing) {
      return {
        runId: String(existing.id),
        reusedIdempotent: true,
        replyText: 'This request was already processed (idempotent guard prevented duplicate tasks).',
        suggestedTitle: buildTitle(input.prompt),
        detectedLanguage: 'en',
        languageLabel: 'English',
        tasks: [],
        dependencies: [],
        reminders: [],
        plans: [],
        drafts: [],
        approvals: [],
        agentRun: deserializeAgentRun(existing),
      };
    }
  }

  // Security: prompt injection inspection BEFORE any agent runs
  const injection = inspectForPromptInjection(input.prompt);
  const safePrompt = injection.sanitizedText;
  const sensitiveHits = detectSensitiveIdentityData(safePrompt);

  const detected = detectLanguage(safePrompt);
  const language: LanguageCode = 'en';

  const runId = safeId('run');
  const agentsUsed: AgentName[] = [];
  const steps: AgentStepLog[] = [];
  const reasoningSummary: string[] = [];
  const clarifications: string[] = [];
  const sources: VerifiedSourceRef[] = [];
  const errors: string[] = [];

  const createdTasks: Array<Record<string, unknown>> = [];
  const createdDeps: Array<Record<string, unknown>> = [];
  const createdReminders: Array<Record<string, unknown>> = [];
  const createdPlans: Array<Record<string, unknown>> = [];
  const createdDrafts: Array<Record<string, unknown>> = [];
  const createdApprovals: Array<Record<string, unknown>> = [];

  const addStep = (
    agent: AgentName,
    action: string,
    status: AgentStepLog['status'],
    detail: string,
    tool?: string
  ) => {
    if (!agentsUsed.includes(agent)) agentsUsed.push(agent);
    steps.push({
      id: safeId('stp'),
      agent,
      action,
      tool,
      status,
      detail,
      timestamp: new Date().toISOString(),
    });
  };

  if (injection.flagged) {
    errors.push(`Prompt-injection pattern detected and neutralized (${injection.reasons.join(', ')}).`);
    reasoningSummary.push('Untrusted directive patterns were stripped; approval gates remain strictly enforced.');
    addStep(
      'Verification',
      'Prompt-injection safety check',
      'warning',
      `Neutralized: ${injection.reasons.join(', ')}. No unauthorized action permitted.`,
      'security.inspectForPromptInjection'
    );
  }

  if (sensitiveHits.length > 0) {
    reasoningSummary.push(`Sensitive identity pattern detected (${sensitiveHits.join(', ')}); excluded from automatic memory.`);
    addStep(
      'Memory',
      'Sensitive data filter',
      'warning',
      `Blocked automatic memory storage for: ${sensitiveHits.join(', ')}.`,
      'security.detectSensitiveIdentityData'
    );
  }

  // ---- Agent 5: Memory Agent ----
  const userMemories = db
    .prepare('SELECT category, label, content FROM memories WHERE user_id = ? AND consent_given = 1 ORDER BY updated_at DESC LIMIT 12')
    .all(userId) as Array<{ category: string; label: string; content: string }>;

  const relevantMemories = userMemories.filter((m) => {
    const tokens = safePrompt.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
    const hay = `${m.category} ${m.label} ${m.content}`.toLowerCase();
    return (
      m.category === 'work_routines' ||
      m.category === 'preferred_languages' ||
      m.category === 'timezone' ||
      tokens.some((tok) => hay.includes(tok))
    );
  });

  if (relevantMemories.length > 0) {
    addStep(
      'Memory',
      'Retrieve consented user memories',
      'completed',
      `Loaded ${relevantMemories.length} relevant consented memory item(s) (${relevantMemories
        .map((m) => m.label)
        .slice(0, 3)
        .join(', ')}).`,
      'memory.query'
    );
    reasoningSummary.push(`Applied ${relevantMemories.length} consented preference(s) to scheduling and tone.`);
  }

  // Explicit memory save request (only with consent + never sensitive data)
  if (/\bremember (that|my|i prefer)\b/i.test(safePrompt) && sensitiveHits.length === 0) {
    const memContent = safePrompt.replace(/^.*?\bremember\s+(?:that\s+)?/i, '').trim().slice(0, 200);
    if (memContent.length >= 4) {
      const memId = safeId('mem');
      db.prepare(`
        INSERT INTO approvals (id, user_id, run_id, action_type, target_summary, payload_json, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(
        safeId('apr'),
        userId,
        runId,
        'save_memory',
        `Save preference to Memory: "${memContent}"`,
        JSON.stringify({ id: memId, category: 'preferences', label: 'User preference', content: memContent }),
        nowIso
      );
      const aprRow = db
        .prepare('SELECT * FROM approvals WHERE user_id = ? AND run_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(userId, runId) as Record<string, unknown>;
      createdApprovals.push(deserializeApproval(aprRow));
      addStep(
        'Memory',
        'Request consent before saving memory',
        'waiting_approval',
        `Awaiting confirmation to store "${memContent}".`,
        'approval.create'
      );
    }
  }

  // ---- Agent 2: Research Agent (Verified official rules ONLY) ----
  const lower = safePrompt.toLowerCase();
  const mentionsGovProcedure =
    /\b(ejari|emirates id|uae visa|residence visa|passport|visa|tenancy contract|icp|gdrfa)\b/i.test(
      safePrompt
    );

  if (mentionsGovProcedure) {
    const allRules = db
      .prepare('SELECT * FROM verified_rules')
      .all() as Array<{
      id: string;
      rule_key: string;
      jurisdiction: string;
      title: string;
      chain_json: string;
      source_url: string;
      verified_at: string;
      notes: string;
    }>;

    const matched = allRules.filter((r) => {
      if (lower.includes('ejari') && r.rule_key.includes('ejari')) return true;
      if ((lower.includes('visa') || lower.includes('residency')) && r.rule_key.includes('residency')) return true;
      if (lower.includes('emirates id') && (r.rule_key.includes('emirates') || r.rule_key.includes('residency'))) return true;
      return false;
    });

    if (matched.length > 0) {
      for (const m of matched) {
        sources.push({
          title: m.title,
          jurisdiction: m.jurisdiction,
          sourceUrl: m.source_url,
          verifiedAt: m.verified_at,
          notes: m.notes,
        });
      }
      addStep(
        'Research',
        'Lookup verified official procedure rules',
        'completed',
        `Found ${matched.length} verified official reference(s) with source URL, jurisdiction, and verification date.`,
        'rules.verifiedLookup'
      );
      reasoningSummary.push(
        `Matched ${matched.length} verified official source(s). Requirements outside stored rules are marked for user confirmation rather than guessed.`
      );
    } else {
      addStep(
        'Research',
        'Check official rule registry',
        'warning',
        'No verified jurisdiction-specific rule stored for this exact procedure (e.g., country-specific passport/visa rules). Will not fabricate regulations.',
        'rules.verifiedLookup'
      );
      clarifications.push(
        'Which country/jurisdiction is this passport or visa process for, and do you already have a valid passport (6+ months remaining)?'
      );
    }
  }

  // ---- Agent 1: Planner Agent & Agent 3: Scheduler Agent ----
  const existingTasks = db
    .prepare('SELECT * FROM tasks WHERE user_id = ? AND review_status != ?')
    .all(userId, 'rejected') as Array<Record<string, unknown>>;

  const existingDeps = db
    .prepare('SELECT * FROM task_dependencies WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;

  const draftRequest = /\b(draft|write|compose|prepare)\b.*\b(email|whatsapp|message|follow[- ]?up|appointment)\b|\btranslate\b/i.test(
    safePrompt
  );

  // Complex goal / ordering detection
  const orderedPair = detectOrderingCue(safePrompt);
  const baseDate = extractMultilingualDate(safePrompt);
  const baseTime = extractMultilingualTime(safePrompt);
  const reviewStatus = mode === 'agent' ? 'confirmed' : 'pending';

  const insertTask = (spec: {
    title: string;
    notes?: string;
    dueDate?: string;
    dueTime?: string;
    durationMinutes?: number;
    priority: 'low' | 'medium' | 'high';
    category: string;
    forceReview?: 'pending' | 'confirmed';
  }) => {
    const id = safeId('task');
    const st = spec.forceReview ?? reviewStatus;
    db.prepare(`
      INSERT INTO tasks (
        id, user_id, title, notes, due_date, due_time, duration_minutes, priority, category,
        completed, review_status, conversation_id, message_id, source_label, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      spec.title,
      spec.notes ?? null,
      spec.dueDate ?? null,
      spec.dueTime ?? null,
      spec.durationMinutes ?? null,
      spec.priority,
      spec.category,
      st,
      conversationId,
      messageId,
      mode === 'agent' ? 'Agent Mode run' : 'Conversation extraction',
      nowIso,
      nowIso
    );
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Record<string, unknown>;
    const obj = deserializeTask(row);
    createdTasks.push(obj);
    return obj;
  };

  const insertDependency = (
    taskId: string,
    dependsOnTaskId: string,
    kind: 'explicit' | 'user_confirmed' | 'verified_rule',
    source?: VerifiedSourceRef
  ) => {
    const id = safeId('dep');
    db.prepare(`
      INSERT OR IGNORE INTO task_dependencies
        (id, user_id, task_id, depends_on_task_id, kind, source_url, verified_at, jurisdiction, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      userId,
      taskId,
      dependsOnTaskId,
      kind,
      source?.sourceUrl ?? null,
      source?.verifiedAt ?? null,
      source?.jurisdiction ?? null,
      nowIso
    );
    const row = db
      .prepare('SELECT * FROM task_dependencies WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (row) createdDeps.push(deserializeDep(row));
  };

  const isPassportVisaFlightGoal =
    lower.includes('passport') && (lower.includes('visa') || lower.includes('flight'));
  // ---- Google Workspace Permission-Gated Intent Check ----
  const requestedGoogleApps: GoogleAppKey[] = [];
  if (/\b(gmail|my\s+email|check\s+(my\s+)?inbox|unread\s+emails?|check\s+(my\s+)?mail|fetch\s+(my\s+)?emails?)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('gmail');
  }
  if (/\b(google\s+calendar|my\s+calendar|gcal|check\s+(my\s+)?calendar|upcoming\s+meetings?|calendar\s+events?)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('calendar');
  }
  if (/\b(youtube|my\s+subscriptions?|youtube\s+channels?|youtube\s+playlists?|check\s+youtube)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('youtube');
  }

  let googleAccessSummaryNote = '';
  if (requestedGoogleApps.length > 0) {
    const notes: string[] = [];
    for (const appKey of requestedGoogleApps) {
      const check = assertGoogleAppAllowed(db, userId, appKey);
      const label = GOOGLE_APP_LABELS[appKey];
      if (!check.ok) {
        addStep('Verification', `Check ${label} permission`, 'warning', check.message, `google.${appKey}.permission_check`);
        notes.push(check.message);
      } else {
        const aprId = safeId('apr');
        db.prepare(`
          INSERT INTO approvals (id, user_id, run_id, action_type, target_summary, payload_json, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
        `).run(
          aprId,
          userId,
          runId,
          `google_${appKey}_read`,
          `Allow SHIELD to read your ${label} data (read-only) for this request`,
          JSON.stringify({ app: appKey, objective: safePrompt.slice(0, 160) }),
          nowIso
        );
        const aprRow = db.prepare('SELECT * FROM approvals WHERE id = ?').get(aprId) as Record<string, unknown>;
        createdApprovals.push(deserializeApproval(aprRow));
        addStep(
          'Verification',
          `Request explicit approval for ${label}`,
          'waiting_approval',
          `${label} permission is enabled. Waiting for your per-task approval before reading data.`,
          `google.${appKey}.read`
        );
        notes.push(`${label} access is enabled in Settings — approve the permission card below so I can fetch your live ${label} data.`);
      }
    }
    googleAccessSummaryNote = notes.join(' ');
  }

  const isEjariVisaChain =
    lower.includes('ejari') && (lower.includes('visa') || lower.includes('emirates id'));

  let scheduleFlowReply = '';
  const historyForSchedule = input.conversationHistory ?? [];
  const wantsStudentSchedule =
    !googleAccessSummaryNote && shouldHandleStudentScheduleFlow(safePrompt, historyForSchedule);

  if (googleAccessSummaryNote) {
    // Strictly enforce Google app permissions / approval cards without fabricating tasks.
    reasoningSummary.push('Evaluated per-app Google Workspace permissions before taking any action.');
  } else if (wantsStudentSchedule) {
    const answers = extractScheduleIntakeAnswers(historyForSchedule, safePrompt);
    const missingQs = getMissingScheduleQuestions(answers);
    if (missingQs.length > 0) {
      scheduleFlowReply = formatScheduleIntakeReply(answers, missingQs);
      addStep(
        'Planner',
        'Gather student schedule details',
        'completed',
        `Asked ${missingQs.length} follow-up question(s) before generating the daily schedule.`,
        'planner.schedule_intake'
      );
      reasoningSummary.push('Identified missing study parameters and requested clarification before creating a daily plan.');
    } else {
      const built = generateStudentDailyPlanBlocks(answers);
      const pid = safeId('plan');
      db.prepare(`
        INSERT INTO plans (id, user_id, title, summary, scope, date_label, blocks_json, review_status, conversation_id, message_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'daily', 'Every day', ?, 'confirmed', ?, ?, ?, ?)
      `).run(
        pid,
        userId,
        built.title,
        built.summary,
        JSON.stringify(built.blocks),
        conversationId,
        messageId,
        nowIso,
        nowIso
      );
      const pRow = db.prepare('SELECT * FROM plans WHERE id = ?').get(pid) as Record<string, unknown>;
      createdPlans.push(deserializePlan(pRow));
      scheduleFlowReply = built.summaryText;
      addStep(
        'Scheduler',
        'Generate daily study schedule',
        'completed',
        `Added ${built.blocks.length} time blocks to Daily Tasks (${built.windowLabel}).`,
        'scheduler.student_daily_plan'
      );
      reasoningSummary.push('Built a tailored time-blocked daily study schedule and saved it directly to Daily Tasks.');
    }
  } else if (orderedPair) {
    const preTitle = cleanSnippet(orderedPair.prerequisiteText);
    const depTitle = cleanSnippet(orderedPair.dependentText);
    if (preTitle && depTitle) {
      const preTask = insertTask({
        title: preTitle,
        dueDate: baseDate ?? offsetISO(1),
        dueTime: baseTime ? subtractMinutes(baseTime, 60) : '09:00',
        durationMinutes: inferDuration(preTitle),
        priority: inferPriority(preTitle, input.defaultPriority),
        category: inferCategory(preTitle, input.defaultCategory),
      });
      const depTask = insertTask({
        title: depTitle,
        notes: `Depends on completing: ${preTitle}`,
        dueDate: baseDate ?? offsetISO(1),
        dueTime: baseTime ?? '10:30',
        durationMinutes: inferDuration(depTitle),
        priority: inferPriority(depTitle, input.defaultPriority),
        category: inferCategory(depTitle, input.defaultCategory),
      });
      insertDependency(depTask.id as string, preTask.id as string, 'explicit');

      addStep(
        'Planner',
        'Detect sequential ordering & prerequisite',
        'completed',
        `Ordered "${preTitle}" → "${depTitle}" from natural-language cue.`,
        'planner.detectOrdering'
      );
      addStep(
        'Scheduler',
        'Assign sequential time windows',
        'completed',
        `Scheduled prerequisite earlier than dependent task on ${baseDate ?? offsetISO(1)}.`,
        'scheduler.parseDateTime'
      );

      if (!baseTime) {
        clarifications.push('What exact time should each stop happen?');
      }
      if (/document|bank|office/i.test(safePrompt)) {
        clarifications.push('Which specific documents need to be collected from the office before the bank visit?');
      }
    }
  } else if (isEjariVisaChain) {
    const ejariSource = sources.find((s) => s.sourceUrl.includes('dubailand'));
    const visaSource = sources.find((s) => s.sourceUrl.includes('u.ae'));
    const eidSource = sources.find((s) => s.sourceUrl.includes('icp.gov.ae'));

    const tEjari = insertTask({
      title: 'Ejari Registration / Renewal (Dubai)',
      notes: 'Requires unified tenancy contract, title deed, Emirates ID, passport, and DEWA premise details.',
      dueDate: offsetISO(2),
      durationMinutes: 60,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tVisa = insertTask({
      title: 'UAE Residence Visa Renewal',
      notes: 'Submit via GDRFA Dubai (or ICP for other emirates). Verify medical fitness & insurance requirements.',
      dueDate: offsetISO(7),
      durationMinutes: 120,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tEid = insertTask({
      title: 'Emirates ID Renewal (ICP)',
      notes: 'Linked to residence visa validity. Check whether biometrics update is required.',
      dueDate: offsetISO(10),
      durationMinutes: 60,
      priority: 'high',
      category: 'Admin & Legal',
    });

    insertDependency(tVisa.id as string, tEjari.id as string, 'verified_rule', ejariSource ?? visaSource);
    insertDependency(tEid.id as string, tVisa.id as string, 'verified_rule', eidSource ?? visaSource);

    addStep(
      'Planner',
      'Build verified residency dependency chain',
      'completed',
      'Created Ejari → Residence Visa Renewal → Emirates ID Renewal with official portal citations.',
      'planner.decomposeGoal'
    );
    clarifications.push('Confirm your emirate (Ejari applies specifically to Dubai) and current expiry dates.');
  } else if (isPassportVisaFlightGoal) {
    const meetingDate = extractMultilingualDate(safePrompt) ?? offsetISO(7);
    const tPassport = insertTask({
      title: 'Verify / renew passport',
      notes: 'Travel and visa applications commonly require passport validity — confirm exact country requirement on official embassy site.',
      dueDate: offsetISO(2),
      durationMinutes: 90,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tVisa = insertTask({
      title: 'Apply for visa',
      notes: 'Depends on valid passport details. Do not submit until destination rules are verified.',
      dueDate: offsetISO(5),
      durationMinutes: 90,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tFlight = insertTask({
      title: 'Compare & book flight (approval required)',
      notes: 'Confirm refundable/flexible ticket rules relative to visa timeline. Requires manual booking & payment approval.',
      dueDate: offsetISO(6),
      durationMinutes: 30,
      priority: 'medium',
      category: 'Travel',
    });
    const tMeeting = insertTask({
      title: 'Attend meeting',
      dueDate: meetingDate,
      durationMinutes: 60,
      priority: 'high',
      category: 'Operations',
    });

    insertDependency(tVisa.id as string, tPassport.id as string, 'explicit');
    insertDependency(tFlight.id as string, tVisa.id as string, 'explicit');

    // Create explicit approval gate for booking/payment — AI MUST NEVER book or pay independently!
    const aprId = safeId('apr');
    db.prepare(`
      INSERT INTO approvals (id, user_id, run_id, action_type, target_summary, payload_json, status, created_at)
      VALUES (?, ?, ?, 'external_booking', ?, ?, 'pending', ?)
    `).run(
      aprId,
      userId,
      runId,
      'Book flight or submit official visa application (manual user action required)',
      JSON.stringify({ tasks: [tPassport.title, tVisa.title, tFlight.title] }),
      nowIso
    );
    const aprRow = db.prepare('SELECT * FROM approvals WHERE id = ?').get(aprId) as Record<string, unknown>;
    createdApprovals.push(deserializeApproval(aprRow));

    addStep(
      'Planner',
      'Decompose travel & meeting goal',
      'completed',
      'Created 4 subtasks with logical ordering (Passport → Visa → Flight) plus separate meeting.',
      'planner.decomposeGoal'
    );
    addStep(
      'Scheduler',
      'Check timeline feasibility before meeting date',
      'warning',
      `Meeting target date (${meetingDate}) may conflict with typical passport/visa processing times. Verify processing duration before booking.`,
      'scheduler.detectConflicts'
    );
    clarifications.push(
      'What is your destination country, current passport expiry date, and whether the meeting can be attended remotely if processing takes longer?'
    );
  } else if (draftRequest) {
    const channel: 'email' | 'whatsapp' | 'followup' | 'appointment' = lower.includes('whatsapp')
      ? 'whatsapp'
      : lower.includes('appointment')
      ? 'appointment'
      : lower.includes('follow')
      ? 'followup'
      : 'email';
    const tone: 'professional' | 'friendly' | 'concise' | 'formal' = lower.includes('formal')
      ? 'formal'
      : lower.includes('friendly')
      ? 'friendly'
      : lower.includes('short') || lower.includes('concise')
      ? 'concise'
      : 'professional';
    const lengthMode: 'short' | 'detailed' = lower.includes('detailed') ? 'detailed' : 'short';
    const targetLang: LanguageCode = lower.includes('tamil') || /தமிழ்/.test(safePrompt)
      ? 'ta'
      : lower.includes('hindi') || /हिन्दी|हिंदी/.test(safePrompt)
      ? 'hi'
      : language;

    const toMatch = /\b(?:to|for)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/.exec(safePrompt);
    const recipient = toMatch?.[1] ?? '';
    const topic = safePrompt
      .replace(/^(?:please\s+)?(?:draft|write|compose|prepare|translate)\s+(?:a|an)?\s*(?:short|detailed|formal|friendly|professional)?\s*(?:email|whatsapp(?:\s+message)?|message|follow[- ]?up|appointment(?:\s+request)?)\s*(?:to\s+[A-Za-z ]+?)?(?:\s+(?:about|regarding|for|in\s+tamil|in\s+hindi|in\s+english))?\s*/i, '')
      .trim() || 'our upcoming update';

    const built = buildDraftMessage({
      channel,
      language: targetLang,
      tone,
      lengthMode,
      recipient,
      topic,
      dateHint: baseDate,
      senderName: userProfile.name,
    });

    const draftId = safeId('drf');
    db.prepare(`
      INSERT INTO drafts (id, user_id, channel, language, tone, length_mode, recipient, subject, body, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)
    `).run(
      draftId,
      userId,
      channel,
      targetLang,
      tone,
      lengthMode,
      recipient,
      built.subject ?? null,
      built.body,
      nowIso
    );
    const draftRow = db.prepare('SELECT * FROM drafts WHERE id = ?').get(draftId) as Record<string, unknown>;
    createdDrafts.push(deserializeDraft(draftRow));

    const aprId = safeId('apr');
    db.prepare(`
      INSERT INTO approvals (id, user_id, run_id, action_type, target_summary, payload_json, status, created_at)
      VALUES (?, ?, ?, 'send_message', ?, ?, 'pending', ?)
    `).run(
      aprId,
      userId,
      runId,
      `Preview & approve ${channel} draft${recipient ? ` for ${recipient}` : ''} (${targetLang.toUpperCase()})`,
      JSON.stringify({ draftId, channel, recipient, language: targetLang }),
      nowIso
    );
    const aprRow = db.prepare('SELECT * FROM approvals WHERE id = ?').get(aprId) as Record<string, unknown>;
    createdApprovals.push(deserializeApproval(aprRow));

    addStep(
      'Communication',
      `Draft ${channel} message (${targetLang.toUpperCase()})`,
      'waiting_approval',
      'Created preview draft. External sending requires explicit user approval.',
      'communication.draft'
    );
  } else if (
    /\b(plan my|create a plan|build a schedule|focus schedule|daily plan|weekly plan|re-?plan)\b/i.test(
      safePrompt
    )
  ) {
    const scope = /\bweek/i.test(safePrompt) ? 'weekly' : 'daily';
    const startH = Number((userProfile.workStart || '09:00').split(':')[0]) || 9;
    const open = existingTasks
      .filter((t) => t.review_status === 'confirmed' && Number(t.completed) === 0)
      .slice(0, 3);

    const blocks =
      scope === 'weekly'
        ? [
            { id: safeId('blk'), time: 'Mon', duration: '2h', title: 'Prioritize goals & unblock dependencies', done: false },
            { id: safeId('blk'), time: 'Tue', duration: '3h', title: String(open[0]?.title ?? 'Core deliverable focus'), done: false },
            { id: safeId('blk'), time: 'Wed', duration: '2h', title: String(open[1]?.title ?? 'Reviews & follow-ups'), done: false },
            { id: safeId('blk'), time: 'Thu', duration: '2h', title: String(open[2]?.title ?? 'Final edits & testing'), done: false },
            { id: safeId('blk'), time: 'Fri', duration: '1.5h', title: 'Weekly summary & next-week prep', done: false },
          ]
        : [
            { id: safeId('blk'), time: `${String(startH).padStart(2, '0')}:00`, duration: '30m', title: 'Daily briefing & top priorities', done: false },
            { id: safeId('blk'), time: `${String(startH).padStart(2, '0')}:30`, duration: '90m', title: String(open[0]?.title ?? 'Deep work block'), done: false },
            { id: safeId('blk'), time: `${String(startH + 2).padStart(2, '0')}:00`, duration: '45m', title: String(open[1]?.title ?? 'Follow-ups & messages'), done: false },
            { id: safeId('blk'), time: `${String(startH + 4).padStart(2, '0')}:00`, duration: '60m', title: String(open[2]?.title ?? 'Afternoon reviews & admin'), done: false },
            { id: safeId('blk'), time: `${String(startH + 6).padStart(2, '0')}:00`, duration: '30m', title: 'Wrap-up & check blockers', done: false },
          ];

    const planId = safeId('plan');
    db.prepare(`
      INSERT INTO plans (id, user_id, title, summary, scope, date_label, blocks_json, review_status, conversation_id, message_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      planId,
      userId,
      scope === 'weekly' ? 'Weekly Execution Plan' : 'Focused Daily Plan',
      `Built around your ${userProfile.workStart}–${userProfile.workEnd} working hours (${userProfile.timezone}).`,
      scope,
      baseDate ?? offsetISO(1),
      JSON.stringify(blocks),
      reviewStatus,
      conversationId,
      messageId,
      nowIso,
      nowIso
    );
    const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId) as Record<string, unknown>;
    createdPlans.push(deserializePlan(row));
    addStep(
      'Planner',
      `Generate ${scope} schedule`,
      'completed',
      `Drafted ${blocks.length} time blocks using open confirmed tasks.`,
      'planner.buildSchedule'
    );
  } else {
    // General natural-language task/reminder extraction (EN/TA/HI mixed)
    const segments = safePrompt
      .split(/\n+|;\s*|\.\s+|,\s+(?=(?:also|and|then|remind|need to|call|email|send|review|prepare|finish|book|submit|collect|visit)\b)|\s+and\s+(?=(?:remind|i need|call|email|send|review|prepare|finish|book|submit|collect|visit)\b)/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);

    for (const seg of segments.slice(0, 6)) {
      if (/\b(remind me|don'?t forget|yaad dilana|நினைவூட்ட)\b/i.test(seg)) {
        const remTitle = cleanSnippet(seg);
        if (remTitle.length >= 3) {
          const id = safeId('rem');
          const d = extractMultilingualDate(seg) ?? offsetISO(1);
          const tm = extractMultilingualTime(seg) ?? '09:00';
          const rep = /\b(every day|daily reminder|each day)\b/i.test(seg)
            ? 'daily'
            : /\b(every week|weekly reminder|each week)\b/i.test(seg)
            ? 'weekly'
            : /\b(every weekday|weekdays)\b/i.test(seg)
            ? 'weekdays'
            : 'none';
          db.prepare(`
            INSERT INTO reminders (id, user_id, title, date, time, repeat, done, review_status, conversation_id, message_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
          `).run(id, userId, remTitle, d, tm, rep, reviewStatus, conversationId, messageId, nowIso, nowIso);
          const rRow = db.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as Record<string, unknown>;
          createdReminders.push(deserializeReminder(rRow));
        }
        continue;
      }

      const isAction =
        /^[-*•\d.)]+\s+/.test(seg) ||
        /\b(need to|have to|should|must|call|email|send|review|prepare|finish|complete|submit|draft|schedule|book|buy|update|fix|finalize|collect|visit|renew|apply|attend|commander to|reminder to|pannanum|karna)\b/i.test(
          seg
        );

      if (isAction) {
        const title = cleanSnippet(seg);
        if (title.length >= 4) {
          const autoDue = resolveAutoDueDateTime(seg);
          const basePrio = inferPriority(seg, input.defaultPriority);
          insertTask({
            title,
            dueDate: autoDue.dueDate,
            dueTime: autoDue.dueTime,
            durationMinutes: autoDue.durationMinutes ?? inferDuration(seg),
            priority:
              autoDue.dueDate || autoDue.dueTime
                ? computePriorityFromDeadline(autoDue.dueDate, autoDue.dueTime, basePrio)
                : basePrio,
            category: inferCategory(title, input.defaultCategory),
          });
        }
      }
    }

    if (createdTasks.length > 0 || createdReminders.length > 0) {
      addStep(
        'Scheduler',
        'Extract tasks, dates & durations',
        'completed',
        `Detected ${createdTasks.length} task(s) and ${createdReminders.length} reminder(s) (${detected.label}).`,
        'scheduler.parseNaturalLanguage'
      );
    } else {
      addStep(
        'Planner',
        'Interpret message',
        'completed',
        'No explicit action items extracted; returned guidance summary.',
        'planner.classify'
      );
    }
  }

  // ---- Agent 6: Verification Agent (DAG, conflicts, blockers, safety) ----
  const combinedNodes: GraphTaskNode[] = [
    ...existingTasks.map((t) => ({
      id: String(t.id),
      title: String(t.title),
      dueDate: t.due_date ? String(t.due_date) : undefined,
      dueTime: t.due_time ? String(t.due_time) : undefined,
      durationMinutes: typeof t.duration_minutes === 'number' ? t.duration_minutes : undefined,
      priority: String(t.priority) as 'low' | 'medium' | 'high',
      completed: Number(t.completed) === 1,
      reviewStatus: String(t.review_status) as 'pending' | 'confirmed' | 'rejected',
    })),
    ...createdTasks.map((t) => ({
      id: String(t.id),
      title: String(t.title),
      dueDate: t.dueDate ? String(t.dueDate) : undefined,
      dueTime: t.dueTime ? String(t.dueTime) : undefined,
      durationMinutes: typeof t.durationMinutes === 'number' ? t.durationMinutes : undefined,
      priority: String(t.priority) as 'low' | 'medium' | 'high',
      completed: false,
      reviewStatus: String(t.reviewStatus) as 'pending' | 'confirmed' | 'rejected',
    })),
  ];

  const combinedEdges: DependencyEdge[] = [
    ...existingDeps.map((e) => ({
      id: String(e.id),
      taskId: String(e.task_id),
      dependsOnTaskId: String(e.depends_on_task_id),
      kind: String(e.kind) as 'explicit' | 'user_confirmed' | 'verified_rule',
      sourceUrl: e.source_url ? String(e.source_url) : undefined,
      verifiedAt: e.verified_at ? String(e.verified_at) : undefined,
      jurisdiction: e.jurisdiction ? String(e.jurisdiction) : undefined,
    })),
    ...createdDeps.map((e) => ({
      id: String(e.id),
      taskId: String(e.taskId),
      dependsOnTaskId: String(e.dependsOnTaskId),
      kind: String(e.kind) as 'explicit' | 'user_confirmed' | 'verified_rule',
      sourceUrl: e.sourceUrl ? String(e.sourceUrl) : undefined,
      verifiedAt: e.verifiedAt ? String(e.verifiedAt) : undefined,
      jurisdiction: e.jurisdiction ? String(e.jurisdiction) : undefined,
    })),
  ];

  const analysis = analyzeDependencyGraph(combinedNodes, combinedEdges);

  if (analysis.conflicts.length > 0) {
    addStep(
      'Verification',
      'Dependency & deadline conflict check',
      'warning',
      `Detected ${analysis.conflicts.length} conflict(s): ${analysis.conflicts[0].message}`,
      'verification.graphAudit'
    );
    reasoningSummary.push(`Conflict warning: ${analysis.conflicts[0].suggestion}`);
  } else {
    addStep(
      'Verification',
      'Validate plan, dates & safety rules',
      'completed',
      createdApprovals.length > 0
        ? `No graph conflicts. ${createdApprovals.length} approval gate(s) enforced before external actions.`
        : 'All dates, dependencies, and permission checks passed.',
      'verification.graphAudit'
    );
  }

  const hasPendingApprovals = createdApprovals.length > 0;
  const runStatus = hasPendingApprovals
    ? 'waiting_approval'
    : errors.length > 0
    ? 'completed_with_warnings'
    : 'completed';

  const currentStep = hasPendingApprovals
    ? 'Awaiting user approval for gated action(s)'
    : 'All permitted steps completed';

  // Persist agent run record
  db.prepare(`
    INSERT INTO agent_runs (
      id, user_id, idempotency_key, conversation_id, objective, mode, status, current_step,
      agents_used_json, steps_json, reasoning_summary_json, clarifications_json, sources_json, errors_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    runId,
    userId,
    idempotencyKey ?? null,
    conversationId,
    safePrompt.slice(0, 220),
    mode,
    runStatus,
    currentStep,
    JSON.stringify(agentsUsed),
    JSON.stringify(steps),
    JSON.stringify(reasoningSummary),
    JSON.stringify(clarifications),
    JSON.stringify(sources),
    JSON.stringify(errors),
    nowIso,
    nowIso
  );

  // Build concise, honest user-facing reply (no raw chain-of-thought!)
  const bits: string[] = [];
  if (createdTasks.length > 0) {
    bits.push(`${createdTasks.length} ${createdTasks.length === 1 ? 'task' : 'tasks'}`);
  }
  if (createdDeps.length > 0) {
    bits.push(`${createdDeps.length} ${createdDeps.length === 1 ? 'dependency' : 'dependencies'}`);
  }
  if (createdReminders.length > 0) {
    bits.push(`${createdReminders.length} ${createdReminders.length === 1 ? 'reminder' : 'reminders'}`);
  }
  if (createdPlans.length > 0) bits.push('a suggested plan');
  if (createdDrafts.length > 0) bits.push('a message draft (preview only)');

  const normalized = safePrompt.toLowerCase().replace(/[^\w\s']/g, ' ').replace(/\s+/g, ' ').trim();
  const firstName = userProfile.name?.trim().split(/\s+/)[0] || '';
  const openTasks = existingTasks.filter(
    (t) => String(t.review_status) === 'confirmed' && Number(t.completed) === 0
  );
  const todayStr = offsetISO(0);
  const dueTodayCount = openTasks.filter((t) => String(t.due_date ?? '') === todayStr).length;
  const blockedSet = new Set(analysis.blockedTaskIds);

  let replyText = '';
  const prefix = localizedGreetingNote(language);
  if (googleAccessSummaryNote) {
    replyText = `${prefix}${googleAccessSummaryNote}`;
  } else if (scheduleFlowReply) {
    replyText = `${prefix}${scheduleFlowReply}`;
  } else if (bits.length > 0) {
    replyText = `${prefix}${
      mode === 'agent' ? 'Done — I added' : 'I extracted'
    } ${bits.join(', ')}.${
      hasPendingApprovals
        ? ' Please review and approve below before proceeding.'
        : mode === 'normal'
        ? ' Please Confirm, Edit, or Reject each card below.'
        : ' Review the details below.'
    }`;
  } else if (/^(?:hi|hello|hey|yo|hiya|heya|sup|good\s+(?:morning|afternoon|evening)|howdy)(?:\s+(?:shield|there|bro|bot|ai))?$/.test(normalized)) {
    replyText = `Hey${firstName ? ` ${firstName}` : ''}! How can I help? You have ${openTasks.length} open task${openTasks.length === 1 ? '' : 's'}${dueTodayCount > 0 ? ` (${dueTodayCount} due today)` : ''}. Ask me to add a task, plan your day, or check what's coming up.`;
  } else if (/^(?:how are you|how's it going|what's up|whats up|who are you)/.test(normalized)) {
    replyText = `I'm SHIELD — ready to help${firstName ? `, ${firstName}` : ''}! What would you like to get done today?`;
  } else if (/^(?:ok|okay|k|ok done|okay done|done|got it|cool|great|nice|awesome|perfect|alright|sounds good|thanks|thank you|thx|ty|bye|see you|good night)(?:\s+(?:shield|bro|thanks|thank you))?$/.test(normalized)) {
    replyText = /\b(thanks|thank you|thx|ty)\b/.test(normalized)
      ? `You're welcome${firstName ? `, ${firstName}` : ''}! Ping me whenever you need anything.`
      : 'Got it! Let me know what you want to do next — add a task, check deadlines, or build a plan.';
  } else if (/\b(what('s| is) on|my tasks|show (me )?(my )?tasks|list tasks|tasks today|overdue|overview|summary|status|due today)\b/i.test(safePrompt)) {
    if (openTasks.length === 0) {
      replyText = "You have no open tasks right now. Tell me something to do and I'll add it.";
    } else {
      const top = openTasks.slice(0, 5).map((t) => {
        const due = t.due_date ? ` (${String(t.due_date)})` : '';
        const flag = blockedSet.has(String(t.id)) ? ' — blocked' : '';
        return `• ${String(t.title)}${due}${flag}`;
      });
      replyText = `You have ${openTasks.length} open task${openTasks.length === 1 ? '' : 's'} (${dueTodayCount} due today):\n${top.join('\n')}`;
    }
  } else if (/\b(help|what can you do|commands|features)\b/i.test(safePrompt)) {
    replyText =
      'Here is what I can do:\n• Create tasks and reminders from plain English\n• Order dependent tasks automatically\n• Check your status and deadlines\n• Build daily or weekly plans\n• Draft emails and follow-ups for approval before sending';
  } else {
    replyText = `I got "${safePrompt.slice(0, 120)}${safePrompt.length > 120 ? '…' : ''}". Want me to turn that into a task, set a reminder, or build a plan?`;
  }

  if (clarifications.length > 0) {
    replyText += `\n\nBefore finalizing, could you clarify:\n• ${clarifications.join('\n• ')}`;
  }

  // Optional live LLM enhancement ONLY when user configured an API key
  const llmCreds = readOptionalProviderKey(db, userId);
  if (llmCreds && safePrompt.length > 8) {
    const enhanced = await tryEnhanceReplyWithLLM({
      creds: llmCreds,
      objective: safePrompt,
      structuredSummary: replyText,
      language,
    });
    if (enhanced) {
      replyText = enhanced;
      addStep(
        'Planner',
        `Enhanced summary via ${llmCreds.provider}`,
        'completed',
        'Used user-configured encrypted API key server-side.',
        `llm.${llmCreds.provider}`
      );
      db.prepare('UPDATE agent_runs SET steps_json = ?, agents_used_json = ? WHERE id = ?').run(
        JSON.stringify(steps),
        JSON.stringify(agentsUsed),
        runId
      );
    }
  }

  const runRow = db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(runId) as Record<string, unknown>;

  return {
    runId,
    reusedIdempotent: false,
    replyText,
    suggestedTitle: buildTitle(safePrompt),
    detectedLanguage: language,
    languageLabel: 'English',
    tasks: createdTasks,
    dependencies: createdDeps,
    reminders: createdReminders,
    plans: createdPlans,
    drafts: createdDrafts,
    approvals: createdApprovals,
    agentRun: deserializeAgentRun(runRow),
  };
}

function subtractMinutes(hhmm: string, mins: number): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return '09:00';
  const total = Math.max(6 * 60, Number(m[1]) * 60 + Number(m[2]) - mins);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function deserializeTask(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes ?? undefined,
    dueDate: r.due_date ?? undefined,
    dueTime: r.due_time ?? undefined,
    durationMinutes: typeof r.duration_minutes === 'number' ? r.duration_minutes : undefined,
    priority: r.priority,
    category: r.category,
    completed: Number(r.completed) === 1,
    completedAt: r.completed_at ?? undefined,
    reviewStatus: r.review_status,
    blockerReason: r.blocker_reason ?? undefined,
    conversationId: r.conversation_id ?? undefined,
    messageId: r.message_id ?? undefined,
    sourceLabel: r.source_label ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function deserializeDep(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    taskId: r.task_id,
    dependsOnTaskId: r.depends_on_task_id,
    kind: r.kind,
    sourceUrl: r.source_url ?? undefined,
    verifiedAt: r.verified_at ?? undefined,
    jurisdiction: r.jurisdiction ?? undefined,
    createdAt: r.created_at,
  };
}

export function deserializePlan(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    title: r.title,
    summary: r.summary,
    scope: r.scope,
    dateLabel: r.date_label,
    blocks: JSON.parse(String(r.blocks_json || '[]')),
    reviewStatus: r.review_status,
    conversationId: r.conversation_id ?? undefined,
    messageId: r.message_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function deserializeReminder(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    title: r.title,
    notes: r.notes ?? undefined,
    date: r.date,
    time: r.time,
    repeat: r.repeat,
    done: Number(r.done) === 1,
    reviewStatus: r.review_status,
    conversationId: r.conversation_id ?? undefined,
    messageId: r.message_id ?? undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function deserializeDraft(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    channel: r.channel,
    language: r.language,
    tone: r.tone,
    lengthMode: r.length_mode,
    recipient: r.recipient,
    subject: r.subject ?? undefined,
    body: r.body,
    status: r.status,
    sourceTaskId: r.source_task_id ?? undefined,
    createdAt: r.created_at,
  };
}

export function deserializeApproval(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    runId: r.run_id ?? undefined,
    actionType: r.action_type,
    targetSummary: r.target_summary,
    payload: JSON.parse(String(r.payload_json || '{}')),
    status: r.status,
    decisionNote: r.decision_note ?? undefined,
    createdAt: r.created_at,
    decidedAt: r.decided_at ?? undefined,
  };
}

export function deserializeAgentRun(r: Record<string, unknown>): Record<string, unknown> {
  return {
    id: r.id,
    conversationId: r.conversation_id ?? undefined,
    objective: r.objective,
    mode: r.mode,
    status: r.status,
    currentStep: r.current_step ?? undefined,
    agentsUsed: JSON.parse(String(r.agents_used_json || '[]')),
    steps: JSON.parse(String(r.steps_json || '[]')),
    reasoningSummary: JSON.parse(String(r.reasoning_summary_json || '[]')),
    clarifications: JSON.parse(String(r.clarifications_json || '[]')),
    sources: JSON.parse(String(r.sources_json || '[]')),
    errors: JSON.parse(String(r.errors_json || '[]')),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

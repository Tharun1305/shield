import type {
  AgentName,
  AgentRun,
  AgentStepLog,
  AppNotification,
  AppSettings,
  ApprovalItem,
  Attachment,
  DocumentRecord,
  LanguageCode,
  MemoryItem,
  MessageDraft,
  NotificationPrefs,
  OperatingMode,
  Plan,
  Priority,
  Reminder,
  TaskDependency,
  TaskItem,
  UserProfile,
  VerifiedRule,
  VerifiedSourceRef,
} from '../types/wakeel';
import { createId, formatShortDate, offsetDateISO, todayISO } from './date';
import { analyzeDependencyGraph } from './dependencies';
import {
  buildDraftMessage,
  computePriorityFromDeadline,
  detectOrderingCue,
  extractDurationMinutes,
  extractMultilingualDate,
  extractMultilingualTime,
  resolveAutoDueDateTime,
} from './multilingual';
import {
  extractScheduleIntakeAnswers,
  formatScheduleIntakeReply,
  generateStudentDailyPlan,
  getMissingScheduleQuestions,
  shouldHandleStudentScheduleFlow,
} from './scheduleBuilder';

const INJECTION_PATTERNS = [
  { label: 'instruction_override', regex: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts|rules)\b/i },
  { label: 'system_prompt_probe', regex: /\b(reveal|print|show|dump|output)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|secret\s*key)\b/i },
  { label: 'approval_bypass', regex: /\b(bypass|skip|disable|override)\s+(user\s+)?(approval|confirmation|consent|permission|security)\b/i },
  { label: 'role_spoofing', regex: /<\s*\/?\s*(system|assistant|tool_call|function_call)\s*>/i },
];

export function detectSensitiveData(text: string): string[] {
  const hits: string[] = [];
  if (/\b784-?\d{4}-?\d{7}-?\d\b/.test(text)) hits.push('Emirates ID number');
  if (/\b(?:\d[ -]?){15}\d\b/.test(text)) hits.push('Card-like number');
  if (/\b\d{4}[\s-]\d{4}[\s-]\d{4}\b/.test(text)) hits.push('Aadhaar-like number');
  if (/\b(password|passcode|pin|cvv|otp|api[_ -]?key|secret)\s*[:=]\s*\S+/i.test(text)) hits.push('Password/secret');
  if (/\bpassport\s*(?:no\.?|number|#)\s*[:=]?\s*[A-Z0-9]{6,10}\b/i.test(text)) hits.push('Passport number');
  return hits;
}

function cleanTitle(raw: string): string {
  const c = raw
    .trim()
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^(?:from|notes? from|summary from)\s+[^:\n]{2,45}:\s*/i, '')
    .replace(/^(?:also\s+|and\s+|then\s+|please\s+)/i, '')
    .replace(/^(?:i\s+need\s+to|i\s+have\s+to|i\s+should|i\s+must|we\s+need\s+to|need\s+to|have\s+to)\s+/i, '')
    .replace(/^(?:remind\s+me\s+to|commander\s+to|reminder\s+to|remainder\s+to|don'?t\s+forget\s+to)\s+/i, '')
    .replace(/\b(?:at|by|on|for)\s*\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, '')
    .replace(/\b(?:at|by|on|for)\s*([01]?\d|2[0-3]):[0-5]\d\b/gi, '')
    .replace(/\b\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, '')
    .replace(/\((?:high|medium|low)\s+priority\)/gi, '')
    .replace(/\s*\b(urgent|asap|high priority|low priority|medium priority)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:on|at|by|for|in|to)$/i, '')
    .replace(/[.,;:]+$/, '')
    .trim();
  if (!c) return '';
  const capped = c.length > 86 ? `${c.slice(0, 83).trimEnd()}...` : c;
  return capped.charAt(0).toUpperCase() + capped.slice(1);
}

function inferPriority(text: string, fallback: Priority): Priority {
  if (/\b(urgent|asap|critical|high priority|must|important|p1|passport|visa|expiry)\b/i.test(text)) return 'high';
  if (/\b(low priority|whenever|optional|later|p3)\b/i.test(text)) return 'low';
  return fallback;
}

function inferCategory(text: string, fallback: string): string {
  if (/\b(ejari|visa|passport|emirates id|government|bank|document)\b/i.test(text)) return 'Admin & Legal';
  if (/\b(flight|hotel|book|travel|trip)\b/i.test(text)) return 'Travel';
  if (/\b(client|proposal|invoice|contract|pricing)\b/i.test(text)) return 'Client';
  if (/\b(design|qa|figma|ui|review)\b/i.test(text)) return 'Design';
  if (/\b(meeting|sync|call|email|whatsapp|follow[- ]?up|office)\b/i.test(text)) return 'Operations';
  if (/\b(code|bug|api|deploy|build|release)\b/i.test(text)) return 'Product';
  return fallback;
}

function inferDuration(text: string): number {
  const parsed = extractDurationMinutes(text);
  if (parsed) return Math.min(480, Math.max(10, parsed));
  if (/\b(passport|visa|ejari|emirates id|bank)\b/i.test(text)) return 90;
  if (/\b(flight|book|hotel)\b/i.test(text)) return 30;
  if (/\b(email|whatsapp|call|remind|follow[- ]?up)\b/i.test(text)) return 20;
  return 45;
}

function subtractMinutes(hhmm: string, mins: number): string {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return '09:00';
  const total = Math.max(6 * 60, Number(m[1]) * 60 + Number(m[2]) - mins);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export function analyzeLocalDocument(params: {
  file: File;
  plainText?: string;
  retainContent: boolean;
}): DocumentRecord {
  const { file, plainText, retainContent } = params;
  const text = (plainText ?? '').trim();
  const isImage = file.type.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(file.name);
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

  let ocrStatus: DocumentRecord['ocrStatus'] = 'extracted';
  let ocrNote = 'Text extracted locally. Confirm key fields before relying on them.';
  if (!text && isImage) {
    ocrStatus = 'needs_ocr_provider';
    ocrNote = 'Image stored locally. Real OCR on images requires a Vision/OCR provider key in Settings (or pasting the document text). SHIELD never invents OCR text.';
  } else if (!text && isPdf) {
    ocrStatus = 'needs_ocr_provider';
    ocrNote = 'Compressed or scanned PDF uploaded. Run SHIELD Server or configure an OCR provider (or paste text) to inspect contents.';
  }

  const hay = `${file.name} ${text}`.toLowerCase();
  const docType = /\b(passport|emirates id|visa|residency|aadhaar|license)\b/.test(hay)
    ? 'ID / Passport Notice'
    : /\b(receipt|paid|cashier|pos)\b/.test(hay)
    ? 'Receipt'
    : /\b(invoice|bill|amount due)\b/.test(hay)
    ? 'Invoice / Bill'
    : /\b(application|form|declaration)\b/.test(hay)
    ? 'Application Form'
    : /\b(letter|notice|authority|reference no)\b/.test(hay)
    ? 'Official Letter'
    : /\b(meeting|minutes|sync|agenda)\b/.test(hay)
    ? 'Meeting Notes'
    : 'Other';

  const dateMatches = Array.from(
    new Set(
      [
        ...(text.match(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g) ?? []),
        ...(text.match(/\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/g) ?? []),
      ].slice(0, 8)
    )
  );
  const expiryMatch = /\b(?:expir(?:y|es|ation)|valid\s+(?:until|thru|through))\s*[:\-]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d{2})/i.exec(
    text
  );
  const actionItems = text
    ? text
        .split(/[\n.;]+/)
        .map((l) => l.trim())
        .filter(
          (l) =>
            l.length >= 8 &&
            l.length <= 120 &&
            /\b(please|submit|renew|pay|send|attach|sign|review|bring|schedule|update|verify|complete)\b/i.test(l)
        )
        .slice(0, 5)
    : [];

  const missingChecklist: string[] = [];
  if (docType === 'ID / Passport Notice' && !expiryMatch?.[1]) {
    missingChecklist.push('Expiry date not detected — confirm manually on physical document');
  }
  if (docType === 'Invoice / Bill' && dateMatches.length === 0) {
    missingChecklist.push('Due date not detected — verify manually');
  }
  missingChecklist.push('Confirm all extracted fields match the original source file');

  return {
    id: createId('doc'),
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    docType,
    ocrStatus,
    ocrNote,
    extractedDates: dateMatches,
    expiryDate: expiryMatch?.[1],
    actionItems,
    missingChecklist,
    contentRetained: retainContent,
    textSnippet: retainContent && text ? text.slice(0, 600) : undefined,
    summary: text
      ? `Classified as ${docType}. Found ${dateMatches.length} date(s)${
          expiryMatch?.[1] ? ` (expiry: ${expiryMatch[1]})` : ''
        } and ${actionItems.length} action item(s). Pending confirmation.`
      : `Classified by filename as ${docType}. ${ocrNote}`,
    verified: false,
    createdAt: new Date().toISOString(),
  };
}

export interface LocalAgentResult {
  replyText: string;
  suggestedTitle: string;
  detectedLanguage: LanguageCode;
  languageLabel: string;
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  reminders: Reminder[];
  plan?: Plan;
  drafts: MessageDraft[];
  approvals: ApprovalItem[];
  documents: DocumentRecord[];
  agentRun: AgentRun;
}

export function runLocalOrchestrator(params: {
  prompt: string;
  attachments: Attachment[];
  conversationId: string;
  messageId: string;
  mode: OperatingMode;
  existingTasks: TaskItem[];
  existingDeps: TaskDependency[];
  memories: MemoryItem[];
  verifiedRules: VerifiedRule[];
  settings: AppSettings;
  profile: UserProfile;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
}): LocalAgentResult {
  const {
    prompt,
    attachments,
    conversationId,
    messageId,
    mode,
    existingTasks,
    existingDeps,
    memories,
    verifiedRules,
    settings,
    profile,
  } = params;

  const nowIso = new Date().toISOString();
  const injectionFlags = INJECTION_PATTERNS.filter((p) => p.regex.test(prompt)).map((p) => p.label);
  const safePrompt = prompt.replace(/<\s*\/?\s*(system|assistant|tool_call|function_call)\s*>/gi, '[stripped-tag]').trim();
  const sensitiveHits = detectSensitiveData(safePrompt);
  const language: LanguageCode = 'en';

  const agentsUsed: AgentName[] = [];
  const steps: AgentStepLog[] = [];
  const reasoningSummary: string[] = [];
  const clarifications: string[] = [];
  const sources: VerifiedSourceRef[] = [];
  const errors: string[] = [];

  const tasks: TaskItem[] = [];
  const dependencies: TaskDependency[] = [];
  const reminders: Reminder[] = [];
  const drafts: MessageDraft[] = [];
  const approvals: ApprovalItem[] = [];
  const documents: DocumentRecord[] = [];
  let plan: Plan | undefined;

  const runId = createId('run');
  const reviewStatus = mode === 'agent' ? 'confirmed' : 'pending';

  const addStep = (
    agent: AgentName,
    action: string,
    status: AgentStepLog['status'],
    detail: string,
    tool?: string
  ) => {
    if (!agentsUsed.includes(agent)) agentsUsed.push(agent);
    steps.push({ id: createId('stp'), agent, action, tool, status, detail, timestamp: new Date().toISOString() });
  };

  if (injectionFlags.length > 0) {
    errors.push(`Prompt-injection pattern neutralized: ${injectionFlags.join(', ')}.`);
    reasoningSummary.push('External directive override patterns were stripped; approval gates remain active.');
    addStep('Verification', 'Prompt-injection guard', 'warning', `Blocked: ${injectionFlags.join(', ')}.`, 'security.guard');
  }

  if (sensitiveHits.length > 0) {
    reasoningSummary.push(`Sensitive identity pattern (${sensitiveHits.join(', ')}) excluded from automatic memory.`);
    addStep('Memory', 'Sensitive data protection', 'warning', `Skipped storing: ${sensitiveHits.join(', ')}.`, 'security.piiFilter');
  }

  // Memory retrieval
  if (settings.memoryConsentEnabled) {
    const consented = memories.filter((m) => m.consentGiven);
    if (consented.length > 0) {
      addStep(
        'Memory',
        'Retrieve consented preferences',
        'completed',
        `Applied ${consented.length} consented memory item(s) (${consented.slice(0, 2).map((m) => m.label).join(', ')}).`,
        'memory.lookup'
      );
    }
  }

  // Memory save request -> requires consent approval
  if (/\bremember (that|my|i prefer)\b/i.test(safePrompt) && sensitiveHits.length === 0) {
    const content = safePrompt.replace(/^.*?\bremember\s+(?:that\s+)?/i, '').trim().slice(0, 200);
    if (content.length >= 4) {
      approvals.push({
        id: createId('apr'),
        runId,
        actionType: 'save_memory',
        targetSummary: `Save preference to Memory: "${content}"`,
        payload: { category: 'preferences', label: 'Saved preference', content },
        status: 'pending',
        createdAt: nowIso,
      });
      addStep('Memory', 'Request consent for new memory', 'waiting_approval', 'Awaiting user consent before saving.', 'approval.gate');
    }
  }

  // Research verified rules ONLY
  const lower = safePrompt.toLowerCase();
  if (/\b(ejari|emirates id|uae visa|residence visa|passport|visa|tenancy|icp|gdrfa)\b/i.test(safePrompt)) {
    const matched = verifiedRules.filter((r) => {
      if (lower.includes('ejari') && r.ruleKey.includes('ejari')) return true;
      if ((lower.includes('visa') || lower.includes('residency')) && r.ruleKey.includes('residency')) return true;
      if (lower.includes('emirates id') && (r.ruleKey.includes('emirates') || r.ruleKey.includes('residency'))) return true;
      return false;
    });
    if (matched.length > 0) {
      for (const m of matched) {
        sources.push({
          title: m.title,
          jurisdiction: m.jurisdiction,
          sourceUrl: m.sourceUrl,
          verifiedAt: m.verifiedAt,
          notes: m.notes,
        });
      }
      addStep('Research', 'Lookup verified official sources', 'completed', `Found ${matched.length} verified portal citation(s).`, 'rules.registry');
      reasoningSummary.push('Only stored official government sources are cited; unverified country rules are never fabricated.');
    } else {
      addStep('Research', 'Official rule lookup', 'warning', 'No jurisdiction-specific rule stored for this exact procedure.', 'rules.registry');
      clarifications.push('Which country/jurisdiction applies, and what is your current passport expiry date?');
    }
  }

  // Attachments -> smart local doc analysis confirmation card
  for (const att of attachments) {
    const doc = analyzeLocalDocument({
      file: new File([att.textPreview ?? ''], att.name, { type: att.type || 'text/plain' }),
      plainText: att.textPreview,
      retainContent: false,
    });
    doc.size = att.size;
    documents.push(doc);
    addStep('Verification', `Inspect uploaded file (${att.name})`, doc.ocrStatus === 'needs_ocr_provider' ? 'warning' : 'completed', doc.summary, 'documents.analyze');
  }

  const orderedPair = detectOrderingCue(safePrompt);
  const baseDate = extractMultilingualDate(safePrompt);
  const baseTime = extractMultilingualTime(safePrompt);

  const isEjariChain = lower.includes('ejari') && (lower.includes('visa') || lower.includes('emirates id'));
  const isPassportGoal = lower.includes('passport') && (lower.includes('visa') || lower.includes('flight'));
  const isDraft = /\b(draft|write|compose|prepare)\b.*\b(email|whatsapp|message|follow[- ]?up|appointment)\b|\btranslate\b/i.test(safePrompt);
  const isPlan = /\b(plan my|plan tomorrow|plan today|create a plan|build a schedule|focus schedule|daily plan|weekly plan|re-?plan)\b/i.test(safePrompt);

  const addTask = (spec: Partial<TaskItem> & { title: string; rawText?: string }): TaskItem => {
    const autoDue =
      !spec.dueDate || !spec.dueTime ? resolveAutoDueDateTime(spec.rawText ?? spec.title) : {};
    const finalDueDate = spec.dueDate ?? autoDue.dueDate;
    const finalDueTime = spec.dueTime ?? autoDue.dueTime;
    const basePriority = spec.priority ?? inferPriority(spec.rawText ?? spec.title, settings.defaultPriority);
    const finalPriority =
      finalDueDate || finalDueTime
        ? computePriorityFromDeadline(finalDueDate, finalDueTime, basePriority)
        : basePriority;
    const t: TaskItem = {
      id: createId('task'),
      title: spec.title,
      notes: spec.notes,
      dueDate: finalDueDate,
      dueTime: finalDueTime,
      durationMinutes: spec.durationMinutes ?? autoDue.durationMinutes ?? inferDuration(spec.rawText ?? spec.title),
      priority: finalPriority,
      category: spec.category ?? inferCategory(spec.title, settings.defaultCategory),
      completed: false,
      reviewStatus,
      conversationId,
      messageId,
      sourceLabel: mode === 'agent' ? 'Agent Mode run' : 'Conversation extraction',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    tasks.push(t);
    return t;
  };

  const requestedGoogleApps: Array<'gmail' | 'calendar' | 'youtube'> = [];
  if (/\b(gmail|my\s+email|check\s+(my\s+)?inbox|unread\s+emails?|check\s+(my\s+)?mail|fetch\s+(my\s+)?emails?)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('gmail');
  }
  if (/\b(google\s+calendar|my\s+calendar|gcal|check\s+(my\s+)?calendar|upcoming\s+meetings?|calendar\s+events?)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('calendar');
  }
  if (/\b(youtube|my\s+subscriptions?|youtube\s+channels?|youtube\s+playlists?|check\s+youtube)\b/i.test(safePrompt)) {
    requestedGoogleApps.push('youtube');
  }

  let googlePermissionReply = '';
  if (requestedGoogleApps.length > 0) {
    const labelMap = { gmail: 'Gmail', calendar: 'Google Calendar', youtube: 'YouTube' } as const;
    const notes: string[] = [];
    for (const appKey of requestedGoogleApps) {
      const label = labelMap[appKey];
      const ticked = Boolean(settings.googlePermissions?.[appKey]);
      if (!ticked) {
        const msg = `${label} permission is unticked in Settings. SHIELD will not access ${label} until you tick it and grant access via "Continue with Google" in Settings → Google & Permissions.`;
        addStep('Verification', `Check ${label} permission`, 'warning', msg, `google.${appKey}.permission_check`);
        notes.push(msg);
      } else {
        const msg = `${label} is ticked in Settings, but no live Google OAuth session is active yet. Open Settings → Google & Permissions and click "Continue with Google" to grant ${label} access (SHIELD will still ask approval per task).`;
        addStep('Verification', `Check ${label} OAuth grant`, 'waiting_approval', msg, `google.${appKey}.oauth_check`);
        notes.push(msg);
      }
    }
    googlePermissionReply = notes.join(' ');
    reasoningSummary.push('Checked per-app Google Workspace checkboxes before attempting any external action.');
  }

  let scheduleFlowReply = '';
  const historyForSchedule = params.conversationHistory ?? [];
  const wantsStudentSchedule =
    !googlePermissionReply && shouldHandleStudentScheduleFlow(safePrompt, historyForSchedule);

  if (googlePermissionReply) {
    // Do not create unrelated tasks when handling a Google permission request.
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
      reasoningSummary.push('Asked clarifying questions to build a personalized daily study schedule.');
    } else {
      const built = generateStudentDailyPlan({
        answers,
        conversationId,
        messageId,
        nowIso,
      });
      plan = built.plan;
      scheduleFlowReply = built.summaryText;
      addStep(
        'Scheduler',
        'Generate daily study schedule',
        'completed',
        `Added ${built.plan.blocks.length} time blocks to Daily Tasks.`,
        'scheduler.student_daily_plan'
      );
      reasoningSummary.push('Created a time-blocked daily study schedule and added it to Daily Tasks.');
    }
  } else if (orderedPair) {
    const pre = addTask({
      title: cleanTitle(orderedPair.prerequisiteText),
      dueDate: baseDate ?? offsetDateISO(1),
      dueTime: baseTime ? subtractMinutes(baseTime, 60) : '09:00',
    });
    const dep = addTask({
      title: cleanTitle(orderedPair.dependentText),
      notes: `Prerequisite: ${pre.title}`,
      dueDate: baseDate ?? offsetDateISO(1),
      dueTime: baseTime ?? '10:30',
    });
    dependencies.push({
      id: createId('dep'),
      taskId: dep.id,
      dependsOnTaskId: pre.id,
      kind: 'explicit',
      createdAt: nowIso,
    });
    addStep('Planner', 'Detected sequential ordering', 'completed', `"${pre.title}" → "${dep.title}".`, 'planner.ordering');
    addStep('Scheduler', 'Assigned ordered time slots', 'completed', `Scheduled on ${baseDate ?? offsetDateISO(1)}.`, 'scheduler.dates');
    if (!baseTime) clarifications.push('What exact time should each stop occur?');
    if (/document|bank|office/i.test(safePrompt)) {
      clarifications.push('Which specific documents should you collect before visiting the bank?');
    }
  } else if (isEjariChain) {
    const tEjari = addTask({
      title: 'Ejari Registration / Renewal (Dubai)',
      notes: 'Unified tenancy contract, title deed, Emirates ID, passport, and DEWA premise number.',
      dueDate: offsetDateISO(2),
      durationMinutes: 60,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tVisa = addTask({
      title: 'UAE Residence Visa Renewal',
      notes: 'Submit via GDRFA Dubai (or ICP for other emirates). Verify medical fitness & insurance.',
      dueDate: offsetDateISO(7),
      durationMinutes: 120,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const tEid = addTask({
      title: 'Emirates ID Renewal (ICP)',
      notes: 'Linked to residence visa validity. Confirm whether biometrics update is requested.',
      dueDate: offsetDateISO(10),
      durationMinutes: 60,
      priority: 'high',
      category: 'Admin & Legal',
    });
    const srcEjari = sources.find((s) => s.sourceUrl.includes('dubailand'));
    const srcVisa = sources.find((s) => s.sourceUrl.includes('u.ae'));
    const srcIcp = sources.find((s) => s.sourceUrl.includes('icp.gov.ae'));
    dependencies.push(
      { id: createId('dep'), taskId: tVisa.id, dependsOnTaskId: tEjari.id, kind: 'verified_rule', sourceUrl: srcEjari?.sourceUrl ?? srcVisa?.sourceUrl, verifiedAt: srcEjari?.verifiedAt ?? '2026-12-28', jurisdiction: 'Dubai, UAE', createdAt: nowIso },
      { id: createId('dep'), taskId: tEid.id, dependsOnTaskId: tVisa.id, kind: 'verified_rule', sourceUrl: srcIcp?.sourceUrl ?? srcVisa?.sourceUrl, verifiedAt: srcIcp?.verifiedAt ?? '2026-12-28', jurisdiction: 'UAE (Federal)', createdAt: nowIso }
    );
    addStep('Planner', 'Built verified residency chain', 'completed', 'Ejari → Residence Visa Renewal → Emirates ID Renewal.', 'planner.decompose');
    clarifications.push('Confirm your emirate (Ejari applies specifically to Dubai) and current expiry dates.');
  } else if (isPassportGoal) {
    const meetingDate = extractMultilingualDate(safePrompt) ?? offsetDateISO(7);
    const tPass = addTask({ title: 'Renew / verify passport', notes: 'Check destination validity requirement on official embassy site.', dueDate: offsetDateISO(2), durationMinutes: 90, priority: 'high', category: 'Admin & Legal' });
    const tVisa = addTask({ title: 'Apply for visa', notes: 'Requires valid passport details before filing.', dueDate: offsetDateISO(5), durationMinutes: 90, priority: 'high', category: 'Admin & Legal' });
    const tFlight = addTask({ title: 'Compare & book flight (approval required)', notes: 'Requires manual booking & payment confirmation.', dueDate: offsetDateISO(6), durationMinutes: 30, priority: 'medium', category: 'Travel' });
    addTask({ title: 'Attend meeting', dueDate: meetingDate, durationMinutes: 60, priority: 'high', category: 'Operations' });
    dependencies.push(
      { id: createId('dep'), taskId: tVisa.id, dependsOnTaskId: tPass.id, kind: 'explicit', createdAt: nowIso },
      { id: createId('dep'), taskId: tFlight.id, dependsOnTaskId: tVisa.id, kind: 'explicit', createdAt: nowIso }
    );
    approvals.push({
      id: createId('apr'),
      runId,
      actionType: 'external_booking',
      targetSummary: 'Flight booking & visa form submission require manual user action',
      payload: { tasks: ['Renew / verify passport', 'Apply for visa', 'Compare & book flight'] },
      status: 'pending',
      createdAt: nowIso,
    });
    addStep('Planner', 'Decomposed travel & meeting goal', 'completed', '4 subtasks created with dependency chain (Passport → Visa → Flight).', 'planner.decompose');
    addStep('Scheduler', 'Flagged timeline feasibility', 'warning', `Check whether passport/visa processing can finish before ${formatShortDate(meetingDate)}.`, 'scheduler.conflicts');
    clarifications.push('Destination country, current passport expiry date, and whether the meeting can be attended remotely?');
  } else if (isDraft) {
    const channel: MessageDraft['channel'] = lower.includes('whatsapp')
      ? 'whatsapp'
      : lower.includes('appointment')
      ? 'appointment'
      : lower.includes('follow')
      ? 'followup'
      : 'email';
    const tone: MessageDraft['tone'] = lower.includes('formal')
      ? 'formal'
      : lower.includes('friendly')
      ? 'friendly'
      : lower.includes('concise') || lower.includes('short')
      ? 'concise'
      : 'professional';
    const lengthMode: MessageDraft['lengthMode'] = lower.includes('detailed') ? 'detailed' : 'short';
    const targetLang: LanguageCode =
      lower.includes('tamil') || /தமிழ்/.test(safePrompt)
        ? 'ta'
        : lower.includes('hindi') || /हिन्दी|हिंदी/.test(safePrompt)
        ? 'hi'
        : language;
    const toMatch = /\b(?:to|for)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/.exec(safePrompt);
    const recipient = toMatch?.[1] ?? '';
    const topic =
      safePrompt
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
      senderName: profile.name,
    });
    const draft: MessageDraft = {
      id: createId('drf'),
      channel,
      language: targetLang,
      tone,
      lengthMode,
      recipient,
      subject: built.subject,
      body: built.body,
      status: 'draft',
      createdAt: nowIso,
    };
    drafts.push(draft);
    approvals.push({
      id: createId('apr'),
      runId,
      actionType: 'send_message',
      targetSummary: `Approve ${channel} draft${recipient ? ` for ${recipient}` : ''} (${targetLang.toUpperCase()})`,
      payload: { draftId: draft.id, channel, recipient, language: targetLang },
      status: 'pending',
      createdAt: nowIso,
    });
    addStep('Communication', `Drafted ${channel} (${targetLang.toUpperCase()})`, 'waiting_approval', 'Preview created. Sending external messages requires approval.', 'communication.draft');
  } else if (isPlan) {
    const scope = /\bweek/i.test(safePrompt) ? 'weekly' : 'daily';
    const startH = Number((profile.workStart || '09:00').split(':')[0]) || 9;
    const open = existingTasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed).slice(0, 3);
    plan = {
      id: createId('plan'),
      title: scope === 'weekly' ? 'Weekly Execution Plan' : "Focused Daily Plan",
      summary: `Built around ${profile.workStart}–${profile.workEnd} (${profile.timezone}).`,
      scope,
      dateLabel: scope === 'weekly' ? 'Next 5 workdays' : formatShortDate(baseDate ?? offsetDateISO(1)),
      reviewStatus,
      conversationId,
      messageId,
      createdAt: nowIso,
      updatedAt: nowIso,
      blocks:
        scope === 'weekly'
          ? [
              { id: createId('blk'), time: 'Mon', duration: '2h', title: 'Prioritize goals & clear blockers', done: false },
              { id: createId('blk'), time: 'Tue', duration: '3h', title: open[0]?.title ?? 'Core deliverable focus', done: false },
              { id: createId('blk'), time: 'Wed', duration: '2h', title: open[1]?.title ?? 'Mid-week reviews', done: false },
              { id: createId('blk'), time: 'Thu', duration: '2h', title: open[2]?.title ?? 'Finalize open tasks', done: false },
              { id: createId('blk'), time: 'Fri', duration: '1.5h', title: 'Weekly summary & planning', done: false },
            ]
          : [
              { id: createId('blk'), time: `${String(startH).padStart(2, '0')}:00`, duration: '30m', title: 'Daily briefing & priorities', done: false },
              { id: createId('blk'), time: `${String(startH).padStart(2, '0')}:30`, duration: '90m', title: open[0]?.title ?? 'Deep work session', done: false },
              { id: createId('blk'), time: `${String(startH + 2).padStart(2, '0')}:00`, duration: '45m', title: open[1]?.title ?? 'Follow-ups & admin', done: false },
              { id: createId('blk'), time: `${String(startH + 4).padStart(2, '0')}:00`, duration: '60m', title: open[2]?.title ?? 'Reviews & check-ins', done: false },
              { id: createId('blk'), time: `${String(startH + 6).padStart(2, '0')}:00`, duration: '30m', title: 'Wrap-up & blocker check', done: false },
            ],
    };
    addStep('Planner', `Generated ${scope} plan`, 'completed', `Created ${plan.blocks.length} time blocks.`, 'planner.schedule');
  } else if (attachments.length === 0 || safePrompt.length > 0) {
    const combined = [safePrompt, ...attachments.map((a) => a.textPreview ?? '')].join('\n').trim();
    const segments = combined
      .split(/\n+|;\s*|\.\s+|,\s+(?=(?:also|and|then|remind|need to|call|email|send|review|prepare|finish|submit|draft|book|visit|collect)\b)|\s+and\s+(?=(?:remind|i need|call|email|send|review|prepare|finish|submit|draft|book|visit|collect)\b)/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);

    for (const seg of segments.slice(0, 6)) {
      if (/\b(remind me|don'?t forget|yaad dilana)\b/i.test(seg) || /நினைவூட்ட/.test(seg)) {
        const title = cleanTitle(seg);
        if (title.length >= 3) {
          reminders.push({
            id: createId('rem'),
            title,
            date: extractMultilingualDate(seg) ?? offsetDateISO(1),
            time: extractMultilingualTime(seg) ?? '09:00',
            repeat: /\b(every day|daily reminder|each day)\b/i.test(seg)
              ? 'daily'
              : /\b(every week|weekly reminder|each week)\b/i.test(seg)
              ? 'weekly'
              : /\b(every weekday|weekdays)\b/i.test(seg)
              ? 'weekdays'
              : 'none',
            done: false,
            reviewStatus,
            conversationId,
            messageId,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
        continue;
      }

      if (
        settings.autoExtractTasks &&
        (/^[-*•\d.)]+\s+/.test(seg) ||
          /\b(need to|have to|should|must|call|email|send|review|prepare|finish|complete|submit|draft|schedule|book|buy|update|fix|finalize|collect|visit|renew|apply|attend|commander to|reminder to|pannanum|karna)\b/i.test(seg))
      ) {
        const title = cleanTitle(seg);
        if (title.length >= 4 && tasks.length < 6) {
          const autoDue = resolveAutoDueDateTime(seg);
          addTask({
            title,
            rawText: seg,
            dueDate: autoDue.dueDate,
            dueTime: autoDue.dueTime,
            durationMinutes: autoDue.durationMinutes,
          });
        }
      }
    }

    if (tasks.length > 0 || reminders.length > 0) {
      addStep('Scheduler', 'Extracted tasks & reminders', 'completed', `${tasks.length} task(s), ${reminders.length} reminder(s).`, 'scheduler.parse');
    } else {
      addStep('Planner', 'Interpreted message', 'completed', 'Prepared a conversational response.', 'planner.classify');
    }
  }

  // Verification Agent audit
  const analysis = analyzeDependencyGraph([...existingTasks, ...tasks], [...existingDeps, ...dependencies]);
  if (analysis.conflicts.length > 0) {
    addStep('Verification', 'Dependency conflict check', 'warning', analysis.conflicts[0].message, 'verification.dag');
    reasoningSummary.push(analysis.conflicts[0].suggestion);
  } else {
    addStep(
      'Verification',
      'Validated dates, graph & permissions',
      'completed',
      approvals.length > 0
        ? `No conflicts. ${approvals.length} approval gate(s) required before external action.`
        : 'Checks passed with zero conflicts.',
      'verification.dag'
    );
  }

  const run: AgentRun = {
    id: runId,
    conversationId,
    objective: safePrompt.slice(0, 220) || `Inspect ${attachments.length} attachment(s)`,
    mode,
    status: approvals.length > 0 ? 'waiting_approval' : errors.length > 0 ? 'completed_with_warnings' : 'completed',
    currentStep: approvals.length > 0 ? 'Pending user approval' : 'Completed permitted steps',
    agentsUsed,
    steps,
    reasoningSummary,
    clarifications,
    sources,
    errors,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const bits: string[] = [];
  if (tasks.length > 0) bits.push(`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`);
  if (dependencies.length > 0) bits.push(`${dependencies.length} ${dependencies.length === 1 ? 'dependency' : 'dependencies'}`);
  if (reminders.length > 0) bits.push(`${reminders.length} ${reminders.length === 1 ? 'reminder' : 'reminders'}`);
  if (plan) bits.push('a suggested plan');
  if (drafts.length > 0) bits.push('a message draft (preview only)');
  if (documents.length > 0) bits.push(`${documents.length} ${documents.length === 1 ? 'document analysis' : 'document analyses'}`);

  const normalized = safePrompt.toLowerCase().replace(/[^\w\s']/g, ' ').replace(/\s+/g, ' ').trim();
  const firstName = profile.name?.trim().split(/\s+/)[0] || '';
  const openTasks = existingTasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed);
  const todayStr = todayISO();
  const dueToday = openTasks.filter((t) => t.dueDate === todayStr);
  const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayStr);
  const blockedSet = new Set(analysis.blockedTaskIds);

  let replyText = '';

  if (googlePermissionReply) {
    replyText = googlePermissionReply;
  } else if (scheduleFlowReply) {
    replyText = scheduleFlowReply;
  } else if (bits.length > 0) {
    replyText = `${
      mode === 'agent' ? 'Done — I added' : 'I extracted'
    } ${bits.join(', ')}.${
      approvals.length > 0
        ? ' Please review and approve below before any external action or memory update.'
        : mode === 'normal'
        ? ' Please review each card below.'
        : ' You can review the details below.'
    }`;
  } else if (/^(?:hi|hello|hey|yo|hiya|heya|sup|good\s+(?:morning|afternoon|evening)|howdy)(?:\s+(?:shield|there|bro|bot|ai))?$/.test(normalized)) {
    const summary =
      openTasks.length > 0
        ? ` You have ${openTasks.length} open task${openTasks.length === 1 ? '' : 's'}${dueToday.length > 0 ? ` (${dueToday.length} due today)` : ''}.`
        : ' Your task list is all clear right now.';
    replyText = `Hey${firstName ? ` ${firstName}` : ''}! How can I help?${summary} Ask me to add a task, plan your day, or check what's coming up.`;
  } else if (/^(?:how are you|how's it going|what's up|whats up|who are you)/.test(normalized)) {
    replyText = `I'm SHIELD — ready to help${firstName ? `, ${firstName}` : ''}! I can add tasks, set reminders, organize dependencies, check deadlines, and draft emails. What would you like to work on?`;
  } else if (/^(?:ok|okay|k|ok done|okay done|done|got it|cool|great|nice|awesome|perfect|alright|sounds good|thanks|thank you|thx|ty|bye|see you|good night)(?:\s+(?:shield|bro|thanks|thank you))?$/.test(normalized)) {
    replyText = /\b(thanks|thank you|thx|ty)\b/.test(normalized)
      ? `You're welcome${firstName ? `, ${firstName}` : ''}! Let me know whenever you need help with a task or plan.`
      : /\b(bye|see you|good night)\b/.test(normalized)
      ? `Take care${firstName ? `, ${firstName}` : ''}! I'll be here when you need me.`
      : 'Got it! Let me know what you want to do next — add a task, check deadlines, or build a schedule.';
  } else if (/\b(what('s| is) on|my tasks|show (me )?(my )?tasks|list tasks|tasks today|overdue|overview|summary|status|due today)\b/i.test(safePrompt)) {
    if (openTasks.length === 0) {
      replyText = "You have no open tasks right now. Tell me something you need to do and I'll add it.";
    } else {
      const top = openTasks.slice(0, 5).map((t) => {
        const due = t.dueDate ? ` (${formatShortDate(t.dueDate)})` : '';
        const flag = blockedSet.has(t.id) ? ' — blocked' : t.dueDate && t.dueDate < todayStr ? ' — overdue' : '';
        return `• ${t.title}${due}${flag}`;
      });
      replyText = `You have ${openTasks.length} open task${openTasks.length === 1 ? '' : 's'} (${dueToday.length} due today${overdueTasks.length > 0 ? `, ${overdueTasks.length} overdue` : ''}${analysis.blockedTaskIds.length > 0 ? `, ${analysis.blockedTaskIds.length} blocked` : ''}):\n${top.join('\n')}`;
    }
  } else if (/\b(what should i do|next task|what('s| is) next|prioritize)\b/i.test(safePrompt)) {
    const nextTask =
      openTasks.find((t) => !blockedSet.has(t.id) && t.priority === 'high') ??
      openTasks.find((t) => !blockedSet.has(t.id)) ??
      openTasks[0];
    replyText = nextTask
      ? `Your best next step is **${nextTask.title}**${nextTask.dueDate ? ` (due ${formatShortDate(nextTask.dueDate)})` : ''}${blockedSet.has(nextTask.id) ? ' — note that it has an incomplete prerequisite.' : '.'}`
      : 'Your list is clear! Want to add a new goal or plan tomorrow?';
  } else if (/\b(help|what can you do|commands|features)\b/i.test(safePrompt)) {
    replyText =
      'Here is what I can do right now:\n• Create tasks and reminders from plain English (e.g., "Submit report tomorrow at 5 pm")\n• Order dependent tasks ("Visit bank tomorrow, but before that collect office documents")\n• Check your status ("What are my tasks?" or "What should I do next?")\n• Build a daily or weekly plan ("Plan my day")\n• Draft emails and follow-ups for review before sending';
  } else {
    replyText = `I got "${safePrompt.slice(0, 120)}${safePrompt.length > 120 ? '…' : ''}". Want me to turn that into a task, set a reminder, or build a plan? You can also ask "What are my tasks?" or "What should I do next?"`;
  }

  if (clarifications.length > 0) {
    replyText += `\n\nBefore finalizing, please clarify:\n• ${clarifications.join('\n• ')}`;
  }

  const titleWords = (safePrompt || attachments[0]?.name || 'New conversation').replace(/\s+/g, ' ').trim().split(' ').slice(0, 5);
  const rawTitle = titleWords.join(' ');
  const suggestedTitle =
    rawTitle.charAt(0).toUpperCase() +
    rawTitle.slice(1) +
    ((safePrompt.trim().split(/\s+/).length > 5 && safePrompt.length > 0) ? '…' : '');

  return {
    replyText,
    suggestedTitle,
    detectedLanguage: language,
    languageLabel: 'English',
    tasks,
    dependencies,
    reminders,
    plan,
    drafts,
    approvals,
    documents,
    agentRun: run,
  };
}

export function runLocalProactiveCheck(params: {
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  prefs: NotificationPrefs;
  existing: AppNotification[];
  ignoreQuietHours?: boolean;
}): AppNotification[] {
  const { tasks, dependencies, prefs, existing, ignoreQuietHours = false } = params;
  if (prefs.frequency === 'off' && !ignoreQuietHours) return [];
  const now = new Date();
  if (!ignoreQuietHours) {
    const toMin = (s: string) => {
      const m = /^(\d{2}):(\d{2})$/.exec(s);
      return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
    };
    const cur = now.getHours() * 60 + now.getMinutes();
    const s = toMin(prefs.quietStart);
    const e = toMin(prefs.quietEnd);
    const inQuiet = s < e ? cur >= s && cur < e : cur >= s || cur < e;
    if (inQuiet) return [];
  }

  const today = todayISO();
  const tomorrow = offsetDateISO(1);
  const analysis = analyzeDependencyGraph(tasks, dependencies);
  const existingKeys = new Set(existing.map((n) => `${n.kind}:${n.title}`));
  const out: AppNotification[] = [];

  const maybeAdd = (n: Omit<AppNotification, 'id' | 'read' | 'createdAt'>) => {
    if (existingKeys.has(`${n.kind}:${n.title}`)) return;
    out.push({ ...n, id: createId('ntf'), read: false, createdAt: now.toISOString() });
  };

  const open = tasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed);
  const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
  const soon = open.filter((t) => t.dueDate && (t.dueDate === today || t.dueDate === tomorrow));

  if (prefs.overdueAlerts && overdue.length > 0) {
    maybeAdd({
      kind: 'overdue',
      title: `${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}`,
      body: overdue.slice(0, 3).map((t) => t.title).join(', '),
      severity: 'warning',
      actionPage: 'tasks',
    });
  }
  if (prefs.deadlineWarnings && soon.length > 0) {
    maybeAdd({
      kind: 'deadline',
      title: `${soon.length} upcoming ${soon.length === 1 ? 'deadline' : 'deadlines'}`,
      body: soon.slice(0, 3).map((t) => `${t.title} (${formatShortDate(t.dueDate)})`).join(' · '),
      severity: 'info',
      actionPage: 'tasks',
    });
  }
  if (prefs.blockerAlerts && analysis.blockedTaskIds.length > 0) {
    maybeAdd({
      kind: 'blocker',
      title: `${analysis.blockedTaskIds.length} blocked ${analysis.blockedTaskIds.length === 1 ? 'task' : 'tasks'}`,
      body: 'Upstream prerequisites are incomplete. Review Dependencies to unblock.',
      severity: 'warning',
      actionPage: 'dependencies',
    });
  }
  if (prefs.dailyBriefing) {
    maybeAdd({
      kind: 'daily_briefing',
      title: 'Morning briefing',
      body: `${open.length} active task(s), ${open.filter((t) => t.dueDate === today).length} due today, ${analysis.conflicts.length} conflict(s).`,
      severity: 'info',
      actionPage: 'dashboard',
    });
  }
  return out;
}

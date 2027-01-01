import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { getDb, logAudit, DB_PATH } from './db.ts';
import {
  applySecurityHeaders,
  checkRateLimit,
  createSessionToken,
  encryptSecret,
  hashPassword,
  hashToken,
  inspectForPromptInjection,
  safeId,
  validateUploadMeta,
  verifyPassword,
} from './security.ts';
import { analyzeDependencyGraph, type DependencyEdge, type GraphTaskNode } from './dependencies.ts';
import { analyzeDocumentPayload } from './documents.ts';
import { buildDraftMessage, parseVoiceCorrection, parseVoiceTask, type LanguageCode } from './multilingual.ts';
import {
  deserializeAgentRun,
  deserializeApproval,
  deserializeDep,
  deserializeDraft,
  deserializePlan,
  deserializeReminder,
  deserializeTask,
  runMultiAgentOrchestrator,
} from './orchestrator.ts';
import { runProactiveChecksForUser, startProactiveScheduler } from './scheduler.ts';
import {
  disconnectGoogleAccount,
  exchangeGoogleCallback,
  executeApprovedCalendarCreate,
  executeApprovedGmailDraft,
  executeApprovedGmailSend,
  executeApprovedGoogleRead,
  getGoogleClientConfig,
  getGoogleStatus,
  saveGoogleClientConfig,
  updateGoogleEnabledApps,
  buildGoogleAuthUrl,
  GOOGLE_APP_LABELS,
  type GoogleAppKey,
} from './google.ts';

const PORT = Number(process.env.PORT || 3001);
const SESSION_COOKIE = 'shield_session';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  const payload = JSON.stringify(body);
  res.writeHead(
    status,
    applySecurityHeaders({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    })
  );
  res.end(payload);
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const header = req.headers.cookie ?? '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

async function readJsonBody(req: IncomingMessage, maxBytes = 12 * 1024 * 1024): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedUser(req: IncomingMessage): { id: string; email: string; name: string } | null {
  const db = getDb();
  const cookies = parseCookies(req);
  const raw = cookies[SESSION_COOKIE];
  if (!raw) return null;
  const hash = hashToken(raw);
  const row = db
    .prepare(`
      SELECT u.id, u.email, u.name, s.expires_at
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(hash) as { id: string; email: string; name: string; expires_at: string } | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return { id: row.id, email: row.email, name: row.name };
}

function formatIcsDate(iso: string): string {
  return iso.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req.socket.remoteAddress ?? 'local');
}

function buildSessionCookie(req: IncomingMessage, value: string, maxAgeSeconds: number): string {
  const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim().toLowerCase();
  const isSecure = proto === 'https' || process.env.COOKIE_SECURE === 'true';
  return `${SESSION_COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${isSecure ? '; Secure' : ''}`;
}

function buildWorkspacePayload(userId: string) {
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, email, name, role, location, timezone, bio, work_start, work_end, member_since FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown>;

  const convRows = db
    .prepare('SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as Array<Record<string, unknown>>;

  const msgRows = db
    .prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY created_at ASC')
    .all(userId) as Array<Record<string, unknown>>;

  const messagesByConv = new Map<string, Array<Record<string, unknown>>>();
  for (const m of msgRows) {
    const cid = String(m.conversation_id);
    if (!messagesByConv.has(cid)) messagesByConv.set(cid, []);
    const meta = JSON.parse(String(m.metadata_json || '{}'));
    messagesByConv.get(cid)!.push({
      id: m.id,
      role: m.role,
      content: m.content,
      language: m.language,
      viaVoice: Number(m.via_voice) === 1 || undefined,
      createdAt: m.created_at,
      ...meta,
    });
  }

  const tasks = (
    db.prepare('SELECT * FROM tasks WHERE user_id = ? ORDER BY created_at DESC').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeTask);

  const dependencies = (
    db.prepare('SELECT * FROM task_dependencies WHERE user_id = ?').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeDep);

  const plans = (
    db.prepare('SELECT * FROM plans WHERE user_id = ? ORDER BY created_at DESC').all(userId) as Array<Record<string, unknown>>
  ).map(deserializePlan);

  const reminders = (
    db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY date ASC, time ASC').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeReminder);

  const memories = (
    db.prepare('SELECT * FROM memories WHERE user_id = ? ORDER BY updated_at DESC').all(userId) as Array<Record<string, unknown>>
  ).map((m) => ({
    id: m.id,
    category: m.category,
    label: m.label,
    content: m.content,
    consentGiven: Number(m.consent_given) === 1,
    source: m.source,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
  }));

  const documents = (
    db.prepare('SELECT * FROM documents WHERE user_id = ? ORDER BY created_at DESC').all(userId) as Array<Record<string, unknown>>
  ).map((d) => ({
    id: d.id,
    filename: d.filename,
    mimeType: d.mime_type,
    size: d.size,
    docType: d.doc_type,
    ocrStatus: d.ocr_status,
    ocrNote: d.ocr_note,
    extractedDates: JSON.parse(String(d.extracted_dates_json || '[]')),
    expiryDate: d.expiry_date ?? undefined,
    actionItems: JSON.parse(String(d.action_items_json || '[]')),
    missingChecklist: JSON.parse(String(d.missing_checklist_json || '[]')),
    linkedTaskId: d.linked_task_id ?? undefined,
    contentRetained: Number(d.content_retained) === 1,
    textSnippet: d.text_snippet ?? undefined,
    summary: d.summary,
    verified: Number(d.verified) === 1,
    createdAt: d.created_at,
  }));

  const agentRuns = (
    db.prepare('SELECT * FROM agent_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeAgentRun);

  const approvals = (
    db.prepare('SELECT * FROM approvals WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeApproval);

  const drafts = (
    db.prepare('SELECT * FROM drafts WHERE user_id = ? ORDER BY created_at DESC').all(userId) as Array<Record<string, unknown>>
  ).map(deserializeDraft);

  const notifications = (
    db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60').all(userId) as Array<Record<string, unknown>>
  ).map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    severity: n.severity,
    read: Number(n.read) === 1,
    actionPage: n.action_page ?? undefined,
    createdAt: n.created_at,
  }));

  const prefsRow = db
    .prepare('SELECT * FROM notification_prefs WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  const calendarEvents = (
    db.prepare('SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_iso ASC').all(userId) as Array<Record<string, unknown>>
  ).map((e) => ({
    id: e.id,
    externalId: e.external_id ?? undefined,
    provider: e.provider,
    title: e.title,
    startIso: e.start_iso,
    endIso: e.end_iso,
    status: e.status,
    taskId: e.task_id ?? undefined,
    createdAt: e.created_at,
  }));

  const verifiedRules = (
    db.prepare('SELECT * FROM verified_rules ORDER BY verified_at DESC').all() as Array<Record<string, unknown>>
  ).map((r) => ({
    id: r.id,
    ruleKey: r.rule_key,
    jurisdiction: r.jurisdiction,
    title: r.title,
    chain: JSON.parse(String(r.chain_json || '[]')),
    sourceUrl: r.source_url,
    verifiedAt: r.verified_at,
    notes: r.notes,
  }));

  const secretRows = db
    .prepare('SELECT provider, last_four, updated_at FROM api_secrets WHERE user_id = ?')
    .all(userId) as Array<{ provider: string; last_four: string; updated_at: string }>;

  const settingsRow = db
    .prepare('SELECT json_value FROM settings WHERE user_id = ?')
    .get(userId) as { json_value: string } | undefined;

  const auditLogs = (
    db.prepare('SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 80').all(userId) as Array<Record<string, unknown>>
  ).map((a) => ({
    id: a.id,
    eventType: a.event_type,
    actor: a.actor,
    targetType: a.target_type ?? undefined,
    targetId: a.target_id ?? undefined,
    details: JSON.parse(String(a.details_json || '{}')),
    createdAt: a.created_at,
  }));

  return {
    profile: {
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      location: userRow.location,
      timezone: userRow.timezone,
      bio: userRow.bio,
      workStart: userRow.work_start,
      workEnd: userRow.work_end,
      memberSince: userRow.member_since,
    },
    settings: settingsRow ? JSON.parse(settingsRow.json_value) : null,
    conversations: convRows.map((c) => ({
      id: c.id,
      title: c.title,
      mode: c.mode,
      messages: messagesByConv.get(String(c.id)) ?? [],
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    })),
    tasks,
    dependencies,
    plans,
    reminders,
    memories,
    documents,
    agentRuns,
    approvals,
    drafts,
    notifications,
    notificationPrefs: prefsRow
      ? {
          frequency: prefsRow.frequency,
          quietStart: prefsRow.quiet_start,
          quietEnd: prefsRow.quiet_end,
          dailyBriefing: Number(prefsRow.daily_briefing) === 1,
          deadlineWarnings: Number(prefsRow.deadline_warnings) === 1,
          overdueAlerts: Number(prefsRow.overdue_alerts) === 1,
          blockerAlerts: Number(prefsRow.blocker_alerts) === 1,
          weeklySummary: Number(prefsRow.weekly_summary) === 1,
        }
      : {
          frequency: 'normal',
          quietStart: '22:00',
          quietEnd: '07:00',
          dailyBriefing: true,
          deadlineWarnings: true,
          overdueAlerts: true,
          blockerAlerts: true,
          weeklySummary: true,
        },
    calendarEvents,
    verifiedRules,
    configuredProviders: secretRows.map((s) => ({
      provider: s.provider,
      lastFour: s.last_four,
      updatedAt: s.updated_at,
    })),
    auditLogs,
  };
}

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const ip = getClientIp(req);
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method ?? 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, applySecurityHeaders({}));
    res.end();
    return;
  }

  // Sliding-window rate limit
  const rl = checkRateLimit(`${ip}:${pathname.startsWith('/api/auth') ? 'auth' : 'api'}`, pathname.startsWith('/api/auth') ? 30 : 200, 60_000);
  if (!rl.allowed) {
    sendJson(res, 429, { error: 'Rate limit exceeded. Please retry shortly.' });
    return;
  }

  const db = getDb();

  // ---- Public health ----
  if (pathname === '/' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      service: 'SHIELD API',
      health: '/api/health',
    });
    return;
  }

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      mode: 'server',
      database: 'sqlite',
      dbPath: DB_PATH,
      googleCalendarOAuthConfigured: Boolean(getGoogleClientConfig()),
      envLlmConfigured: Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY),
    });
    return;
  }

  // ---- Google OAuth 2.0 & Granular App Permissions ----
  if (pathname === '/api/google/status' && method === 'GET') {
    const maybeUser = getAuthenticatedUser(req);
    sendJson(res, 200, getGoogleStatus(db, maybeUser?.id ?? null));
    return;
  }

  if (pathname === '/api/google/config' && method === 'POST') {
    // Localhost-only administrative setup for Google OAuth Web Client credentials
    const remote = String(req.socket.remoteAddress ?? '');
    const isLocal = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1' || remote === '';
    if (!isLocal) {
      sendJson(res, 403, { error: 'OAuth client configuration is restricted to localhost.' });
      return;
    }
    const body = await readJsonBody(req);
    try {
      const saved = saveGoogleClientConfig({
        clientId: String(body.clientId ?? ''),
        clientSecret: String(body.clientSecret ?? ''),
        redirectUri: body.redirectUri ? String(body.redirectUri) : undefined,
      });
      logAudit({ eventType: 'google.oauth_config_saved', actor: 'local_admin', details: { clientIdTail: saved.clientIdTail }, ip });
      sendJson(res, 200, { ok: true, oauthConfigured: true, ...saved });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid OAuth client configuration.' });
    }
    return;
  }

  if (pathname === '/api/google/auth-url' && method === 'GET') {
    const maybeUser = getAuthenticatedUser(req);
    const requestedApps = {
      gmail: url.searchParams.get('gmail') === '1',
      calendar: url.searchParams.get('calendar') === '1',
      youtube: url.searchParams.get('youtube') === '1',
    };
    const returnTo = url.searchParams.get('returnTo') || undefined;
    try {
      const result = buildGoogleAuthUrl({ db, userId: maybeUser?.id ?? null, requestedApps, returnTo });
      logAudit({
        userId: maybeUser?.id ?? null,
        eventType: 'google.oauth_started',
        actor: 'user',
        details: { requestedApps, scopes: result.scopes },
        ip,
      });
      sendJson(res, 200, result);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'OAUTH_ERROR';
      if (code === 'GOOGLE_OAUTH_NOT_CONFIGURED') {
        sendJson(res, 412, {
          error: 'Google OAuth Client ID & Secret are not configured yet. Add them in Settings → Google & Permissions or set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
        });
        return;
      }
      sendJson(res, 400, { error: code });
    }
    return;
  }

  if (pathname === '/api/google/callback' && method === 'GET') {
    const oauthErr = url.searchParams.get('error');
    const code = url.searchParams.get('code') || '';
    const state = url.searchParams.get('state') || '';
    const fallbackOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
    if (oauthErr) {
      res.writeHead(302, applySecurityHeaders({ Location: `${fallbackOrigin}/#google=error:${encodeURIComponent(oauthErr)}` }));
      res.end();
      return;
    }
    if (!code || !state) {
      res.writeHead(302, applySecurityHeaders({ Location: `${fallbackOrigin}/#google=error:missing_code_or_state` }));
      res.end();
      return;
    }
    try {
      const result = await exchangeGoogleCallback({ db, code, state });
      const token = createSessionToken();
      db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
        token.hash,
        result.userId,
        new Date(Date.now() + SESSION_TTL_MS).toISOString(),
        new Date().toISOString()
      );
      logAudit({
        userId: result.userId,
        eventType: 'google.connected',
        actor: 'user',
        details: { email: result.email, grantedScopes: result.grantedScopes, enabledApps: result.enabledApps },
        ip,
      });
      res.writeHead(
        302,
        applySecurityHeaders({
          Location: `${result.returnTo}/#google=connected`,
          'Set-Cookie': buildSessionCookie(req, token.raw, Math.floor(SESSION_TTL_MS / 1000)),
        })
      );
      res.end();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'oauth_callback_failed';
      res.writeHead(302, applySecurityHeaders({ Location: `${fallbackOrigin}/#google=error:${encodeURIComponent(msg.slice(0, 100))}` }));
      res.end();
    }
    return;
  }

  // ---- Voice Command Parse API (stateless deterministic, prompt-injection safe) ----
  if (pathname === '/api/voice/parse' && method === 'POST') {
    const body = await readJsonBody(req);
    const rawTranscript = String(body.transcript ?? '').slice(0, 600);
    const safety = inspectForPromptInjection(rawTranscript);
    const stage = String(body.stage ?? 'recording_command');
    const draft = (body.draft && typeof body.draft === 'object' ? body.draft : {}) as {
      title?: string;
      date?: string;
      time?: string;
      durationMinutes?: number;
    };

    if (stage === 'confirming') {
      if (/\b(yes|yeah|yep|confirm|save|okay|ok|sure|done|do it)\b/i.test(safety.sanitizedText)) {
        sendJson(res, 200, { action: 'confirm', engine: 'deterministic', injectionFlagged: safety.flagged });
        return;
      }
      if (/\b(no|cancel|stop|never mind|discard|abort)\b/i.test(safety.sanitizedText)) {
        sendJson(res, 200, { action: 'cancel', engine: 'deterministic', injectionFlagged: safety.flagged });
        return;
      }
      const correction = parseVoiceCorrection(safety.sanitizedText);
      if (correction) {
        const nextTitle = correction.title ?? draft.title ?? '';
        const nextDate = correction.dueDate ?? draft.date ?? '';
        const nextTime = correction.dueTime ?? draft.time ?? '';
        const nextDur = correction.durationMinutes ?? draft.durationMinutes;
        sendJson(res, 200, {
          action: 'update',
          engine: 'deterministic',
          title: nextTitle,
          dueDate: nextDate || undefined,
          dueTime: nextTime || undefined,
          durationMinutes: nextDur,
          missingFields: [
            ...(!nextTitle ? ['title'] : []),
            ...(!nextDate ? ['date'] : []),
            ...(!nextTime ? ['time'] : []),
          ],
          injectionFlagged: safety.flagged,
        });
        return;
      }
    }

    const parsed = parseVoiceTask(safety.sanitizedText);
    const title =
      stage === 'asking_duration' && draft.title ? draft.title : parsed.title || draft.title || '';
    const dueDate = parsed.dueDate ?? draft.date;
    const dueTime = parsed.dueTime ?? draft.time;
    const durationMinutes = parsed.durationMinutes ?? draft.durationMinutes;
    const missingFields: string[] = [];
    if (!title || title.length < 3) missingFields.push('title');
    if (!dueDate) missingFields.push('date');
    if (!dueTime) missingFields.push('time');

    const nextStage = missingFields.includes('title')
      ? 'asking_task'
      : missingFields.length > 0
      ? 'asking_duration'
      : 'confirming';

    const promptMessage =
      nextStage === 'asking_task'
        ? 'I did not catch the task. Please tell me what you need to do.'
        : nextStage === 'asking_duration'
        ? !dueDate && !dueTime
          ? `Got "${title}". Please tell me the time duration or deadline (for example, in 30 minutes, tomorrow 5 p.m., or Monday 9:00 p.m.).`
          : !dueDate
          ? `Got "${title}". Please tell me the date (today, tomorrow, or a weekday like Monday).`
          : `Got "${title}". Please tell me the exact time (for example, 9:00 p.m. or 30 minutes).`
        : `Please verify: ${title}, due ${dueDate} at ${dueTime}${durationMinutes ? ` (${durationMinutes} min)` : ''}. Say yes to save and set alarm, say "change time to..." to edit, or cancel.`;

    sendJson(res, 200, {
      action: 'parsed',
      engine: 'deterministic',
      title,
      dueDate,
      dueTime,
      durationMinutes,
      language: parsed.language,
      languageLabel: parsed.languageLabel,
      missingFields,
      nextStage,
      promptMessage,
      injectionFlagged: safety.flagged,
    });
    return;
  }

  // ---- Public auth endpoints ----
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const name = String(body.name ?? '').trim();
    const rawEmail = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '');
    if (!name || name.length < 2) {
      sendJson(res, 400, { error: 'Please enter your name (at least 2 characters).' });
      return;
    }
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'user';
    const email = rawEmail || `${slug}@local.shield`;
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      sendJson(res, 400, { error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      sendJson(res, 400, { error: 'Password must be at least 8 characters.' });
      return;
    }
    const existing = rawEmail
      ? db.prepare('SELECT id FROM users WHERE email = ?').get(email)
      : db
          .prepare('SELECT id FROM users WHERE email = ? OR LOWER(name) = LOWER(?)')
          .get(email, name);
    if (existing) {
      sendJson(res, 409, {
        error: rawEmail
          ? 'An account with this email already exists.'
          : 'An account with this name already exists. Please sign in instead.',
      });
      return;
    }

    const userId = safeId('usr');
    const nowIso = new Date().toISOString();
    const memberSince = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, member_since, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, email, name, hashPassword(password), memberSince, nowIso);
    db.prepare('INSERT OR IGNORE INTO notification_prefs (user_id) VALUES (?)').run(userId);

    const token = createSessionToken();
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      token.hash,
      userId,
      new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      nowIso
    );
    logAudit({ userId, eventType: 'auth.register', actor: 'user', targetType: 'user', targetId: userId, ip });
    sendJson(
      res,
      201,
      { user: { id: userId, email, name } },
      {
        'Set-Cookie': buildSessionCookie(req, token.raw, Math.floor(SESSION_TTL_MS / 1000)),
      }
    );
    return;
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email ?? '').trim().toLowerCase();
    const name = String(body.name ?? '').trim();
    const password = String(body.password ?? '');
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const user = (
      email
        ? db
            .prepare('SELECT id, email, name, password_hash FROM users WHERE email = ?')
            .get(email)
        : db
            .prepare('SELECT id, email, name, password_hash FROM users WHERE LOWER(name) = LOWER(?) OR email = ?')
            .get(name, `${slug}@local.shield`)
    ) as { id: string; email: string; name: string; password_hash: string } | undefined;

    if (!user || !verifyPassword(password, user.password_hash)) {
      logAudit({ eventType: 'auth.login_failed', actor: 'anonymous', details: { email: email || name }, ip });
      sendJson(res, 401, { error: email ? 'Invalid email or password.' : 'Invalid name or password.' });
      return;
    }

    const token = createSessionToken();
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)').run(
      token.hash,
      user.id,
      new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      new Date().toISOString()
    );
    logAudit({ userId: user.id, eventType: 'auth.login', actor: 'user', targetType: 'user', targetId: user.id, ip });
    sendJson(
      res,
      200,
      { user: { id: user.id, email: user.email, name: user.name } },
      {
        'Set-Cookie': buildSessionCookie(req, token.raw, Math.floor(SESSION_TTL_MS / 1000)),
      }
    );
    return;
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const raw = parseCookies(req)[SESSION_COOKIE];
    if (raw) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(raw));
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildSessionCookie(req, '', 0) });
    return;
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getAuthenticatedUser(req);
    sendJson(res, 200, { user });
    return;
  }

  // ---- Require Authentication for all workspace endpoints ----
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Authentication required.' });
    return;
  }

  if (pathname === '/api/workspace' && method === 'GET') {
    sendJson(res, 200, buildWorkspacePayload(user.id));
    return;
  }

  // ---- Multi-Agent Run ----
  if (pathname === '/api/agent/run' && method === 'POST') {
    const body = await readJsonBody(req);
    const prompt = String(body.prompt ?? '').trim();
    if (!prompt) {
      sendJson(res, 400, { error: 'Prompt cannot be empty.' });
      return;
    }
    const mode = body.mode === 'normal' ? 'normal' : 'agent';
    const convId = body.conversationId ? String(body.conversationId) : safeId('conv');
    const nowIso = new Date().toISOString();

    const existingConv = db
      .prepare('SELECT id FROM conversations WHERE id = ? AND user_id = ?')
      .get(convId, user.id);

    if (!existingConv) {
      db.prepare('INSERT INTO conversations (id, user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        convId,
        user.id,
        prompt.slice(0, 48),
        mode,
        nowIso,
        nowIso
      );
    }

    const userMsgId = safeId('msg');
    const assistantMsgId = safeId('msg');
    const langOverride = body.language === 'ta' || body.language === 'hi' || body.language === 'en' ? body.language : 'auto';

    db.prepare(`
      INSERT INTO messages (id, user_id, conversation_id, role, content, language, via_voice, metadata_json, created_at)
      VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?)
    `).run(userMsgId, user.id, convId, prompt, langOverride, body.viaVoice ? 1 : 0, '{}', nowIso);

    const profileRow = db
      .prepare('SELECT name, timezone, work_start, work_end FROM users WHERE id = ?')
      .get(user.id) as { name: string; timezone: string; work_start: string; work_end: string };

    const historyRows = db
      .prepare(`
        SELECT role, content FROM messages
        WHERE user_id = ? AND conversation_id = ? AND id != ?
        ORDER BY created_at DESC LIMIT 12
      `)
      .all(user.id, convId, userMsgId) as Array<{ role: 'user' | 'assistant'; content: string }>;
    const conversationHistory = historyRows.reverse();

    const result = await runMultiAgentOrchestrator({
      db,
      userId: user.id,
      conversationId: convId,
      messageId: assistantMsgId,
      prompt,
      mode,
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
      languageOverride: langOverride,
      conversationHistory,
      userProfile: {
        name: profileRow.name,
        timezone: profileRow.timezone || 'Asia/Kolkata (IST)',
        workStart: profileRow.work_start || '09:00',
        workEnd: profileRow.work_end || '17:30',
      },
      defaultPriority: 'medium',
      defaultCategory: 'General',
    });

    const meta = {
      extractedTaskIds: result.tasks.map((t) => t.id),
      extractedReminderIds: result.reminders.map((r) => r.id),
      extractedPlanId: result.plans[0]?.id,
      draftIds: result.drafts.map((d) => d.id),
      approvalIds: result.approvals.map((a) => a.id),
      agentRunId: result.runId,
      languageLabel: result.languageLabel,
    };

    db.prepare(`
      INSERT INTO messages (id, user_id, conversation_id, role, content, language, via_voice, metadata_json, created_at)
      VALUES (?, ?, ?, 'assistant', ?, ?, 0, ?, ?)
    `).run(assistantMsgId, user.id, convId, result.replyText, result.detectedLanguage, JSON.stringify(meta), new Date().toISOString());

    if (!existingConv && result.suggestedTitle) {
      db.prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
        result.suggestedTitle,
        new Date().toISOString(),
        convId,
        user.id
      );
    } else {
      db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ? AND user_id = ?').run(
        new Date().toISOString(),
        convId,
        user.id
      );
    }

    logAudit({
      userId: user.id,
      eventType: `agent.run.${mode}`,
      actor: 'agent',
      targetType: 'agent_run',
      targetId: result.runId,
      details: { tasks: result.tasks.length, approvals: result.approvals.length, reused: result.reusedIdempotent },
      ip,
    });

    sendJson(res, 200, { conversationId: convId, userMsgId, assistantMsgId, ...result });
    return;
  }

  // ---- Approvals decision ----
  const aprMatch = /^\/api\/approvals\/([^/]+)\/decide$/.exec(pathname);
  if (aprMatch && method === 'POST') {
    const id = aprMatch[1];
    const body = await readJsonBody(req);
    const decision = body.decision === 'approved' ? 'approved' : 'rejected';
    const row = db
      .prepare('SELECT * FROM approvals WHERE id = ? AND user_id = ?')
      .get(id, user.id) as Record<string, unknown> | undefined;
    if (!row) {
      sendJson(res, 404, { error: 'Approval not found.' });
      return;
    }
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE approvals SET status = ?, decision_note = ?, decided_at = ? WHERE id = ? AND user_id = ?').run(
      decision,
      body.note ? String(body.note).slice(0, 300) : null,
      nowIso,
      id,
      user.id
    );

    const payload = JSON.parse(String(row.payload_json || '{}'));
    if (decision === 'approved' && row.action_type === 'save_memory' && payload.content) {
      db.prepare(`
        INSERT INTO memories (id, user_id, category, label, content, consent_given, source, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, 'approved_from_chat', ?, ?)
      `).run(
        String(payload.id || safeId('mem')),
        user.id,
        String(payload.category || 'preferences'),
        String(payload.label || 'Preference'),
        String(payload.content),
        nowIso,
        nowIso
      );
    }
    if (row.action_type === 'send_message' && payload.draftId) {
      db.prepare('UPDATE drafts SET status = ? WHERE id = ? AND user_id = ?').run(
        decision === 'approved' ? 'approved_to_copy' : 'rejected',
        String(payload.draftId),
        user.id
      );
    }

    let googleResult: { summary: string; items: Array<Record<string, string>>; note?: string } | undefined;
    if (
      decision === 'approved' &&
      (row.action_type === 'google_gmail_read' ||
        row.action_type === 'google_calendar_read' ||
        row.action_type === 'google_youtube_read')
    ) {
      const appKey: GoogleAppKey =
        row.action_type === 'google_gmail_read'
          ? 'gmail'
          : row.action_type === 'google_calendar_read'
          ? 'calendar'
          : 'youtube';
      try {
        googleResult = await executeApprovedGoogleRead(db, user.id, appKey);
        logAudit({
          userId: user.id,
          eventType: `google.${appKey}_read`,
          actor: 'agent',
          targetType: 'approval',
          targetId: id,
          details: { count: googleResult.items.length },
          ip,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : `${GOOGLE_APP_LABELS[appKey]} access denied`;
        logAudit({
          userId: user.id,
          eventType: `google.${appKey}_denied`,
          actor: 'agent',
          targetType: 'approval',
          targetId: id,
          details: { error: msg },
          ip,
        });
        const updated = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Record<string, unknown>;
        sendJson(res, 403, { error: msg, approval: deserializeApproval(updated) });
        return;
      }
    }

    if (
      decision === 'approved' &&
      (row.action_type === 'google_gmail_send' ||
        row.action_type === 'google_gmail_draft' ||
        row.action_type === 'google_calendar_create')
    ) {
      try {
        if (row.action_type === 'google_gmail_send') {
          const sent = await executeApprovedGmailSend(db, user.id, {
            to: String(payload.to || ''),
            subject: String(payload.subject || ''),
            body: String(payload.body || ''),
          });
          googleResult = { summary: `Email sent via Gmail (ID: ${sent.messageId}).`, items: [] };
        } else if (row.action_type === 'google_gmail_draft') {
          const draft = await executeApprovedGmailDraft(db, user.id, {
            to: String(payload.to || ''),
            subject: String(payload.subject || ''),
            body: String(payload.body || ''),
          });
          googleResult = { summary: `Saved Gmail draft (ID: ${draft.draftId}).`, items: [] };
        } else {
          const ev = await executeApprovedCalendarCreate(db, user.id, {
            title: String(payload.title || ''),
            startIso: String(payload.startIso || ''),
            endIso: String(payload.endIso || ''),
            description: payload.description ? String(payload.description) : undefined,
          });
          googleResult = { summary: `Created Google Calendar event (ID: ${ev.eventId}).`, items: [] };
        }
        logAudit({ userId: user.id, eventType: `google.${String(row.action_type)}`, actor: 'agent', targetType: 'approval', targetId: id, ip });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google action denied or failed.';
        const updated = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Record<string, unknown>;
        sendJson(res, 403, { error: msg, approval: deserializeApproval(updated) });
        return;
      }
    }

    logAudit({
      userId: user.id,
      eventType: `approval.${decision}`,
      actor: 'user',
      targetType: 'approval',
      targetId: id,
      details: { actionType: row.action_type },
      ip,
    });

    const updated = db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(res, 200, { approval: deserializeApproval(updated), ...(googleResult ? { googleResult } : {}) });
    return;
  }

  // ---- Authenticated Google App Permission Controls ----
  if (pathname === '/api/google/permissions' && method === 'PATCH') {
    const body = await readJsonBody(req);
    const patch: { gmail?: boolean; calendar?: boolean; youtube?: boolean } = {};
    if (typeof body.gmail === 'boolean') patch.gmail = body.gmail;
    if (typeof body.calendar === 'boolean') patch.calendar = body.calendar;
    if (typeof body.youtube === 'boolean') patch.youtube = body.youtube;
    const updatedStatus = updateGoogleEnabledApps(db, user.id, patch);
    logAudit({
      userId: user.id,
      eventType: 'google.permissions_updated',
      actor: 'user',
      details: { patch, effectivePermissions: updatedStatus.effectivePermissions },
      ip,
    });
    sendJson(res, 200, updatedStatus);
    return;
  }

  if (pathname === '/api/google/disconnect' && method === 'POST') {
    await disconnectGoogleAccount(db, user.id);
    logAudit({ userId: user.id, eventType: 'google.disconnected', actor: 'user', ip });
    sendJson(res, 200, getGoogleStatus(db, user.id));
    return;
  }

  if (pathname === '/api/google/read' && method === 'POST') {
    const body = await readJsonBody(req);
    const app = String(body.app ?? '') as GoogleAppKey;
    if (!['gmail', 'calendar', 'youtube'].includes(app)) {
      sendJson(res, 400, { error: 'Invalid Google app.' });
      return;
    }
    try {
      const result = await executeApprovedGoogleRead(db, user.id, app);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 403, { error: err instanceof Error ? err.message : 'Permission denied.' });
    }
    return;
  }

  // ---- Tasks CRUD (SQLite user-isolated) ----
  if (pathname === '/api/tasks' && method === 'POST') {
    const body = await readJsonBody(req);
    const title = String(body.title ?? '').trim();
    if (!title) {
      sendJson(res, 400, { error: 'Task title is required.' });
      return;
    }
    const id = body.id ? String(body.id) : safeId('task');
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO tasks (
        id, user_id, title, notes, due_date, due_time, duration_minutes, priority, category,
        completed, completed_at, review_status, conversation_id, message_id, source_label, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      title.slice(0, 160),
      body.notes ? String(body.notes).slice(0, 1000) : null,
      body.dueDate ? String(body.dueDate) : null,
      body.dueTime ? String(body.dueTime) : null,
      typeof body.durationMinutes === 'number' ? body.durationMinutes : null,
      ['low', 'medium', 'high'].includes(String(body.priority)) ? String(body.priority) : 'medium',
      String(body.category || 'General').slice(0, 48),
      body.completed ? 1 : 0,
      body.completed ? nowIso : null,
      ['pending', 'confirmed', 'rejected'].includes(String(body.reviewStatus)) ? String(body.reviewStatus) : 'confirmed',
      body.conversationId ? String(body.conversationId) : null,
      body.messageId ? String(body.messageId) : null,
      body.sourceLabel ? String(body.sourceLabel) : 'Manual entry',
      nowIso,
      nowIso
    );
    logAudit({ userId: user.id, eventType: 'task.create', targetType: 'task', targetId: id, ip });
    const row = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown>;
    sendJson(res, 201, { task: deserializeTask(row) });
    return;
  }

  const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
  if (taskMatch && method === 'PATCH') {
    const id = taskMatch[1];
    const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown> | undefined;
    if (!existing) {
      sendJson(res, 404, { error: 'Task not found.' });
      return;
    }
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    const nextCompleted = typeof body.completed === 'boolean' ? (body.completed ? 1 : 0) : Number(existing.completed);
    const nextCompletedAt =
      nextCompleted === 1
        ? (existing.completed_at ? String(existing.completed_at) : nowIso)
        : null;

    db.prepare(`
      UPDATE tasks SET
        title = ?, notes = ?, due_date = ?, due_time = ?, duration_minutes = ?,
        priority = ?, category = ?, completed = ?, completed_at = ?, review_status = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      body.title !== undefined ? String(body.title).trim().slice(0, 160) : String(existing.title),
      body.notes !== undefined ? (body.notes ? String(body.notes).slice(0, 1000) : null) : existing.notes,
      body.dueDate !== undefined ? (body.dueDate ? String(body.dueDate) : null) : existing.due_date,
      body.dueTime !== undefined ? (body.dueTime ? String(body.dueTime) : null) : existing.due_time,
      body.durationMinutes !== undefined
        ? (typeof body.durationMinutes === 'number' ? body.durationMinutes : null)
        : existing.duration_minutes,
      body.priority !== undefined && ['low', 'medium', 'high'].includes(String(body.priority))
        ? String(body.priority)
        : String(existing.priority),
      body.category !== undefined ? String(body.category || 'General').slice(0, 48) : String(existing.category),
      nextCompleted,
      nextCompletedAt,
      body.reviewStatus !== undefined && ['pending', 'confirmed', 'rejected'].includes(String(body.reviewStatus))
        ? String(body.reviewStatus)
        : String(existing.review_status),
      nowIso,
      id,
      user.id
    );
    logAudit({ userId: user.id, eventType: 'task.update', targetType: 'task', targetId: id, ip });
    const row = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown>;
    sendJson(res, 200, { task: deserializeTask(row) });
    return;
  }

  if (taskMatch && method === 'DELETE') {
    const id = taskMatch[1];
    db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(id, user.id);
    logAudit({ userId: user.id, eventType: 'task.delete', targetType: 'task', targetId: id, ip });
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Plans CRUD (SQLite user-isolated) ----
  if (pathname === '/api/plans' && method === 'POST') {
    const body = await readJsonBody(req);
    const id = body.id ? String(body.id) : safeId('plan');
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO plans (id, user_id, title, summary, scope, date_label, blocks_json, review_status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      String(body.title || 'Plan').slice(0, 120),
      String(body.summary || '').slice(0, 600),
      ['daily', 'weekly', 'project'].includes(String(body.scope)) ? String(body.scope) : 'daily',
      String(body.dateLabel || 'Upcoming').slice(0, 60),
      JSON.stringify(Array.isArray(body.blocks) ? body.blocks : []),
      ['pending', 'confirmed', 'rejected'].includes(String(body.reviewStatus)) ? String(body.reviewStatus) : 'confirmed',
      nowIso,
      nowIso
    );
    const row = db.prepare('SELECT * FROM plans WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown>;
    sendJson(res, 201, { plan: deserializePlan(row) });
    return;
  }

  const planMatch = /^\/api\/plans\/([^/]+)$/.exec(pathname);
  if (planMatch && method === 'PATCH') {
    const id = planMatch[1];
    const existing = db.prepare('SELECT * FROM plans WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown> | undefined;
    if (!existing) {
      sendJson(res, 404, { error: 'Plan not found.' });
      return;
    }
    const body = await readJsonBody(req);
    const nowIso = new Date().toISOString();
    db.prepare(`
      UPDATE plans SET title = ?, summary = ?, blocks_json = ?, review_status = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(
      body.title !== undefined ? String(body.title).slice(0, 120) : String(existing.title),
      body.summary !== undefined ? String(body.summary).slice(0, 600) : String(existing.summary),
      body.blocks !== undefined ? JSON.stringify(body.blocks) : String(existing.blocks_json),
      body.reviewStatus !== undefined && ['pending', 'confirmed', 'rejected'].includes(String(body.reviewStatus))
        ? String(body.reviewStatus)
        : String(existing.review_status),
      nowIso,
      id,
      user.id
    );
    const row = db.prepare('SELECT * FROM plans WHERE id = ? AND user_id = ?').get(id, user.id) as Record<string, unknown>;
    sendJson(res, 200, { plan: deserializePlan(row) });
    return;
  }

  if (planMatch && method === 'DELETE') {
    db.prepare('DELETE FROM plans WHERE id = ? AND user_id = ?').run(planMatch[1], user.id);
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Dependencies CRUD + Analysis ----
  if (pathname === '/api/dependencies/analyze' && method === 'GET') {
    const tRows = db.prepare('SELECT * FROM tasks WHERE user_id = ?').all(user.id) as Array<Record<string, unknown>>;
    const dRows = db.prepare('SELECT * FROM task_dependencies WHERE user_id = ?').all(user.id) as Array<Record<string, unknown>>;
    const nodes: GraphTaskNode[] = tRows.map((t) => ({
      id: String(t.id),
      title: String(t.title),
      dueDate: t.due_date ? String(t.due_date) : undefined,
      dueTime: t.due_time ? String(t.due_time) : undefined,
      durationMinutes: typeof t.duration_minutes === 'number' ? t.duration_minutes : undefined,
      priority: String(t.priority) as 'low' | 'medium' | 'high',
      completed: Number(t.completed) === 1,
      reviewStatus: String(t.review_status) as 'pending' | 'confirmed' | 'rejected',
    }));
    const edges: DependencyEdge[] = dRows.map((e) => ({
      id: String(e.id),
      taskId: String(e.task_id),
      dependsOnTaskId: String(e.depends_on_task_id),
      kind: String(e.kind) as 'explicit' | 'user_confirmed' | 'verified_rule',
      sourceUrl: e.source_url ? String(e.source_url) : undefined,
      verifiedAt: e.verified_at ? String(e.verified_at) : undefined,
      jurisdiction: e.jurisdiction ? String(e.jurisdiction) : undefined,
    }));
    sendJson(res, 200, analyzeDependencyGraph(nodes, edges));
    return;
  }

  if (pathname === '/api/dependencies' && method === 'POST') {
    const body = await readJsonBody(req);
    const taskId = String(body.taskId ?? '');
    const dependsOnTaskId = String(body.dependsOnTaskId ?? '');
    if (!taskId || !dependsOnTaskId || taskId === dependsOnTaskId) {
      sendJson(res, 400, { error: 'Valid distinct taskId and dependsOnTaskId are required.' });
      return;
    }
    const id = safeId('dep');
    db.prepare(`
      INSERT OR IGNORE INTO task_dependencies (id, user_id, task_id, depends_on_task_id, kind, source_url, verified_at, jurisdiction, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      taskId,
      dependsOnTaskId,
      body.sourceUrl ? 'verified_rule' : 'user_confirmed',
      body.sourceUrl ? String(body.sourceUrl) : null,
      body.verifiedAt ? String(body.verifiedAt) : null,
      body.jurisdiction ? String(body.jurisdiction) : null,
      new Date().toISOString()
    );
    logAudit({ userId: user.id, eventType: 'dependency.create', targetType: 'dependency', targetId: id, ip });
    const row = db.prepare('SELECT * FROM task_dependencies WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(res, 201, { dependency: row ? deserializeDep(row) : null });
    return;
  }

  const depDel = /^\/api\/dependencies\/([^/]+)$/.exec(pathname);
  if (depDel && method === 'DELETE') {
    db.prepare('DELETE FROM task_dependencies WHERE id = ? AND user_id = ?').run(depDel[1], user.id);
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Memories CRUD ----
  if (pathname === '/api/memories' && method === 'POST') {
    const body = await readJsonBody(req);
    const id = safeId('mem');
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO memories (id, user_id, category, label, content, consent_given, source, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'user', ?, ?)
    `).run(
      id,
      user.id,
      String(body.category || 'preferences'),
      String(body.label || 'Note').slice(0, 80),
      String(body.content || '').slice(0, 500),
      body.consentGiven === false ? 0 : 1,
      nowIso,
      nowIso
    );
    logAudit({ userId: user.id, eventType: 'memory.create', targetType: 'memory', targetId: id, ip });
    sendJson(res, 201, { id });
    return;
  }

  const memMatch = /^\/api\/memories\/([^/]+)$/.exec(pathname);
  if (memMatch && method === 'DELETE') {
    db.prepare('DELETE FROM memories WHERE id = ? AND user_id = ?').run(memMatch[1], user.id);
    logAudit({ userId: user.id, eventType: 'memory.delete', targetType: 'memory', targetId: memMatch[1], ip });
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Documents Upload & Confirm ----
  if (pathname === '/api/documents' && method === 'POST') {
    const body = await readJsonBody(req);
    const filename = String(body.filename ?? 'upload.txt');
    const mimeType = String(body.mimeType ?? 'text/plain');
    const size = Number(body.size ?? 0);
    const check = validateUploadMeta(filename, size);
    if (!check.ok) {
      sendJson(res, 400, { error: check.error });
      return;
    }
    const retainContent = body.retainContent === true;
    const analysis = analyzeDocumentPayload({
      filename: check.safeName,
      mimeType,
      base64Data: body.base64Data ? String(body.base64Data) : undefined,
      plainText: body.plainText ? String(body.plainText) : undefined,
      retainContent,
      ocrProviderConfigured: false,
    });
    const id = safeId('doc');
    db.prepare(`
      INSERT INTO documents (
        id, user_id, filename, mime_type, size, doc_type, ocr_status, ocr_note,
        extracted_dates_json, expiry_date, action_items_json, missing_checklist_json,
        linked_task_id, content_retained, text_snippet, summary, verified, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      user.id,
      check.safeName,
      mimeType,
      size,
      analysis.docType,
      analysis.ocrStatus,
      analysis.ocrNote,
      JSON.stringify(analysis.extractedDates),
      analysis.expiryDate ?? null,
      JSON.stringify(analysis.actionItems),
      JSON.stringify(analysis.missingChecklist),
      body.linkedTaskId ? String(body.linkedTaskId) : null,
      retainContent ? 1 : 0,
      analysis.textSnippet ?? null,
      analysis.summary,
      new Date().toISOString()
    );
    logAudit({ userId: user.id, eventType: 'document.upload', targetType: 'document', targetId: id, details: { filename: check.safeName, retainContent }, ip });
    sendJson(res, 201, { id, ...analysis });
    return;
  }

  const docMatch = /^\/api\/documents\/([^/]+)$/.exec(pathname);
  if (docMatch && method === 'DELETE') {
    db.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').run(docMatch[1], user.id);
    logAudit({ userId: user.id, eventType: 'document.delete', targetType: 'document', targetId: docMatch[1], ip });
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Drafts ----
  if (pathname === '/api/drafts' && method === 'POST') {
    const body = await readJsonBody(req);
    const channel = (body.channel as 'email' | 'whatsapp' | 'followup' | 'appointment') || 'email';
    const language = (body.language as LanguageCode) || 'en';
    const tone = (body.tone as 'professional' | 'friendly' | 'concise' | 'formal') || 'professional';
    const lengthMode = (body.lengthMode as 'short' | 'detailed') || 'short';
    const built = buildDraftMessage({
      channel,
      language,
      tone,
      lengthMode,
      recipient: String(body.recipient ?? ''),
      topic: String(body.topic ?? ''),
      dateHint: body.dateHint ? String(body.dateHint) : undefined,
      senderName: user.name,
    });
    const id = safeId('drf');
    const nowIso = new Date().toISOString();
    db.prepare(`
      INSERT INTO drafts (id, user_id, channel, language, tone, length_mode, recipient, subject, body, status, source_task_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
    `).run(id, user.id, channel, language, tone, lengthMode, String(body.recipient ?? ''), built.subject ?? null, built.body, body.sourceTaskId ? String(body.sourceTaskId) : null, nowIso);
    const row = db.prepare('SELECT * FROM drafts WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(res, 201, { draft: deserializeDraft(row) });
    return;
  }

  // ---- Proactive Notifications Check ----
  if (pathname === '/api/notifications/run-check' && method === 'POST') {
    const result = runProactiveChecksForUser(db, user.id, true);
    logAudit({ userId: user.id, eventType: 'proactive.check', actor: 'scheduler', details: result, ip });
    sendJson(res, 200, result);
    return;
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(user.id);
    sendJson(res, 200, { ok: true });
    return;
  }

  // ---- Calendar + ICS export ----
  if (pathname === '/api/calendar/export.ics' && method === 'GET') {
    const events = db
      .prepare('SELECT * FROM calendar_events WHERE user_id = ? ORDER BY start_iso ASC')
      .all(user.id) as Array<Record<string, unknown>>;
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SHIELD//Smart Human Intelligence & Execution Layer//EN',
      ...events.flatMap((e) => [
        'BEGIN:VEVENT',
        `UID:${e.id}@shield.local`,
        `DTSTART:${formatIcsDate(String(e.start_iso))}`,
        `DTEND:${formatIcsDate(String(e.end_iso))}`,
        `SUMMARY:${String(e.title).replace(/[\r\n]/g, ' ')}`,
        'END:VEVENT',
      ]),
      'END:VCALENDAR',
    ];
    res.writeHead(
      200,
      applySecurityHeaders({
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'attachment; filename="shield-schedule.ics"',
      })
    );
    res.end(lines.join('\r\n'));
    return;
  }

  // ---- Encrypted API Key Vault (NEVER returns plaintext!) ----
  if (pathname === '/api/secrets' && method === 'POST') {
    const body = await readJsonBody(req);
    const provider = String(body.provider ?? '');
    const apiKey = String(body.apiKey ?? '').trim();
    if (!['openai', 'gemini', 'google_calendar'].includes(provider)) {
      sendJson(res, 400, { error: 'Unsupported provider.' });
      return;
    }
    if (!apiKey) {
      db.prepare('DELETE FROM api_secrets WHERE user_id = ? AND provider = ?').run(user.id, provider);
      logAudit({ userId: user.id, eventType: 'secret.delete', targetType: 'provider', targetId: provider, ip });
      sendJson(res, 200, { ok: true, configured: false });
      return;
    }
    const enc = encryptSecret(apiKey);
    db.prepare(`
      INSERT INTO api_secrets (user_id, provider, encrypted_value, iv, auth_tag, last_four, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, provider) DO UPDATE SET
        encrypted_value = excluded.encrypted_value,
        iv = excluded.iv,
        auth_tag = excluded.auth_tag,
        last_four = excluded.last_four,
        updated_at = excluded.updated_at
    `).run(user.id, provider, enc.encryptedValue, enc.iv, enc.authTag, enc.lastFour, new Date().toISOString());
    logAudit({ userId: user.id, eventType: 'secret.update', targetType: 'provider', targetId: provider, details: { lastFour: enc.lastFour }, ip });
    sendJson(res, 200, { ok: true, configured: true, lastFour: enc.lastFour });
    return;
  }

  // ---- Full JSON Export & Account Deletion ----
  if (pathname === '/api/export' && method === 'GET') {
    logAudit({ userId: user.id, eventType: 'account.export', ip });
    sendJson(res, 200, buildWorkspacePayload(user.id));
    return;
  }

  if (pathname === '/api/account' && method === 'DELETE') {
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    logAudit({ eventType: 'account.deleted', actor: 'user', targetType: 'user', targetId: user.id, ip });
    sendJson(res, 200, { ok: true }, { 'Set-Cookie': buildSessionCookie(req, '', 0) });
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}

export function startServer(): http.Server {
  const db = getDb();
  const schedulerTimer = startProactiveScheduler(db);

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Internal error';
      if (msg === 'INVALID_JSON') return sendJson(res, 400, { error: 'Invalid JSON body.' });
      if (msg === 'PAYLOAD_TOO_LARGE') return sendJson(res, 413, { error: 'Payload exceeds 12 MB limit.' });
      sendJson(res, 500, { error: 'Internal server error.' });
    });
  });

  server.on('close', () => clearInterval(schedulerTimer));

  const host = process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
  server.listen(PORT, host, () => {
    console.log(`SHIELD API server listening on http://${host}:${PORT} (SQLite: ${DB_PATH})`);
  });

  return server;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('server\\index.ts') || process.argv[1]?.endsWith('server/index.ts')) {
  startServer();
}

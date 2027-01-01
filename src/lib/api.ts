import type { GoogleAppPermissions, GoogleConnectionStatus, ServerInfo } from '../types/wakeel';

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  retryable?: boolean;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function apiFetch<T>(
  path: string,
  init?: ApiFetchOptions
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const { timeoutMs = 10_000, retryable, ...rest } = init ?? {};
  const method = (rest.method ?? 'GET').toUpperCase();
  const canRetry = retryable ?? (method === 'GET' || method === 'HEAD');
  const maxAttempts = canRetry ? 2 : 1;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, status: 0, error: 'You appear to be offline.' };
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (rest.signal) {
      if (rest.signal.aborted) {
        clearTimeout(timer);
        return { ok: false, status: 0, error: 'Request cancelled.' };
      }
      rest.signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    try {
      const res = await fetch(path, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...(rest.headers ?? {}) },
        ...rest,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
      if (!res.ok) {
        if (canRetry && attempt < maxAttempts && TRANSIENT_STATUSES.has(res.status)) {
          await sleep(350);
          continue;
        }
        if (res.status === 401) {
          return { ok: false, status: 401, error: json.error || 'Session expired — please sign in again.' };
        }
        return { ok: false, status: res.status, error: json.error || `Request failed (${res.status})` };
      }
      return { ok: true, data: json };
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err instanceof DOMException && err.name === 'AbortError';
      if (canRetry && attempt < maxAttempts && !isTimeout) {
        await sleep(350);
        continue;
      }
      return {
        ok: false,
        status: isTimeout ? 408 : 0,
        error: isTimeout ? 'Request timed out. Please retry.' : 'Backend server unreachable.',
      };
    }
  }

  return { ok: false, status: 0, error: 'Backend server unreachable.' };
}

export async function probeServer(): Promise<ServerInfo> {
  const health = await apiFetch<{
    ok: boolean;
    googleCalendarOAuthConfigured: boolean;
    envLlmConfigured: boolean;
  }>('/api/health');

  if (!health.ok) {
    return {
      reachable: false,
      authenticated: false,
      user: null,
      googleCalendarOAuthConfigured: false,
      envLlmConfigured: false,
      configuredProviders: [],
    };
  }

  const me = await apiFetch<{ user: { id: string; email: string; name: string } | null }>('/api/auth/me');
  return {
    reachable: true,
    authenticated: Boolean(me.ok && me.data.user),
    user: me.ok ? me.data.user : null,
    googleCalendarOAuthConfigured: health.data.googleCalendarOAuthConfigured,
    envLlmConfigured: health.data.envLlmConfigured,
    configuredProviders: [],
  };
}

export const wakeelApi = {
  register: (payload: { name: string; email?: string; password: string }) =>
    apiFetch<{ user: { id: string; email: string; name: string } }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email?: string; name?: string; password: string }) =>
    apiFetch<{ user: { id: string; email: string; name: string } }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  workspace: () => apiFetch<Record<string, unknown>>('/api/workspace'),
  saveSecret: (provider: 'openai' | 'gemini' | 'google_calendar', apiKey: string) =>
    apiFetch<{ ok: boolean; configured: boolean; lastFour?: string }>('/api/secrets', {
      method: 'POST',
      body: JSON.stringify({ provider, apiKey }),
    }),
  decideApproval: (id: string, decision: 'approved' | 'rejected', note?: string) =>
    apiFetch<{ approval: Record<string, unknown> }>(`/api/approvals/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),
  runProactiveCheck: () =>
    apiFetch<{ createdCount: number; skippedReason?: string }>('/api/notifications/run-check', {
      method: 'POST',
    }),
  runAgent: (payload: {
    prompt: string;
    conversationId?: string;
    mode: 'normal' | 'agent';
    language?: 'auto' | 'en' | 'ta' | 'hi';
    viaVoice?: boolean;
    idempotencyKey?: string;
  }) =>
    apiFetch<{
      conversationId: string;
      userMsgId: string;
      assistantMsgId: string;
      runId: string;
      reusedIdempotent: boolean;
      replyText: string;
      suggestedTitle: string;
      detectedLanguage: 'en' | 'ta' | 'hi';
      languageLabel: string;
      tasks: Array<Record<string, unknown>>;
      dependencies: Array<Record<string, unknown>>;
      reminders: Array<Record<string, unknown>>;
      plans: Array<Record<string, unknown>>;
      drafts: Array<Record<string, unknown>>;
      approvals: Array<Record<string, unknown>>;
      agentRun: Record<string, unknown>;
    }>('/api/agent/run', {
      method: 'POST',
      timeoutMs: 15_000,
      retryable: Boolean(payload.idempotencyKey),
      body: JSON.stringify(payload),
    }),
  parseVoice: (payload: {
    transcript: string;
    stage: string;
    draft?: { title?: string; date?: string; time?: string; durationMinutes?: number };
  }) =>
    apiFetch<{
      action: 'confirm' | 'cancel' | 'update' | 'parsed';
      engine: string;
      title?: string;
      dueDate?: string;
      dueTime?: string;
      durationMinutes?: number;
      nextStage?: 'asking_task' | 'asking_duration' | 'confirming';
      promptMessage?: string;
      missingFields?: string[];
      injectionFlagged?: boolean;
    }>('/api/voice/parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createTask: (payload: Record<string, unknown>) =>
    apiFetch<{ task: Record<string, unknown> }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTask: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ task: Record<string, unknown> }>(`/api/tasks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteTask: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  addDependency: (taskId: string, dependsOnTaskId: string) =>
    apiFetch<{ dependency: Record<string, unknown> }>('/api/dependencies', {
      method: 'POST',
      body: JSON.stringify({ taskId, dependsOnTaskId }),
    }),
  removeDependency: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/dependencies/${id}`, { method: 'DELETE' }),
  analyzeDependencies: () =>
    apiFetch<Record<string, unknown>>('/api/dependencies/analyze'),
  createPlan: (payload: Record<string, unknown>) =>
    apiFetch<{ plan: Record<string, unknown> }>('/api/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlan: (id: string, patch: Record<string, unknown>) =>
    apiFetch<{ plan: Record<string, unknown> }>(`/api/plans/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deletePlan: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/plans/${id}`, { method: 'DELETE' }),
  deleteAccount: () => apiFetch<{ ok: boolean }>('/api/account', { method: 'DELETE' }),
  googleStatus: () => apiFetch<GoogleConnectionStatus>('/api/google/status'),
  googleSaveConfig: (payload: { clientId: string; clientSecret: string; redirectUri?: string }) =>
    apiFetch<{ ok: boolean; oauthConfigured: boolean; redirectUri: string; clientIdTail: string }>('/api/google/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  googleAuthUrl: (apps: GoogleAppPermissions, returnTo?: string) => {
    const q = new URLSearchParams({
      gmail: apps.gmail ? '1' : '0',
      calendar: apps.calendar ? '1' : '0',
      youtube: apps.youtube ? '1' : '0',
      ...(returnTo ? { returnTo } : {}),
    });
    return apiFetch<{ authUrl: string; scopes: string[]; state: string }>(`/api/google/auth-url?${q.toString()}`);
  },
  googleUpdatePermissions: (patch: Partial<GoogleAppPermissions>) =>
    apiFetch<GoogleConnectionStatus>('/api/google/permissions', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  googleDisconnect: () => apiFetch<GoogleConnectionStatus>('/api/google/disconnect', { method: 'POST' }),
  googleRead: (app: 'gmail' | 'calendar' | 'youtube') =>
    apiFetch<{ summary: string; items: Array<Record<string, string>> }>('/api/google/read', {
      method: 'POST',
      body: JSON.stringify({ app }),
    }),
};

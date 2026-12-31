import type { AppState } from '../types/wakeel';
import { createSeedState } from './seed';

const STORAGE_KEY_SHIELD = 'shield_state_v1';
const STORAGE_KEY_LEGACY_V2 = 'wakeel_state_v2';
const STORAGE_KEY_LEGACY_V1 = 'wakeel_state_v1';

const STALE_LANG_PREFIX = /^(?:தமிழ் உள்ளீடு கண்டறியப்பட்டது|தமிழ்|हिन्दी इनपुट पहचाना गया|हिन्दी)\s*·\s*/;

export function loadState(): AppState {
  const seed = createSeedState();
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY_SHIELD) ??
      window.localStorage.getItem(STORAGE_KEY_LEGACY_V2) ??
      window.localStorage.getItem(STORAGE_KEY_LEGACY_V1);
    if (!raw) return seed;

    const parsed = JSON.parse(raw) as Partial<AppState> & { version?: number };
    if (!parsed || !Array.isArray(parsed.conversations)) return seed;

    const cleanedConversations = parsed.conversations.map((conv) => ({
      ...conv,
      messages: Array.isArray(conv.messages)
        ? conv.messages.map((msg) => ({
            ...msg,
            content:
              typeof msg.content === 'string'
                ? msg.content.replace(STALE_LANG_PREFIX, '')
                : msg.content,
            language: 'en' as const,
            languageLabel: msg.languageLabel ? 'English' : undefined,
          }))
        : [],
    }));

    return {
      version: 2,
      conversations: cleanedConversations,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : seed.tasks,
      dependencies: Array.isArray(parsed.dependencies) ? parsed.dependencies : seed.dependencies,
      plans: Array.isArray(parsed.plans) ? parsed.plans : seed.plans,
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : seed.reminders,
      memories: Array.isArray(parsed.memories) ? parsed.memories : seed.memories,
      documents: Array.isArray(parsed.documents) ? parsed.documents : seed.documents,
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : seed.drafts,
      agentRuns: Array.isArray(parsed.agentRuns) ? parsed.agentRuns : seed.agentRuns,
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : seed.approvals,
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : seed.notifications,
      notificationPrefs: { ...seed.notificationPrefs, ...(parsed.notificationPrefs ?? {}) },
      calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : seed.calendarEvents,
      verifiedRules:
        Array.isArray(parsed.verifiedRules) && parsed.verifiedRules.length > 0
          ? parsed.verifiedRules
          : seed.verifiedRules,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : seed.auditLogs,
      profile: { ...seed.profile, ...(parsed.profile ?? {}) },
      settings: {
        ...seed.settings,
        ...(parsed.settings ?? {}),
        operatingMode: 'agent',
        preferredLanguage: 'en',
        voiceLanguage: 'en-US',
        googlePermissions: {
          ...seed.settings.googlePermissions,
          ...(parsed.settings?.googlePermissions ?? {}),
        },
      },
    };
  } catch {
    return seed;
  }
}

export function saveState(state: AppState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_SHIELD, JSON.stringify(state));
  } catch {
    // Gracefully handle quota or private browsing limitations.
  }
}

export function exportStateAsJson(state: AppState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shield-export-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportCalendarIcs(
  events: AppState['calendarEvents']
): void {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.replace(/[-:]/g, '');
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  };
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SHIELD//Smart Human Intelligence & Execution Layer//EN',
    ...events.flatMap((e) => [
      'BEGIN:VEVENT',
      `UID:${e.id}@shield.local`,
      `DTSTART:${fmt(e.startIso)}`,
      `DTEND:${fmt(e.endIso)}`,
      `SUMMARY:${e.title.replace(/[\r\n]/g, ' ')}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `shield-calendar-${new Date().toISOString().slice(0, 10)}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

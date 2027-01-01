import type { AppState } from '../types/wakeel';
import { createSeedState } from './seed';

const STORAGE_KEY_SHIELD = 'shield_state_v1';
const STORAGE_KEY_LEGACY_V2 = 'wakeel_state_v2';
const STORAGE_KEY_LEGACY_V1 = 'wakeel_state_v1';

const STALE_LANG_PREFIX = /^(?:தமிழ் உள்ளீடு கண்டறியப்பட்டது|தமிழ்|हिन्दी इनपुट पहचाना गया|हिन्दी)\s*·\s*/;

const DEFAULT_SEED_IDS = new Set([
  'conv_q4_followup',
  'conv_tomorrow_plan',
  'conv_quarterly_prep',
  'task_onboarding_copy',
  'task_pricing_pdf',
  'task_mobile_qa',
  'task_prepare_standup',
  'task_exec_summary',
  'task_timeline_eng',
  'task_archive_slides',
  'task_renew_domain',
  'dep_proposal_seq',
  'plan_tomorrow_focus',
  'rem_nadia_checkin',
  'rem_standup',
  'rem_backup_notes',
  'mem_work_routine',
  'mem_languages',
  'ntf_welcome',
  'cal_sync_1',
  'cal_review_2',
]);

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

    const cleanedConversations = parsed.conversations
      .filter((conv) => !DEFAULT_SEED_IDS.has(conv.id))
      .map((conv) => ({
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

    const mergedProfile = { ...seed.profile, ...(parsed.profile ?? {}) };
    if (
      mergedProfile.name.trim().toLowerCase() === 'tharun balaji' ||
      mergedProfile.email.trim().toLowerCase() === 'tharun@workspace.local'
    ) {
      mergedProfile.name = '';
      mergedProfile.email = '';
      mergedProfile.role = '';
    }

    const cleanedTasks = Array.isArray(parsed.tasks)
      ? parsed.tasks.filter((t) => !DEFAULT_SEED_IDS.has(t.id))
      : [];
    const taskTitleSet = new Set(
      cleanedTasks.map((t) => t.title.trim().toLowerCase())
    );
    const cleanedReminders = Array.isArray(parsed.reminders)
      ? parsed.reminders.filter((r) => {
          if (DEFAULT_SEED_IDS.has(r.id)) return false;
          const isOrphanedTaskAlert =
            (r.notes === 'Time limit alert from voice task.' ||
              Boolean(r.notes?.startsWith('Early warning ('))) &&
            !taskTitleSet.has(r.title.trim().toLowerCase());
          return !isOrphanedTaskAlert;
        })
      : [];

    return {
      version: 2,
      conversations: cleanedConversations,
      tasks: cleanedTasks,
      dependencies: Array.isArray(parsed.dependencies) ? parsed.dependencies.filter((d) => !DEFAULT_SEED_IDS.has(d.id)) : [],
      plans: Array.isArray(parsed.plans) ? parsed.plans.filter((p) => !DEFAULT_SEED_IDS.has(p.id)) : [],
      reminders: cleanedReminders,
      memories: Array.isArray(parsed.memories) ? parsed.memories.filter((m) => !DEFAULT_SEED_IDS.has(m.id)) : [],
      documents: Array.isArray(parsed.documents) ? parsed.documents : [],
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts : [],
      agentRuns: Array.isArray(parsed.agentRuns) ? parsed.agentRuns : [],
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications.filter((n) => !DEFAULT_SEED_IDS.has(n.id)) : [],
      notificationPrefs: { ...seed.notificationPrefs, ...(parsed.notificationPrefs ?? {}) },
      calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents.filter((e) => !DEFAULT_SEED_IDS.has(e.id)) : [],
      verifiedRules:
        Array.isArray(parsed.verifiedRules) && parsed.verifiedRules.length > 0
          ? parsed.verifiedRules
          : seed.verifiedRules,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      profile: mergedProfile,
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

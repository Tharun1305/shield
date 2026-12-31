import type {
  AppSettings,
  Attachment,
  Plan,
  PlanBlock,
  Priority,
  Reminder,
  TaskItem,
  UserProfile,
} from '../types/wakeel';
import {
  createId,
  formatShortDate,
  nextWeekdayISO,
  offsetDateISO,
  todayISO,
} from './date';

export interface AssistantGenerationResult {
  replyText: string;
  suggestedTitle?: string;
  tasks: TaskItem[];
  reminders: Reminder[];
  plan?: Plan;
}

const WEEKDAY_MAP: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const ACTION_VERBS =
  /\b(need to|have to|should|must|todo|to-do|action item|follow up|call|email|send|review|prepare|finish|complete|submit|draft|schedule|book|buy|update|fix|check|organize|share|write|finalize|create|plan|verify|confirm|ship|clean|archive|meet|reply|pay|renew)\b/i;

function detectDate(text: string): string | undefined {
  const lower = text.toLowerCase();
  if (/\btoday\b|\btonight\b|\beod\b|\bend of day\b/.test(lower)) return todayISO();
  if (/\btomorrow\b|\btmrw\b/.test(lower)) return offsetDateISO(1);
  if (/\bnext week\b/.test(lower)) return offsetDateISO(7);
  const inDays = /\bin\s+(\d+)\s+days?\b/.exec(lower);
  if (inDays) return offsetDateISO(Math.min(90, Number(inDays[1])));
  for (const [name, dayNum] of Object.entries(WEEKDAY_MAP)) {
    const regex = new RegExp(`\\b(?:on |by |next )?${name}\\b`, 'i');
    if (regex.test(lower)) return nextWeekdayISO(dayNum);
  }
  return undefined;
}

function detectTime(text: string): string | undefined {
  const lower = text.toLowerCase();
  const explicit = /\b(?:at|by)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(lower);
  if (explicit) {
    let hour = Number(explicit[1]);
    const min = explicit[2] ?? '00';
    const meridiem = explicit[3]?.toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (!meridiem && hour >= 1 && hour <= 7) hour += 12;
    if (hour >= 0 && hour <= 23) {
      return `${String(hour).padStart(2, '0')}:${min}`;
    }
  }
  if (/\bmorning\b/.test(lower)) return '09:30';
  if (/\bafternoon\b/.test(lower)) return '14:00';
  if (/\bevening\b/.test(lower)) return '18:00';
  if (/\beod\b|\bend of day\b/.test(lower)) return '17:00';
  if (/\bnoon\b/.test(lower)) return '12:00';
  return undefined;
}

function detectPriority(text: string, fallback: Priority): Priority {
  const lower = text.toLowerCase();
  if (/\b(urgent|asap|high priority|critical|important|p1|must do)\b/.test(lower)) {
    return 'high';
  }
  if (/\b(low priority|whenever|later|optional|nice to have|p3)\b/.test(lower)) {
    return 'low';
  }
  if (/\b(medium priority|p2)\b/.test(lower)) {
    return 'medium';
  }
  return fallback;
}

function detectCategory(text: string, fallback: string): string {
  const lower = text.toLowerCase();
  if (/\b(client|customer|proposal|invoice|contract|pricing|sales)\b/.test(lower)) {
    return 'Client';
  }
  if (/\b(design|figma|layout|ui|ux|qa|review|wireframe)\b/.test(lower)) {
    return 'Design';
  }
  if (/\b(code|bug|fix|deploy|api|release|engineering|build|ship)\b/.test(lower)) {
    return 'Product';
  }
  if (/\b(meeting|sync|call|standup|check[- ]?in|email|reply|team)\b/.test(lower)) {
    return 'Operations';
  }
  if (/\b(buy|groceries|gym|doctor|dentist|home|flight|personal|bill|rent|pay)\b/.test(lower)) {
    return 'Personal';
  }
  return fallback;
}

function stripPreamble(raw: string): string {
  return raw
    .trim()
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^(?:from|notes? from|summary from|after|re|regarding)\s+[^:\n]{2,45}:\s*/i, '')
    .replace(/^(also\s+|and\s+|then\s+|please\s+)/i, '')
    .replace(/^(i\s+need\s+to|i\s+have\s+to|i\s+should|we\s+need\s+to|need\s+to|todo:?|action\s+item:?)\s+/i, '')
    .replace(/^(don'?t\s+forget\s+to|remind\s+me\s+to|ping\s+me\s+to)\s+/i, '')
    .trim();
}

function cleanTaskTitle(raw: string): string {
  let cleaned = stripPreamble(raw)
    .replace(/\((?:high|medium|low)\s+priority\)/gi, '')
    .replace(/\s*\b(urgent|asap|high priority|low priority|medium priority)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '')
    .trim();

  if (cleaned.length > 84) {
    cleaned = `${cleaned.slice(0, 81).trimEnd()}...`;
  }
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function detectRepeat(text: string): Reminder['repeat'] {
  const lower = text.toLowerCase();
  if (/\b(every day|each day|repeat daily|daily reminder)\b/.test(lower)) return 'daily';
  if (/\b(every weekday|on weekdays|each weekday|repeat weekdays)\b/.test(lower)) return 'weekdays';
  if (/\b(every week|each week|repeat weekly|weekly reminder)\b/.test(lower)) return 'weekly';
  return 'none';
}

function splitCandidateSegments(input: string): string[] {
  const lines = input
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length > 1) {
    return lines;
  }

  return input
    .split(/(?:;\s*|\.\s+|,\s+(?=(?:also|and|then|remind|need to|call|email|send|review|prepare|finish|submit|draft|schedule|buy|update|fix|finalize)\b)|\s+and\s+(?=(?:remind|i need|call|email|send|review|prepare|finish|submit|draft|schedule|buy|update|fix|finalize|check)\b))/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
}

function isPlanRequest(text: string): boolean {
  return /\b(plan my|plan tomorrow|plan today|plan this week|create a plan|build a schedule|focus schedule|daily plan|weekly plan|study plan|schedule my|organize my day|break down|roadmap)\b/i.test(
    text
  );
}

function buildSuggestedTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/\s+/g, ' ')
    .replace(/^(can you|please|help me|shield,?\s*|wakeel,?\s*)/i, '')
    .trim();
  if (!cleaned) return 'New conversation';
  const words = cleaned.split(' ').slice(0, 5).join(' ');
  const titled = words.charAt(0).toUpperCase() + words.slice(1);
  return cleaned.split(' ').length > 5 ? `${titled}…` : titled;
}

function buildPlanFromPrompt(
  prompt: string,
  openTasks: TaskItem[],
  profile: UserProfile,
  conversationId: string,
  messageId: string
): Plan {
  const lower = prompt.toLowerCase();
  const isWeekly = /\bweek(ly)?\b/.test(lower);
  const isProject = /\bproject|roadmap|break down|launch\b/.test(lower);
  const targetDate = detectDate(prompt) ?? (lower.includes('today') ? todayISO() : offsetDateISO(1));
  const nowIso = new Date().toISOString();

  const startHour = Number((profile.workStart || '09:00').split(':')[0]) || 9;
  const pad = (h: number) => `${String(Math.min(22, h)).padStart(2, '0')}:00`;
  const padHalf = (h: number) => `${String(Math.min(22, h)).padStart(2, '0')}:30`;

  const priorityTasks = openTasks
    .filter((t) => t.reviewStatus === 'confirmed' && !t.completed)
    .sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      return rank[a.priority] - rank[b.priority];
    })
    .slice(0, 3);

  let blocks: PlanBlock[];
  let title: string;
  let summary: string;
  let scope: Plan['scope'];
  let dateLabel: string;

  if (isWeekly) {
    scope = 'weekly';
    title = 'Weekly Execution Plan';
    dateLabel = 'Next 5 workdays';
    summary = 'Paced milestones across the week with protected deep work early on and review buffers later.';
    blocks = [
      { id: createId('blk'), time: 'Mon', duration: '2h', title: 'Set weekly goals & prioritize backlog', done: false },
      {
        id: createId('blk'),
        time: 'Tue',
        duration: '3h',
        title: priorityTasks[0]?.title ?? 'Core deliverable deep work session',
        done: false,
      },
      {
        id: createId('blk'),
        time: 'Wed',
        duration: '2h',
        title: priorityTasks[1]?.title ?? 'Mid-week reviews and stakeholder check-ins',
        done: false,
      },
      {
        id: createId('blk'),
        time: 'Thu',
        duration: '2.5h',
        title: priorityTasks[2]?.title ?? 'Polish drafts and resolve open questions',
        done: false,
      },
      { id: createId('blk'), time: 'Fri', duration: '1.5h', title: 'Status wrap-up & next-week planning', done: false },
    ];
  } else if (isProject) {
    scope = 'project';
    title = 'Project Breakdown Plan';
    dateLabel = 'Milestone sequence';
    summary = 'Structured sequence from scope clarification through final review and delivery.';
    blocks = [
      { id: createId('blk'), time: 'Step 1', duration: '45m', title: 'Define scope, goals & success criteria', done: false },
      { id: createId('blk'), time: 'Step 2', duration: '2h', title: 'Draft outline and gather source inputs', done: false },
      { id: createId('blk'), time: 'Step 3', duration: '3h', title: 'Execute core work in focused milestones', done: false },
      { id: createId('blk'), time: 'Step 4', duration: '60m', title: 'Review details and share for feedback', done: false },
      { id: createId('blk'), time: 'Step 5', duration: '45m', title: 'Finalize, ship & archive working notes', done: false },
    ];
  } else {
    scope = 'daily';
    title = lower.includes('today') ? "Today's Focus Plan" : 'Focused Daily Plan';
    dateLabel = formatShortDate(targetDate);
    summary = `Organized around your ${profile.workStart}–${profile.workEnd} working hours with deep work front-loaded.`;
    blocks = [
      {
        id: createId('blk'),
        time: pad(startHour),
        duration: '30m',
        title: 'Inbox triage & choose top priorities',
        done: false,
      },
      {
        id: createId('blk'),
        time: padHalf(startHour),
        duration: '90m',
        title: priorityTasks[0]
          ? `Deep work: ${priorityTasks[0].title}`
          : 'Primary deep work session',
        notes: 'Keep notifications muted.',
        done: false,
      },
      {
        id: createId('blk'),
        time: pad(startHour + 2),
        duration: '45m',
        title: priorityTasks[1]
          ? priorityTasks[1].title
          : 'Follow-ups, emails & quick actions',
        done: false,
      },
      {
        id: createId('blk'),
        time: pad(startHour + 4),
        duration: '60m',
        title: priorityTasks[2]
          ? priorityTasks[2].title
          : 'Reviews, meetings & collaborative tasks',
        done: false,
      },
      {
        id: createId('blk'),
        time: pad(startHour + 6),
        duration: '30m',
        title: 'Wrap-up notes & preview tomorrow',
        done: false,
      },
    ];
  }

  return {
    id: createId('plan'),
    title,
    summary,
    scope,
    dateLabel,
    blocks,
    reviewStatus: 'pending',
    conversationId,
    messageId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function readAttachmentPreview(file: File): Promise<string | undefined> {
  const isText =
    file.type.startsWith('text/') ||
    /\.(txt|md|csv|json|log)$/i.test(file.name);
  if (!isText || file.size > 200_000) return undefined;
  try {
    const text = await file.text();
    return text.slice(0, 4000);
  } catch {
    return undefined;
  }
}

export function generateAssistantResponse(params: {
  prompt: string;
  attachments: Attachment[];
  conversationId: string;
  messageId: string;
  conversationTitle: string;
  openTasks: TaskItem[];
  settings: AppSettings;
  profile: UserProfile;
}): AssistantGenerationResult {
  const {
    prompt,
    attachments,
    conversationId,
    messageId,
    conversationTitle,
    openTasks,
    settings,
    profile,
  } = params;

  const combinedText = [
    prompt,
    ...attachments.map((a) => a.textPreview || '').filter(Boolean),
  ]
    .join('\n')
    .trim();

  const nowIso = new Date().toISOString();
  const tasks: TaskItem[] = [];
  const reminders: Reminder[] = [];
  let plan: Plan | undefined;

  const wantsPlan = isPlanRequest(prompt);
  if (wantsPlan) {
    plan = buildPlanFromPrompt(prompt, openTasks, profile, conversationId, messageId);
  }

  const segments = splitCandidateSegments(combinedText);

  for (const segment of segments) {
    const isReminder = /\b(remind me|don'?t forget|ping me|alert me|reminder:?)\b/i.test(segment);

    if (isReminder && settings.autoDetectReminders) {
      const title = cleanTaskTitle(segment);
      if (title.length >= 3) {
        reminders.push({
          id: createId('rem'),
          title,
          date: detectDate(segment) ?? offsetDateISO(1),
          time: detectTime(segment) ?? '09:00',
          repeat: detectRepeat(segment),
          done: false,
          reviewStatus: 'pending',
          conversationId,
          messageId,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
      continue;
    }

    const looksLikeBullet = /^[-*•\d.)]+\s+/.test(segment);
    const hasActionVerb = ACTION_VERBS.test(segment);
    const isQuestion = /\?\s*$/.test(segment) && !hasActionVerb;
    const isPurePlanInstruction = wantsPlan && segments.length === 1;

    if (
      settings.autoExtractTasks &&
      !isQuestion &&
      !isPurePlanInstruction &&
      (looksLikeBullet || hasActionVerb)
    ) {
      const title = cleanTaskTitle(segment);
      if (title.length >= 4 && tasks.length < 6) {
        tasks.push({
          id: createId('task'),
          title,
          dueDate: detectDate(segment),
          dueTime: detectTime(segment),
          priority: detectPriority(segment, settings.defaultPriority),
          category: detectCategory(title, settings.defaultCategory),
          completed: false,
          reviewStatus: 'pending',
          conversationId,
          messageId,
          sourceLabel: conversationTitle,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  // Handle summarizing open tasks / schedule questions cleanly
  const asksSummary =
    /\b(what('s| is) on|my tasks|today'?s tasks|overview|summary|pending|overdue|status)\b/i.test(
      prompt
    );

  const parts: string[] = [];

  if (tasks.length > 0 || reminders.length > 0 || plan) {
    const summaryBits: string[] = [];
    if (tasks.length > 0) summaryBits.push(`${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`);
    if (reminders.length > 0)
      summaryBits.push(`${reminders.length} ${reminders.length === 1 ? 'reminder' : 'reminders'}`);
    if (plan) summaryBits.push('a suggested plan');

    parts.push(
      `I extracted ${summaryBits.join(' and ')} from your message${
        attachments.length > 0 ? ` and ${attachments.length === 1 ? 'attachment' : 'attachments'}` : ''
      }. Please confirm, edit, or reject each card below before it is added to your active lists.`
    );
  } else if (asksSummary) {
    const activeConfirmed = openTasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed);
    const pendingReview = openTasks.filter((t) => t.reviewStatus === 'pending');
    const dueToday = activeConfirmed.filter((t) => t.dueDate === todayISO());
    parts.push(
      `You currently have ${activeConfirmed.length} active ${
        activeConfirmed.length === 1 ? 'task' : 'tasks'
      } (${dueToday.length} due today) and ${pendingReview.length} awaiting review in conversations.`
    );
    if (activeConfirmed.length > 0) {
      const lines = activeConfirmed
        .slice(0, 4)
        .map((t) => `• ${t.title}${t.dueDate ? ` — ${formatShortDate(t.dueDate)}` : ''}`);
      parts.push(lines.join('\n'));
    }
    parts.push('Tell me if you want to plan a focus block around these or add new follow-ups.');
  } else if (attachments.length > 0 && tasks.length === 0) {
    const names = attachments.map((a) => a.name).join(', ');
    parts.push(
      `I attached ${names}. Paste key notes or tell me what action items, reminders, or schedule you would like extracted from ${
        attachments.length === 1 ? 'it' : 'them'
      }.`
    );
  } else {
    parts.push(
      `Got it. I can turn freeform notes into structured tasks, set reminders, or draft a daily or weekly plan.`
    );
    parts.push(
      `Try something like:\n• "Send the design draft tomorrow at 2pm and update the changelog by Friday"\n• "Remind me to follow up with Sam tomorrow at 10am"\n• "Plan my day around my open tasks"`
    );
  }

  return {
    replyText: parts.join('\n\n'),
    suggestedTitle: buildSuggestedTitle(prompt || attachments[0]?.name || 'New conversation'),
    tasks,
    reminders,
    plan,
  };
}

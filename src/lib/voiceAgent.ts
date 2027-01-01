import type { NavPage, Plan, Reminder, TaskDependency, TaskItem } from '../types/wakeel';
import { formatShortDate, formatTime12h, todayISO } from './date';
import { analyzeDependencyGraph } from './dependencies';

export interface VoiceAgentExecutionResult {
  conversationId: string;
  replyText: string;
  tasksCount: number;
  remindersCount: number;
  hasPlan: boolean;
  hasDraft: boolean;
  approvalsCount: number;
  detectedLanguage: 'en' | 'ta' | 'hi';
}

export interface VoiceExchange {
  id: string;
  role: 'user' | 'shield';
  text: string;
  timestamp: number;
  actionLabel?: string;
  actionPage?: NavPage;
}

export interface VoiceIntentResult {
  kind:
    | 'greeting'
    | 'smalltalk'
    | 'thanks'
    | 'goodbye'
    | 'stop'
    | 'navigate'
    | 'complete_task'
    | 'status_summary'
    | 'reminder_summary'
    | 'plan_summary'
    | 'schedule_task'
    | 'run_agent';
  reply?: string;
  targetPage?: NavPage;
  targetPageLabel?: string;
  taskToComplete?: TaskItem;
  keepListening?: boolean;
  actionLabel?: string;
  actionPage?: NavPage;
}

/** Pick the friendliest, most natural-sounding SpeechSynthesisVoice available for `lang`. */
export function pickFriendlyVoice(lang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const base = lang.toLowerCase().split('-')[0];
  const exact = voices.filter((v) => v.lang.toLowerCase() === lang.toLowerCase());
  const sameLang = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const pool = exact.length > 0 ? exact : sameLang.length > 0 ? sameLang : voices;

  const preferredKeywords = [
    /natural/i,
    /neural/i,
    /enhanced/i,
    /premium/i,
    /aria/i,
    /jenny/i,
    /sonia/i,
    /neerja/i,
    /samantha/i,
    /ava/i,
    /allison/i,
    /google.*english|google.*hindi|google.*tamil|google us/i,
    /zira|david|mark/i,
  ];

  for (const kw of preferredKeywords) {
    const hit = pool.find((v) => kw.test(v.name));
    if (hit) return hit;
  }
  return pool.find((v) => v.localService) ?? pool[0] ?? null;
}

/** Clean markdown/bullets so Shield reads responses smoothly out loud. */
export function sanitizeForSpeech(text: string): string {
  return text
    .replace(/[*_`#>~]+/g, '')
    .replace(/[•·]+/g, ', ')
    .replace(/https?:\/\/\S+/g, 'the official link')
    .replace(/\n+/g, '. ')
    .replace(/\s*\.\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Speak a message warmly and resolve cleanly when done (never hanging forever).
 * Includes a short acoustic tail guard so the microphone doesn't pick up speaker echo.
 */
export function speakFriendly(
  text: string,
  lang: string,
  options?: { rate?: number; pitch?: number; tailGuardMs?: number }
): Promise<void> {
  return new Promise((resolve) => {
    const clean = sanitizeForSpeech(text);
    if (!clean || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }

    const tailGuardMs = options?.tailGuardMs ?? 240;
    let settled = false;
    let fallbackTimer = 0;

    const finish = () => {
      if (settled) return;
      settled = true;
      if (fallbackTimer) window.clearTimeout(fallbackTimer);
      window.setTimeout(resolve, tailGuardMs);
    };

    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(clean.slice(0, 700));
      utt.lang = lang;
      const chosen = pickFriendlyVoice(lang);
      if (chosen) utt.voice = chosen;
      utt.rate = options?.rate ?? 1.02;
      utt.pitch = options?.pitch ?? 1.03;
      utt.onend = finish;
      utt.onerror = finish;
      window.speechSynthesis.speak(utt);

      // Estimate duration generously (~13 chars/sec + buffer) so longer answers aren't clipped
      const estimatedMs = Math.min(28_000, Math.max(4500, Math.ceil((clean.length / 11) * 1000) + 2500));
      fallbackTimer = window.setTimeout(finish, estimatedMs);
    } catch {
      finish();
    }
  });
}

export function getFirstName(fullName?: string): string {
  const first = (fullName ?? '').trim().split(/\s+/)[0] ?? '';
  return first.length > 0 && first.length <= 20 ? first : '';
}

export function getWakeGreeting(langTag: string, userName?: string): string {
  const name = getFirstName(userName);
  if (langTag.startsWith('ta')) {
    return name
      ? `வணக்கம் ${name}! நான் கேட்கிறேன், என்ன செய்ய வேண்டும் என்று சொல்லுங்கள்.`
      : 'வணக்கம்! நான் கேட்கிறேன், என்ன உதவி வேண்டும்?';
  }
  if (langTag.startsWith('hi')) {
    return name
      ? `नमस्ते ${name}! मैं सुन रहा हूँ, बताइए मैं आपकी क्या मदद करूँ?`
      : 'नमस्ते! मैं सुन रहा हूँ, बताइए क्या करना है?';
  }
  const greetings = name
    ? [
        `Hi ${name}! I'm listening. What can I help you with?`,
        `Hey ${name}! Go ahead, tell me what you need done.`,
        `I'm right here, ${name}. How can I help?`,
      ]
    : [
        "Hi! I'm Shield and I'm listening. What can I help you with?",
        "Hey there! Go ahead, tell me what you'd like me to do.",
        "I'm listening. How can I help you today?",
      ];
  return greetings[Math.floor(Math.random() * greetings.length)];
}

export function getFollowUpPrompt(langTag: string): string {
  if (langTag.startsWith('ta')) return 'வேறு ஏதாவது உதவி வேண்டுமா?';
  if (langTag.startsWith('hi')) return 'क्या मैं आपकी और कोई मदद करूँ?';
  return 'Anything else I can help with?';
}

const NAV_DESTINATIONS: Array<{ page: NavPage; label: string; pattern: RegExp }> = [
  { page: 'dashboard', label: 'Dashboard', pattern: /\b(home|dashboard|overview|main screen|start page)\b/i },
  { page: 'tasks', label: 'Tasks', pattern: /\b(my tasks|tasks|to-?do list|todos?)\b/i },
  { page: 'chat', label: 'Chat', pattern: /\b(chat|conversation|messages?)\b/i },
  { page: 'plans', label: 'Plans', pattern: /\b(my plans|plans?|schedules?|roadmap)\b/i },
  { page: 'reminders', label: 'Reminders', pattern: /\b(reminders?|alarms?|alerts?)\b/i },
  { page: 'calendar', label: 'Calendar', pattern: /\b(calendar|events?)\b/i },
  { page: 'dependencies', label: 'Dependencies', pattern: /\b(dependencies|dependency graph|blockers?|workflow)\b/i },
  { page: 'documents', label: 'Documents', pattern: /\b(documents?|files?|uploads?|docs?)\b/i },
  { page: 'drafts', label: 'Drafts', pattern: /\b(drafts?|emails? draft)\b/i },
  { page: 'activity', label: 'Activity', pattern: /\b(activity|history|agent log|logs?)\b/i },
  { page: 'settings', label: 'Settings', pattern: /\b(settings?|preferences?|permissions?)\b/i },
  { page: 'profile', label: 'Profile', pattern: /\b(profile|my account|account)\b/i },
];

function matchBestOpenTask(query: string, tasks: TaskItem[]): TaskItem | null {
  const stopWords = new Set(['the', 'my', 'a', 'an', 'task', 'to', 'as', 'done', 'completed', 'complete', 'finished', 'finish', 'mark', 'check', 'off', 'please', 'shield']);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
  if (tokens.length === 0) return null;

  const open = tasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed);
  let best: { task: TaskItem; score: number } | null = null;
  for (const task of open) {
    const titleLower = task.title.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (titleLower.includes(tok)) score += tok.length >= 4 ? 2 : 1;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { task, score };
    }
  }
  return best && best.score >= 2 ? best.task : best?.task && tokens.length === 1 ? best.task : null;
}

/**
 * Classify a natural spoken utterance and return either an immediate friendly reply/action
 * or delegate to task scheduling / full agent orchestration.
 */
export function classifyVoiceIntent(params: {
  text: string;
  langTag: string;
  userName?: string;
  isFollowUp?: boolean;
  tasks: TaskItem[];
  reminders: Reminder[];
  plans: Plan[];
  dependencies: TaskDependency[];
}): VoiceIntentResult {
  const { text, langTag, userName, isFollowUp, tasks, reminders, plans, dependencies } = params;
  const clean = text.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  const name = getFirstName(userName);

  // 1. Explicit stop / goodbye / follow-up decline
  if (/^(stop|quiet|be quiet|silence|shut up|cancel|never ?mind|abort|forget it)[.!]?$/i.test(clean)) {
    return { kind: 'stop', reply: 'No problem — I’ll be right here whenever you say Hey Shield.', keepListening: false };
  }
  if (
    /\b(bye|goodbye|see you|good night|talk later|that'?s all|nothing else|i'?m good|all good|no thanks?|nope|no more)\b/i.test(lower) &&
    clean.split(/\s+/).length <= 7
  ) {
    return {
      kind: 'goodbye',
      reply: name ? `Anytime, ${name}! Just say Hey Shield when you need me.` : "Anytime! Just say Hey Shield whenever you need me.",
      keepListening: false,
    };
  }
  if (isFollowUp && /^(no|nah|nope|done|ok|okay|fine|cool)[.!]?$/i.test(clean)) {
    return {
      kind: 'goodbye',
      reply: 'Sounds good. Call me anytime by saying Hey Shield!',
      keepListening: false,
    };
  }

  // 2. Thanks
  if (/\b(thank you|thanks|appreciate it|awesome|great job|nice work|good job|nandri|shukriya|dhanyavaad)\b/i.test(lower) && clean.split(/\s+/).length <= 8) {
    return {
      kind: 'thanks',
      reply: name ? `You're welcome, ${name}! Happy to help.` : "You're very welcome! Always here to help.",
      keepListening: true,
    };
  }

  // 3. Pure greetings
  if (
    /^(?:hi|hey|hello|helo|hlo|yo|good morning|good afternoon|good evening|vanakkam|namaste|namaskar)(?:\s+(?:shield|sield|there|buddy|friend))?[.!?]*$/i.test(clean)
  ) {
    return {
      kind: 'greeting',
      reply: getWakeGreeting(langTag, userName),
      keepListening: true,
    };
  }

  // 4. Small talk / identity / help
  if (/\b(how are you|how's it going|what's up|who are you|what is your name|what are you|what can you do|how can you help|help me)\b/i.test(lower) && clean.split(/\s+/).length <= 12) {
    if (/\b(how are you|how's it going|what's up)\b/i.test(lower)) {
      return {
        kind: 'smalltalk',
        reply: name
          ? `Doing great, ${name}! Ready to help you plan, organize tasks, set alarms, or draft messages. What shall we tackle?`
          : "Doing great and ready to help! You can ask me to add tasks, set reminders, check what's due, plan your day, or draft messages.",
        keepListening: true,
      };
    }
    if (/\b(who are you|what is your name|what are you)\b/i.test(lower)) {
      return {
        kind: 'smalltalk',
        reply: "I'm Shield, your friendly voice assistant. Just talk to me naturally — I can manage your tasks, set alarms, check deadlines, plan your day, draft messages, and get work done for you.",
        keepListening: true,
      };
    }
    return {
      kind: 'smalltalk',
      reply: "Just ask me naturally! For example, say: 'What's due today?', 'Remind me to call Sam tomorrow at 5 pm', 'Plan my day', 'Mark my maths assignment done', or 'Open my calendar'.",
      keepListening: true,
    };
  }

  // 5. Navigation intents ("open my tasks", "go to calendar", "show plans")
  const navVerb = /^(?:please\s+)?(?:open|go to|show(?: me)?|take me to|navigate to|view|switch to)\s+(?:the\s+|my\s+)?(.+)$/i.exec(clean);
  if (navVerb?.[1] && navVerb[1].split(/\s+/).length <= 4) {
    const destQuery = navVerb[1];
    const dest = NAV_DESTINATIONS.find((d) => d.pattern.test(destQuery));
    if (dest) {
      return {
        kind: 'navigate',
        targetPage: dest.page,
        targetPageLabel: dest.label,
        reply: `Sure! Opening your ${dest.label}.`,
        actionLabel: dest.label,
        actionPage: dest.page,
        keepListening: true,
      };
    }
  }

  // 6. Complete an existing task ("mark X done", "I finished X", "complete X")
  const completeMatch =
    /^(?:please\s+)?(?:mark|set|tick|check off)\s+(.+?)\s*(?:as\s+)?(?:done|complete|completed|finished)$/i.exec(clean) ??
    /^(?:i\s+(?:just\s+)?(?:finished|completed|did)|complete|finish|done with)\s+(.+)$/i.exec(clean);
  if (completeMatch?.[1]) {
    const task = matchBestOpenTask(completeMatch[1], tasks);
    if (task) {
      return {
        kind: 'complete_task',
        taskToComplete: task,
        reply: `Awesome! I marked "${task.title}" as completed.`,
        actionLabel: 'View tasks',
        actionPage: 'tasks',
        keepListening: true,
      };
    }
  }

  // 7. Live workspace status questions
  if (
    /\b(what(?:'s| is| are)\s+(?:on\s+|my\s+|due|pending)|how many\s+tasks?|any\s+overdue|my\s+overdue|today'?s?\s+tasks?|task\s+summary|what\s+do\s+i\s+(?:have|need)\s+to\s+do|blocked\s+tasks?)\b/i.test(lower)
  ) {
    const today = todayISO();
    const open = tasks.filter((t) => t.reviewStatus === 'confirmed' && !t.completed);
    const dueToday = open.filter((t) => t.dueDate && t.dueDate <= today);
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
    const graph = analyzeDependencyGraph(tasks, dependencies);

    if (open.length === 0) {
      return {
        kind: 'status_summary',
        reply: "You're all caught up! You don't have any open tasks right now. Want me to add something?",
        actionLabel: 'View tasks',
        actionPage: 'tasks',
        keepListening: true,
      };
    }

    const topNames = (dueToday.length > 0 ? dueToday : open)
      .slice(0, 3)
      .map((t) => `${t.title}${t.dueTime ? ` at ${formatTime12h(t.dueTime)}` : ''}`)
      .join(', ');

    const bits: string[] = [
      `You have ${open.length} open ${open.length === 1 ? 'task' : 'tasks'}`,
    ];
    if (dueToday.length > 0) bits.push(`${dueToday.length} due today or earlier`);
    if (overdue.length > 0) bits.push(`${overdue.length} overdue`);
    if (graph.blockedTaskIds.length > 0) bits.push(`${graph.blockedTaskIds.length} blocked`);

    return {
      kind: 'status_summary',
      reply: `${bits.join(', ')}. Up next: ${topNames}.`,
      actionLabel: 'Open tasks',
      actionPage: 'tasks',
      keepListening: true,
    };
  }

  if (/\b(my\s+reminders?|what\s+reminders?|upcoming\s+alarms?|any\s+reminders?)\b/i.test(lower) && !/\b(add|set|create|remind me)\b/i.test(lower)) {
    const active = reminders
      .filter((r) => r.reviewStatus === 'confirmed' && !r.done)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
    if (active.length === 0) {
      return {
        kind: 'reminder_summary',
        reply: "You don't have any active reminders right now. Just tell me if you'd like to set one!",
        actionLabel: 'Reminders',
        actionPage: 'reminders',
        keepListening: true,
      };
    }
    const list = active
      .slice(0, 3)
      .map((r) => `${r.title} on ${formatShortDate(r.date)} at ${formatTime12h(r.time)}`)
      .join(', ');
    return {
      kind: 'reminder_summary',
      reply: `You have ${active.length} active ${active.length === 1 ? 'reminder' : 'reminders'}. Next up: ${list}.`,
      actionLabel: 'View reminders',
      actionPage: 'reminders',
      keepListening: true,
    };
  }

  if (/\b(my\s+plans?|what'?s?\s+my\s+plan)\b/i.test(lower) && !/\b(make|create|build|plan my|plan today|plan tomorrow|plan this)\b/i.test(lower)) {
    const confirmed = plans.filter((p) => p.reviewStatus === 'confirmed');
    if (confirmed.length === 0) {
      return {
        kind: 'plan_summary',
        reply: "You don't have a saved plan yet. Say 'Plan my day' and I'll build one for you!",
        actionLabel: 'Open plans',
        actionPage: 'plans',
        keepListening: true,
      };
    }
    return {
      kind: 'plan_summary',
      reply: `You have ${confirmed.length} saved ${confirmed.length === 1 ? 'plan' : 'plans'}. Your latest is "${confirmed[0].title}".`,
      actionLabel: 'View plans',
      actionPage: 'plans',
      keepListening: true,
    };
  }

  // 8. Complex multi-step / drafting / planning / email / Google / sequential requests -> Full Agent Orchestrator
  const isComplexAgentWork =
    /\b(plan\s+(?:my|today|tomorrow|this week|a\s+week|a\s+day)|create\s+a\s+plan|build\s+a\s+schedule|daily\s+plan|weekly\s+plan|draft|compose|write\s+(?:an?\s+)?(?:email|whatsapp|message)|translate|ejari|visa|emirates id|passport|gmail|my\s+email|inbox|google\s+calendar|youtube|before\s+(?:that|going)|first\s+.+\s+then\s+|remember\s+(?:that|my|i\s+prefer)|re-?plan)\b/i.test(
      lower
    );
  if (isComplexAgentWork) {
    return { kind: 'run_agent' };
  }

  // 9. Single task / reminder / alarm request -> Friendly scheduling flow (auto-saves when time is given!)
  const isTaskOrReminder =
    /\b(remind\s+me|set\s+(?:an?\s+)?(?:alarm|reminder|task)|add\s+(?:an?\s+)?(?:task|alarm|reminder)|create\s+(?:an?\s+)?(?:task|alarm|reminder)|new\s+task|i\s+need\s+to|i\s+have\s+to|i\s+must|i\s+want\s+to|need\s+to|don'?t\s+forget|todo|to-?do|wake\s+me|alert\s+me|alarm)\b/i.test(
      lower
    ) ||
    /\b(in|within|after)\s+\d+(?:\.\d+)?\s*(?:min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/i.test(lower) ||
    /\b(?:at|on|by|for)\s*\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(lower) ||
    /\b(?:at|on|by|for)\s*([01]?\d|2[0-3]):[0-5]\d\b/i.test(lower) ||
    /\b(?:tomorrow|tonight|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b.*\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(
      lower
    ) ||
    /நினைவூட்ட|நாளை|இன்று|याद|कल|आज/i.test(clean);

  if (isTaskOrReminder) {
    return { kind: 'schedule_task' };
  }

  // 10. Default fallback: delegate to the real SHIELD agent so it tries its best to help!
  return { kind: 'run_agent' };
}

/** Shorten a full agent reply into a warm, speakable sentence (max ~280 chars). */
export function summarizeAgentReplyForSpeech(result: VoiceAgentExecutionResult): string {
  const created: string[] = [];
  if (result.tasksCount > 0) created.push(`${result.tasksCount} ${result.tasksCount === 1 ? 'task' : 'tasks'}`);
  if (result.remindersCount > 0) created.push(`${result.remindersCount} ${result.remindersCount === 1 ? 'reminder' : 'reminders'}`);
  if (result.hasPlan) created.push('a plan');
  if (result.hasDraft) created.push('a message draft');

  if (created.length > 0) {
    const base = `Done! I created ${created.join(', ')} for you.`;
    if (result.approvalsCount > 0) {
      return `${base} It's waiting in chat for your quick approval.`;
    }
    return `${base} You can see the details in chat.`;
  }
  const clean = sanitizeForSpeech(result.replyText);
  return clean.length > 280 ? `${clean.slice(0, 277).trimEnd()}...` : clean;
}

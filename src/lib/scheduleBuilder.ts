import { createId } from './date';
import type { Plan, PlanBlock } from '../types/wakeel';

export type StudyFocus = 'coding' | 'math' | 'theory';

export interface ScheduleIntakeAnswers {
  startMinutes: number; // minutes from midnight, default 9:00 = 540
  endMinutes: number; // default 17:00 = 1020
  hasExplicitWindow: boolean;
  studyHours?: number;
  grade?: string;
  subjectCount?: number;
  subjectNames: string[];
  focusTypes: StudyFocus[];
  isStudent: boolean;
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

function parseClockMinutes(hourStr: string, minStr: string | undefined, unitRaw: string | undefined): number | null {
  let h = Number(hourStr);
  const m = minStr ? Number(minStr) : 0;
  if (!Number.isFinite(h) || !Number.isFinite(m) || m < 0 || m > 59) return null;
  const u = (unitRaw ?? '').toLowerCase().replace(/\./g, '');
  if (u === 'pm' && h < 12) h += 12;
  if (u === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23) return null;
  return h * 60 + m;
}

function formatHHMM(totalMin: number): string {
  const clamped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function format12hFromMin(totalMin: number): string {
  const clamped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const h24 = Math.floor(clamped / 60);
  const mm = clamped % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

export function isScheduleIntakeAssistantMessage(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    (lower.includes('how many hours') && lower.includes('study')) ||
    (lower.includes('which grade') && lower.includes('subject')) ||
    (lower.includes('coding') && lower.includes('mathematical') && lower.includes('theoret'))
  );
}

export function isStudentScheduleRequest(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  const wantsSchedule = /\b(schedule|timetable|time\s*table|study\s+plan|daily\s+plan|daily\s+routine|routine\s+for|day\s+plan)\b/i.test(lower);
  const isStudentOrStudy = /\b(student|study|studying|school|college|university|grade|class|exam|semester|subjects?|homework|b\.?tech|coding)\b/i.test(lower);
  const hasRange = /\b\d{1,2}(?:[:.\s]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\s*(?:to|-|–|until|till)\s*\d{1,2}(?:[:.\s]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/i.test(lower);
  return (wantsSchedule && isStudentOrStudy) || (wantsSchedule && hasRange);
}

export function shouldHandleStudentScheduleFlow(
  prompt: string,
  history: Array<{ role: 'user' | 'assistant'; content: string }>
): boolean {
  if (isStudentScheduleRequest(prompt)) return true;
  // Check the most recent assistant message for active intake Q&A
  for (let i = history.length - 1; i >= 0; i -= 1) {
    if (history[i].role === 'assistant') {
      if (isScheduleIntakeAssistantMessage(history[i].content)) {
        // Allow user to cancel/change topic cleanly
        if (/^(cancel|stop|never ?mind|forget it|exit|quit)\b/i.test(prompt.trim())) return false;
        return true;
      }
      break;
    }
  }
  return false;
}

export function extractScheduleIntakeAnswers(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  currentPrompt: string
): ScheduleIntakeAnswers {
  // Gather the user turns relevant to this schedule request (walk backwards to the start of the request)
  const relevantUserTexts: string[] = [];
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const msg = history[i];
    if (msg.role === 'user') {
      relevantUserTexts.unshift(msg.content);
      if (isStudentScheduleRequest(msg.content)) break;
    } else if (msg.role === 'assistant' && !isScheduleIntakeAssistantMessage(msg.content)) {
      break;
    }
    if (relevantUserTexts.length >= 6) break;
  }
  relevantUserTexts.push(currentPrompt);
  const combined = relevantUserTexts.join(' \n ');
  const lower = combined.toLowerCase();

  // 1. Time window ("9:00 a.m. to 5:00 p.m.")
  let startMinutes = 9 * 60;
  let endMinutes = 17 * 60;
  let hasExplicitWindow = false;
  const rangeMatch =
    /\b(\d{1,2})(?:[:.\s]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:to|-|–|until|till)\s*(\d{1,2})(?:[:.\s]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(
      combined
    );
  if (rangeMatch) {
    const endUnit = rangeMatch[6];
    const startUnit = rangeMatch[3] || (Number(rangeMatch[1]) >= 7 && Number(rangeMatch[1]) <= 11 ? 'am' : endUnit);
    const s = parseClockMinutes(rangeMatch[1], rangeMatch[2], startUnit);
    const e = parseClockMinutes(rangeMatch[4], rangeMatch[5], endUnit);
    if (s !== null && e !== null && e > s && e - s >= 60) {
      startMinutes = s;
      endMinutes = e;
      hasExplicitWindow = true;
    }
  }

  // 2. Study hours ("6 hours", "4.5 hrs", "study 5 hours", "six hours")
  let studyHours: number | undefined;
  const hourNumMatch =
    /\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)(?:\s+(?:a|per)\s+day|\s+daily|\s+of\s+study|\s+studying)?\b/i.exec(
      combined
    );
  if (hourNumMatch) {
    const val = Number(hourNumMatch[1]);
    if (Number.isFinite(val) && val >= 0.5 && val <= 16) studyHours = val;
  } else {
    const hourWordMatch = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:hours?|hrs?)\b/i.exec(lower);
    if (hourWordMatch) studyHours = WORD_NUMBERS[hourWordMatch[1]];
  }

  // 3. Grade / class / year ("12th grade", "grade 10", "class 11", "2nd year college", "B.Tech")
  let grade: string | undefined;
  const gradePatterns: RegExp[] = [
    /\b(\d{1,2}(?:st|nd|rd|th)?\s*(?:grade|std|standard|class))\b/i,
    /\b((?:grade|class|std|standard)\s*\d{1,2}(?:st|nd|rd|th)?)\b/i,
    /\b((?:1st|2nd|3rd|4th|first|second|third|final)\s+year(?:\s+[a-z.]+)?)\b/i,
    /\b(b\.?\s?tech|b\.?\s?e\.?|b\.?\s?sc|m\.?\s?sc|m\.?\s?tech|bca|mca|bba|mba|college|university|undergrad(?:uate)?|high\s+school|middle\s+school|primary|phd|masters?|degree|diploma|neet|jee|upsc)\b/i,
    /\b(1[0-2]|9|8|7|6|5)(?:st|nd|rd|th)\b/i,
  ];
  for (const re of gradePatterns) {
    const m = re.exec(combined);
    if (m?.[1]) {
      grade = m[1].replace(/\s+/g, ' ').trim();
      break;
    }
  }

  // 4. Number of subjects & optional names
  let subjectCount: number | undefined;
  const subjMatch = /\b(\d{1,2})\s+subjects?\b/i.exec(combined);
  if (subjMatch) {
    const n = Number(subjMatch[1]);
    if (n >= 1 && n <= 12) subjectCount = n;
  } else {
    const subjWord = /\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+subjects?\b/i.exec(lower);
    if (subjWord) subjectCount = WORD_NUMBERS[subjWord[1]];
  }

  // Extract explicit subject names if user listed them ("subjects: math, physics, cs")
  const subjectNames: string[] = [];
  const knownSubjects = [
    'Mathematics', 'Maths', 'Math', 'Physics', 'Chemistry', 'Biology',
    'Computer Science', 'CS', 'Programming', 'DSA', 'Python', 'Java',
    'JavaScript', 'C++', 'English', 'History', 'Geography', 'Economics',
    'Accountancy', 'DBMS', 'OS', 'Networks', 'AI', 'ML', 'Tamil', 'Hindi',
  ];
  for (const name of knownSubjects) {
    if (new RegExp(`\\b${name.replace(/\+/g, '\\+')}\\b`, 'i').test(combined)) {
      if (!subjectNames.some((s) => s.toLowerCase() === name.toLowerCase())) {
        // Normalize Maths/Math
        const normalized = name === 'Maths' ? 'Math' : name;
        if (!subjectNames.includes(normalized)) subjectNames.push(normalized);
      }
    }
  }
  if (!subjectCount && subjectNames.length > 0) {
    subjectCount = subjectNames.length;
  }

  // 5. Study focus type (coding / math / theory)
  const focusTypes: StudyFocus[] = [];
  if (/\b(mix|mixed|all\s+three|all\s+of\s+them|everything|both)\b/i.test(lower)) {
    if (/\b(coding|code|programming|software|dsa|dev)\b/i.test(lower)) focusTypes.push('coding');
    if (/\b(math|maths|mathematical|numerical|problem|problems|calculus|algebra|quant)\b/i.test(lower)) focusTypes.push('math');
    if (/\b(theor(?:y|etical|eticals)|reading|memoriz|bio|history|essay|notes?)\b/i.test(lower)) focusTypes.push('theory');
    if (focusTypes.length === 0) focusTypes.push('coding', 'math', 'theory');
  } else {
    if (/\b(coding|code|programming|software|dsa|python|java|javascript|c\+\+|dev)\b/i.test(lower)) focusTypes.push('coding');
    if (/\b(math|maths|mathematical|numerical|problem\s*solving|problems|calculus|algebra|physics\s+problems)\b/i.test(lower)) focusTypes.push('math');
    if (/\b(theor(?:y|etical|eticals)|reading|memoriz|biology|history|literature|notes?)\b/i.test(lower)) focusTypes.push('theory');
  }

  const isStudent = /\b(student|grade|class|school|college|university|b\.?tech|exam|studying)\b/i.test(lower);

  return {
    startMinutes,
    endMinutes,
    hasExplicitWindow,
    studyHours,
    grade,
    subjectCount,
    subjectNames,
    focusTypes,
    isStudent,
  };
}

export function getMissingScheduleQuestions(answers: ScheduleIntakeAnswers): string[] {
  const qs: string[] = [];
  if (!answers.studyHours) {
    qs.push('How many hours do you study?');
  }
  if (!answers.grade) {
    qs.push('Which grade are you studying?');
  }
  if (!answers.subjectCount) {
    qs.push('How many subjects are you studying? (Feel free to list their names.)');
  }
  if (answers.focusTypes.length === 0) {
    qs.push('Do you solve coding, mathematical problems, or theoreticals (or a mix)?');
  }
  return qs;
}

export function formatScheduleIntakeReply(answers: ScheduleIntakeAnswers, questions: string[]): string {
  const known: string[] = [];
  if (answers.hasExplicitWindow) {
    known.push(`${format12hFromMin(answers.startMinutes)} to ${format12hFromMin(answers.endMinutes)}`);
  }
  if (answers.studyHours) known.push(`${answers.studyHours} hrs/day`);
  if (answers.grade) known.push(answers.grade);
  if (answers.subjectCount) known.push(`${answers.subjectCount} subjects`);
  if (answers.focusTypes.length > 0) known.push(answers.focusTypes.join(', '));

  const intro =
    known.length > 0
      ? `Got it (${known.join(' · ')}). Before I build your daily study schedule, please tell me:`
      : "I'd love to build a tailored daily study schedule for you! Just answer these quick questions:";

  const bullets = questions.map((q) => `- ${q}`).join('\n');
  return `${intro}\n\n${bullets}\n\nYou can answer all at once in a single message (for example: "5 hours, 12th grade, 4 subjects, coding and math").`;
}

const FOCUS_META: Record<StudyFocus, { label: string; tip: string; blockMin: number }> = {
  coding: {
    label: 'Coding Practice',
    tip: 'Write code, solve algorithmic problems, and debug hands-on without looking at solutions.',
    blockMin: 75,
  },
  math: {
    label: 'Math Problem Solving',
    tip: 'Review key formulas for 10 min, then solve timed problem sets and check mistakes.',
    blockMin: 60,
  },
  theory: {
    label: 'Theory & Active Recall',
    tip: 'Read concepts, summarize key points in your own words, and finish with quick self-quiz recall.',
    blockMin: 50,
  },
};

const SUBJECT_FOCUS_HINT: Record<string, StudyFocus> = {
  math: 'math',
  mathematics: 'math',
  maths: 'math',
  physics: 'math',
  chemistry: 'math',
  accountancy: 'math',
  cs: 'coding',
  'computer science': 'coding',
  programming: 'coding',
  dsa: 'coding',
  python: 'coding',
  java: 'coding',
  javascript: 'coding',
  'c++': 'coding',
  dbms: 'coding',
  os: 'coding',
  networks: 'coding',
  ai: 'coding',
  ml: 'coding',
  english: 'theory',
  history: 'theory',
  geography: 'theory',
  biology: 'theory',
  economics: 'theory',
  tamil: 'theory',
  hindi: 'theory',
};

function pickFocusForSubject(subject: string, userFocuses: StudyFocus[], idx: number): StudyFocus {
  const hint = SUBJECT_FOCUS_HINT[subject.toLowerCase()];
  if (hint && userFocuses.includes(hint)) return hint;
  if (hint && hint === 'theory') return 'theory';
  return userFocuses[idx % userFocuses.length];
}

export function generateStudentDailyPlan(params: {
  answers: ScheduleIntakeAnswers;
  conversationId: string;
  messageId: string;
  nowIso: string;
}): { plan: Plan; summaryText: string } {
  const { answers, conversationId, messageId, nowIso } = params;
  const windowTotal = Math.max(60, answers.endMinutes - answers.startMinutes);
  const targetStudyMin = Math.min(windowTotal, Math.round((answers.studyHours ?? 5) * 60));
  const subjects = Array.from({ length: answers.subjectCount ?? 3 }, (_, idx) => {
    return answers.subjectNames[idx] || `Subject ${idx + 1}`;
  });
  const focuses: StudyFocus[] = answers.focusTypes.length > 0 ? answers.focusTypes : ['theory'];

  // Decide ideal study block duration (bounded cleanly to fit inside requested study time)
  const baseBlock = Math.round(
    focuses.reduce((sum, f) => sum + FOCUS_META[f].blockMin, 0) / focuses.length
  );
  const desiredCount = Math.max(subjects.length, Math.round(targetStudyMin / Math.max(40, Math.min(90, baseBlock))));
  const blockCount = Math.min(8, Math.max(1, desiredCount));
  const studyBlockMin = Math.max(30, Math.min(90, Math.floor(targetStudyMin / blockCount / 5) * 5 || 45));

  const breaksNeeded = Math.max(0, blockCount - 1);
  const remainingSlack = Math.max(0, windowTotal - studyBlockMin * blockCount);
  const includeLunch = answers.startMinutes <= 12 * 60 && answers.endMinutes >= 14 * 60 && remainingSlack >= 40;
  const lunchDuration = includeLunch ? Math.min(45, Math.max(30, Math.floor(remainingSlack * 0.45 / 5) * 5)) : 0;
  const shortBreakMin =
    breaksNeeded > 0
      ? Math.max(0, Math.min(20, Math.floor((remainingSlack - lunchDuration) / breaksNeeded / 5) * 5))
      : 0;

  const blocks: PlanBlock[] = [];
  let cursor = answers.startMinutes;
  let lunchAdded = false;

  for (let i = 0; i < blockCount; i += 1) {
    if (cursor >= answers.endMinutes) break;

    if (includeLunch && !lunchAdded && cursor >= 12 * 60 + 15 && cursor <= 13 * 60 + 45) {
      const actualLunch = Math.min(lunchDuration, answers.endMinutes - cursor);
      if (actualLunch >= 20) {
        blocks.push({
          id: createId('blk'),
          time: formatHHMM(cursor),
          duration: `${actualLunch}m`,
          title: 'Lunch Break & Recharge',
          notes: 'Step away from screens, hydrate, and rest your eyes.',
          done: false,
        });
        cursor += actualLunch;
        lunchAdded = true;
      }
    }

    const subj = subjects[i % subjects.length];
    const focus = pickFocusForSubject(subj, focuses, i);
    const meta = FOCUS_META[focus];
    const dur = Math.min(studyBlockMin, answers.endMinutes - cursor);
    if (dur < 15) break;

    blocks.push({
      id: createId('blk'),
      time: formatHHMM(cursor),
      duration: `${dur}m`,
      title: `${subj} — ${meta.label}`,
      notes: `${answers.grade ? `${answers.grade} · ` : ''}${meta.tip}`,
      done: false,
    });
    cursor += dur;

    const lunchUpNext = includeLunch && !lunchAdded && cursor >= 12 * 60 + 15 && cursor <= 13 * 60 + 45;
    if (i < blockCount - 1 && !lunchUpNext && shortBreakMin >= 5 && cursor + shortBreakMin <= answers.endMinutes - 20) {
      blocks.push({
        id: createId('blk'),
        time: formatHHMM(cursor),
        duration: `${shortBreakMin}m`,
        title: 'Short Break',
        notes: 'Stretch, drink water, and reset before the next session.',
        done: false,
      });
      cursor += shortBreakMin;
    }
  }

  // Add end-of-day quick recap if >= 20m remain
  const leftover = answers.endMinutes - cursor;
  if (leftover >= 20) {
    blocks.push({
      id: createId('blk'),
      time: formatHHMM(cursor),
      duration: `${Math.min(30, leftover)}m`,
      title: 'Daily Recap & Revision',
      notes: 'Note what you finished, mark hard problems/bugs to revisit tomorrow.',
      done: false,
    });
  }

  const windowLabel = `${format12hFromMin(answers.startMinutes)} – ${format12hFromMin(answers.endMinutes)}`;
  const focusLabel = focuses.map((f) => f === 'math' ? 'Math' : f === 'coding' ? 'Coding' : 'Theory').join(' + ');

  const plan: Plan = {
    id: createId('plan'),
    title: `Daily Study Schedule (${windowLabel})`,
    summary: `${answers.grade ?? 'Student'} · ${answers.studyHours ?? Math.round((studyBlockMin * blockCount) / 60)} hrs/day · ${subjects.length} subject${subjects.length === 1 ? '' : 's'} · ${focusLabel}`,
    scope: 'daily',
    dateLabel: 'Every day',
    blocks,
    reviewStatus: 'confirmed',
    conversationId,
    messageId,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const summaryText = `Your daily study schedule is ready and added to Daily Tasks!\n\n• Window: ${windowLabel}\n• Profile: ${answers.grade ?? 'Student'} · ${subjects.length} subject${subjects.length === 1 ? '' : 's'} · ${focusLabel}\n• Blocks: ${blocks.length} sessions (including breaks${includeLunch ? ' & lunch' : ''})\n\nOpen Daily Tasks anytime to check off each session or reset your checklist for a new day.`;

  return { plan, summaryText };
}

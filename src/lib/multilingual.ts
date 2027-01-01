import type { LanguageCode } from '../types/wakeel';

export interface LanguageDetection {
  language: LanguageCode;
  mixed: boolean;
  label: string;
}

export function detectLanguage(text: string): LanguageDetection {
  const hasTamil = /[\u0B80-\u0BFF]/.test(text);
  const hasHindi = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);

  if (hasTamil) return { language: 'ta', mixed: hasLatin, label: hasLatin ? 'Tamil + English' : 'Tamil' };
  if (hasHindi) return { language: 'hi', mixed: hasLatin, label: hasLatin ? 'Hindi + English' : 'Hindi' };

  const lower = text.toLowerCase();
  const taHits = (
    lower.match(/\b(naalai|naalaiku|indru|innaiku|kaalai|maalai|mani|venum|pannanum|seiyanum|pogalam)\b/g) ?? []
  ).length;
  const hiHits = (
    lower.match(/\b(kal|aaj|subah|shaam|baje|karna|chahiye|jaana|pehle|baad|mujhe|yaad|dilana)\b/g) ?? []
  ).length;

  if (taHits >= 1 && taHits >= hiHits) return { language: 'ta', mixed: true, label: 'Tanglish (TA/EN)' };
  if (hiHits >= 1) return { language: 'hi', mixed: true, label: 'Hinglish (HI/EN)' };
  return { language: 'en', mixed: false, label: 'English' };
}

export function detectOrderingCue(
  text: string
): { prerequisiteText: string; dependentText: string } | null {
  const beforeThat =
    /^(.+?)[,;.]?\s*(?:but\s+)?before\s+(?:that|this|doing that|going)[,:]?\s*(?:i\s+(?:have|need|must)\s+to\s+|we\s+need\s+to\s+)?(.+?)\.?$/i.exec(
      text.trim()
    );
  if (beforeThat) {
    return { dependentText: beforeThat[1].trim(), prerequisiteText: beforeThat[2].trim() };
  }
  const firstThen = /^first[,]?\s+(.+?)[,;.]?\s+(?:and\s+)?then\s+(.+?)\.?$/i.exec(text.trim());
  if (firstThen) {
    return { prerequisiteText: firstThen[1].trim(), dependentText: firstThen[2].trim() };
  }
  const afterClause = /^after\s+(.+?)[,;]\s*(.+?)\.?$/i.exec(text.trim());
  if (afterClause) {
    return { prerequisiteText: afterClause[1].trim(), dependentText: afterClause[2].trim() };
  }
  const hiBefore = /^(.+?)\s*से पहले\s*(.+?)$/.exec(text.trim());
  if (hiBefore) {
    return { dependentText: hiBefore[1].trim(), prerequisiteText: hiBefore[2].trim() };
  }
  const taBefore = /^(.+?)[,.]?\s*அதற்கு\s+முன்\s+(.+?)$/.exec(text.trim());
  if (taBefore) {
    return { dependentText: taBefore[1].trim(), prerequisiteText: taBefore[2].trim() };
  }
  return null;
}

export function extractMultilingualDate(text: string, timeHint?: string): string | undefined {
  const lower = text.toLowerCase();
  const toIso = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  };
  if (/\b(today|tonight|eod|indru|innaiku|aaj)\b/.test(lower) || /இன்று|आज/.test(text)) return toIso(0);
  if (/\b(tomorrow|tmrw|naalai|naalaiku|kal)\b/.test(lower) || /நாளை|कल/.test(text)) return toIso(1);
  if (/\bnext week\b/.test(lower) || /அடுத்த வாரம்|अगले हफ्ते|अगले सप्ताह/.test(text)) return toIso(7);
  const inDays = /\bin\s+(\d+)\s+days?\b/i.exec(lower);
  if (inDays) return toIso(Math.min(180, Number(inDays[1])));
  const iso = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
  if (iso) return iso[1];

  const days: Record<string, number> = {
    sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2,
    wednesday: 3, wed: 3, thursday: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
  };
  for (const [name, dayNum] of Object.entries(days)) {
    if (new RegExp(`\\b${name}\\b`, 'i').test(lower)) {
      const now = new Date();
      let diff = dayNum - now.getDay();
      if (diff === 0) {
        // If the requested weekday is today, keep today when the time hasn't passed yet!
        const parsedTime = timeHint ?? extractMultilingualTime(text);
        if (parsedTime) {
          const [hh, mm] = parsedTime.split(':').map(Number);
          const candidate = new Date(now);
          candidate.setHours(hh, mm, 0, 0);
          if (candidate.getTime() > now.getTime()) return toIso(0);
        }
        diff = 7;
      } else if (diff < 0) {
        diff += 7;
      }
      return toIso(diff);
    }
  }
  return undefined;
}

export function extractMultilingualTime(text: string): string | undefined {
  const lower = text.toLowerCase();
  // Matches "9:46 PM", "9 46 PM", "9.46 p.m.", "4:00 p.m.", "9 pm", "9 baje", etc.
  const explicit =
    /\b(?:at|by|in|on|for)?\s*(\d{1,2})(?:[:.\s]([0-5]\d))?\s*(a\.?m\.?|p\.?m\.?|baje|mani)(?=\b|\s|$|[.,;!?])/i.exec(
      lower
    );
  if (explicit) {
    let hour = Number(explicit[1]);
    const min = explicit[2] ?? '00';
    const rawUnit = explicit[3].toLowerCase().replace(/\./g, '');
    if (hour >= 1 && hour <= 12) {
      if (rawUnit === 'pm' && hour < 12) hour += 12;
      if (rawUnit === 'am' && hour === 12) hour = 0;
    } else if (hour > 23) {
      return undefined;
    }
    if ((rawUnit === 'baje' || rawUnit === 'mani') && hour >= 1 && hour <= 7 && /shaam|evening|maalai|மாலை|शाम/i.test(text)) {
      hour += 12;
    }
    if (hour >= 0 && hour <= 23) return `${String(hour).padStart(2, '0')}:${min}`;
  }
  const colon24 = /\b(?:at|by|on|for)?\s*([01]?\d|2[0-3]):([0-5]\d)\b/i.exec(lower);
  if (colon24) {
    return `${String(Number(colon24[1])).padStart(2, '0')}:${colon24[2]}`;
  }
  if (/\b(morning|kaalai|subah)\b/i.test(lower) || /காலை|सुबह/.test(text)) return '09:30';
  if (/\b(afternoon|madhiyam|dopahar)\b/i.test(lower) || /மதியம்|दोपहर/.test(text)) return '14:00';
  if (/\b(evening|maalai|shaam)\b/i.test(lower) || /மாலை|शाम/.test(text)) return '18:00';
  if (/\b(eod|end of day)\b/i.test(lower)) return '17:00';
  return undefined;
}

export function inferDateForTime(timeHHMM: string): string {
  const now = new Date();
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const candidate = new Date(now);
  candidate.setHours(hh, mm, 0, 0);
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  return `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(
    candidate.getDate()
  ).padStart(2, '0')}`;
}

/** Auto-resolve dueDate and dueTime from natural-language voice or text input. */
export function resolveAutoDueDateTime(text: string): { dueDate?: string; dueTime?: string; durationMinutes?: number } {
  const explicitTime = extractMultilingualTime(text);
  const explicitDate = extractMultilingualDate(text, explicitTime);
  const relative = !explicitDate && !explicitTime ? extractRelativeDue(text) : null;
  const dueTime = explicitTime ?? relative?.dueTime;
  const dueDate = explicitDate ?? relative?.dueDate ?? (explicitTime ? inferDateForTime(explicitTime) : undefined);
  return {
    dueDate,
    dueTime,
    durationMinutes: relative?.durationMinutes,
  };
}

/**
 * Automatic priority rule based on time remaining until deadline:
 * - less than 1 hour  -> high
 * - less than 5 hours -> medium
 * - 5 hours or more   -> low
 */
export function computePriorityFromDeadline(
  dueDate?: string,
  dueTime?: string,
  fallback: 'low' | 'medium' | 'high' = 'medium'
): 'low' | 'medium' | 'high' {
  if (!dueDate && !dueTime) return fallback;
  const resolvedDate = dueDate || (dueTime ? inferDateForTime(dueTime) : undefined);
  if (!resolvedDate) return fallback;
  const timePart = dueTime || '23:59';
  const targetMs = new Date(`${resolvedDate}T${timePart}:00`).getTime();
  if (Number.isNaN(targetMs)) return fallback;
  const diffHours = (targetMs - Date.now()) / 3_600_000;
  if (diffHours < 1) return 'high';
  if (diffHours < 5) return 'medium';
  return 'low';
}

export interface ParsedVoiceTask {
  rawTranscript: string;
  title: string;
  dueDate?: string;
  dueTime?: string;
  durationMinutes?: number;
  language: LanguageCode;
  languageLabel: string;
  missingTimeLimit: boolean;
  missingTitle: boolean;
}

export function extractRelativeDue(text: string): { dueDate: string; dueTime: string; durationMinutes: number } | null {
  const m = /\b(?:in|within|after|for)\s+(\d+(?:\.\d+)?)\s*(min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/i.exec(text);
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const isHour = /^h/i.test(m[2]);
  const minutes = Math.max(1, Math.min(1440, Math.round(isHour ? qty * 60 : qty)));
  const target = new Date(Date.now() + minutes * 60_000);
  const dueDate = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(
    target.getDate()
  ).padStart(2, '0')}`;
  const dueTime = `${String(target.getHours()).padStart(2, '0')}:${String(target.getMinutes()).padStart(2, '0')}`;
  return { dueDate, dueTime, durationMinutes: minutes };
}

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function detectWakeWord(transcript: string): { matched: boolean; remainder: string } {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  if (!clean) return { matched: false, remainder: '' };

  // Fast exact / phonetic / no-space regex covering English, Tamil, and Hindi STT variants
  const regex =
    /(?:\b(?:hey|hay|hi|he|ey|hello|ok|okay|yo|a)[,.\s-]*(?:shield|sheild|sheeld|seald|sheld|shiled|shields|shiel|shild|sheel|sheed|chield|chilled|sealed|seal|shell|shill|field|sield|seld|seeled|hield|shielded|sields)(?:'s)?\b|(?:ஹே|ஹாய்)\s*(?:ஷீல்ட்|ஷீல்டு|சீல்ட்)|(?:हे|हाय|अरे)\s*(?:शील्ड|शील|सील्ड))[,.:!?]?\s*/i;
  const match = regex.exec(clean);
  if (match) {
    return {
      matched: true,
      remainder: clean.slice(match.index + match[0].length).trim(),
    };
  }

  // Fallback fuzzy match: trigger word followed by any word within edit distance <= 2 of "shield"
  const pairRegex = /\b(?:hey|hay|hi|he|ey|hello|ok|okay|yo)[,.\s]+([a-z]{4,8})\b[,.:!?]?\s*/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pairRegex.exec(clean)) !== null) {
    const candidate = pm[1].toLowerCase();
    // Guard common unrelated words that happen to be close in length
    if (/^(siri|google|alexa|there|friend|buddy|guys|girls|today|please|listen|check|email|child)$/.test(candidate)) {
      continue;
    }
    if (editDistance(candidate, 'shield') <= 2) {
      return {
        matched: true,
        remainder: clean.slice(pm.index + pm[0].length).trim(),
      };
    }
  }

  return { matched: false, remainder: '' };
}

export function parseVoiceCorrection(
  text: string
): { title?: string; dueDate?: string; dueTime?: string; durationMinutes?: number } | null {
  const clean = text.trim();
  const rename = /^(?:change|rename|update)\s+(?:the\s+)?(?:task|title|name)(?:\s+to)?\s+(.+)$/i.exec(clean);
  if (rename?.[1]) {
    const t = rename[1].trim().replace(/[.,]+$/, '');
    return { title: t.charAt(0).toUpperCase() + t.slice(1) };
  }
  const timeEdit = /^(?:change|move|set|update)\s+(?:the\s+)?(?:time|date|deadline|duration|alarm)(?:\s+to)?\s+(.+)$/i.exec(clean);
  const makeIt = /^make\s+it\s+(.+)$/i.exec(clean);
  const target = timeEdit?.[1] ?? makeIt?.[1];
  if (target) {
    const t = extractMultilingualTime(target);
    const d = extractMultilingualDate(target, t);
    const dur = extractDurationMinutes(target);
    const rel = !d && !t ? extractRelativeDue(`in ${target}`) ?? extractRelativeDue(target) : null;
    if (d || t || dur || rel) {
      return {
        dueDate: d ?? rel?.dueDate,
        dueTime: t ?? rel?.dueTime,
        durationMinutes: dur ?? rel?.durationMinutes,
      };
    }
  }
  return null;
}

export function parseVoiceTask(raw: string): ParsedVoiceTask {
  const cleanedRaw = raw.replace(/\s+/g, ' ').trim();
  const detected = detectLanguage(cleanedRaw);
  const explicitTime = extractMultilingualTime(cleanedRaw);
  const explicitDate = extractMultilingualDate(cleanedRaw, explicitTime);
  const durationMinutes = extractDurationMinutes(cleanedRaw);
  const relative = !explicitDate && !explicitTime ? extractRelativeDue(cleanedRaw) : null;

  // If the user gave a specific clock time ("4:00 p.m.", "call Sanjay on 9:00 p.m.") without a date,
  // auto-pick today (if still upcoming) or tomorrow (if that time already passed today).
  const dueTime = explicitTime ?? relative?.dueTime;
  const dueDate = explicitDate ?? relative?.dueDate ?? (explicitTime ? inferDateForTime(explicitTime) : undefined);

  const isAlarmIntent = /\b(alarm|wake\s+me|alert\s+me|ring)\b/i.test(cleanedRaw);

  // Strip filler and trailing/inline time limit / duration phrases cleanly
  let title = cleanedRaw
    .replace(/^(?:please\s+)?(?:(?:remind\s+me|commander|reminder|remainder)\s+(?:to|about|for)\s+|wake\s+me(?:\s+up)?\s+(?:at|for|by|on)?\s*|alert\s+me\s+(?:at|for|by|on|to)?\s*|ring\s+(?:an?\s+alarm\s+)?(?:at|for|by|on)?\s*|set\s+(?:an?|the)\s+(?:task|alarm|reminder)\s+(?:to|for|at|on|by)\s+|set\s+(?:an?|the)\s+(?:task|alarm|reminder)\b\s*|add\s+(?:an?|the)\s+(?:task|alarm|reminder)\s+(?:to|for|at|on|by)\s+|create\s+(?:an?|the)\s+(?:task|alarm|reminder)\s+(?:to|for|at|on|by)\s+|i\s+need\s+to\s+|i\s+have\s+to\s+|i\s+want\s+to\s+|i\s+must\s+|we\s+need\s+to\s+|need\s+to\s+|have\s+to\s+)/i, '')
    .replace(/\b(?:in|on|by|at|for|before|due(?:\s+on)?)\s+(?:next\s+)?(?:today|tonight|tomorrow|tmrw|monday|mon|tuesday|tue|wednesday|wed|thursday|thu|friday|fri|saturday|sat|sunday|sun|next\s+week)\b(?:\s*(?:at|by|on|for)?\s*\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)?|\s*(?:morning|afternoon|evening|night|eod))?/gi, '')
    .replace(/\b(?:in|within|after|for)\s+\d+(?:\.\d+)?\s*(?:min|mins|minute|minutes|h|hr|hrs|hour|hours)\b/gi, '')
    .replace(/\b(?:at|by|on|for)\s*\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, '')
    .replace(/\b(?:at|by|on|for)\s*([01]?\d|2[0-3]):[0-5]\d\b/gi, '')
    .replace(/\b\d{1,2}(?:[:.\s][0-5]\d)?\s*(?:a\.?m\.?|p\.?m\.?|baje|mani)(?=\b|\s|$|[.,;!?])/gi, '')
    .replace(/\b([01]?\d|2[0-3]):[0-5]\d\b/g, '')
    .replace(/\b(?:today|tonight|tomorrow|naalai|kal|aaj|indru)\b/gi, '')
    .replace(/\b(?:morning|afternoon|evening|kaalai|maalai|subah|shaam)\b/gi, '')
    .replace(/நாளை|இன்று|காலை|மாலை|कल|आज|सुबह|शाम/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:on|at|by|for|in|to|and)\s+/i, '')
    .replace(/\s+(?:on|at|by|for|in|to)$/i, '')
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, '')
    .trim();

  if (!title && isAlarmIntent && dueTime) {
    title = 'Alarm';
  }
  if (title.length > 90) title = `${title.slice(0, 87).trimEnd()}...`;
  if (title) title = title.charAt(0).toUpperCase() + title.slice(1);

  return {
    rawTranscript: cleanedRaw,
    title,
    dueDate,
    dueTime,
    durationMinutes: durationMinutes ?? relative?.durationMinutes,
    language: detected.language,
    languageLabel: detected.label,
    missingTimeLimit: !dueDate || !dueTime,
    missingTitle: title.length < 3,
  };
}

export function extractDurationMinutes(text: string): number | undefined {
  const h = /\b(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(text);
  if (h) return Math.round(Number(h[1]) * 60);
  const m = /\b(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(text);
  if (m) return Number(m[1]);
  return undefined;
}

export function buildDraftMessage(params: {
  channel: 'email' | 'whatsapp' | 'followup' | 'appointment';
  language: LanguageCode;
  tone: 'professional' | 'friendly' | 'concise' | 'formal';
  lengthMode: 'short' | 'detailed';
  recipient: string;
  topic: string;
  dateHint?: string;
  senderName: string;
}): { subject?: string; body: string } {
  const { channel, language, tone, lengthMode, recipient, topic, dateHint, senderName } = params;
  const target =
    recipient.trim() || (language === 'ta' ? 'அன்புள்ளவர்' : language === 'hi' ? 'महोदय/महोदया' : 'there');
  const cleanTopic = topic.trim() || 'our upcoming follow-up';
  const whenLine = dateHint ? ` (${dateHint})` : '';

  if (language === 'ta') {
    const greeting = tone === 'formal' ? `மதிப்பிற்குரிய ${target},` : `வணக்கம் ${target},`;
    return {
      subject: channel === 'email' || channel === 'appointment' ? `குறிப்பு: ${cleanTopic}` : undefined,
      body:
        lengthMode === 'short'
          ? `${greeting}\n\n${cleanTopic}${whenLine} குறித்து ஒரு சிறிய நினைவூட்டல். வசதியான நேரத்தில் தெரிவிக்கவும்.\n\nநன்றி,\n${senderName}`
          : `${greeting}\n\nநலம் என நம்புகிறேன். ${cleanTopic}${whenLine} தொடர்பாக உங்களைத் தொடர்பு கொள்கிறேன். தேவையான விவரங்கள் அல்லது அடுத்த கட்ட நடவடிக்கைகளைப் பகிர்ந்தால் உதவியாக இருக்கும்.\n\nதங்கள் பதிலுக்குக் காத்திருக்கிறேன்.\n\nநன்றி,\n${senderName}`,
    };
  }

  if (language === 'hi') {
    const greeting = tone === 'formal' ? `आदरणीय ${target},` : `नमस्ते ${target},`;
    return {
      subject: channel === 'email' || channel === 'appointment' ? `अपडेट: ${cleanTopic}` : undefined,
      body:
        lengthMode === 'short'
          ? `${greeting}\n\n${cleanTopic}${whenLine} के संबंध में एक संक्षिप्त संदेश। कृपया अपनी सुविधा अनुसार पुष्टि करें।\n\nधन्यवाद,\n${senderName}`
          : `${greeting}\n\nआशा है आप सकुशल होंगे। मैं ${cleanTopic}${whenLine} के विषय में संपर्क कर रहा/रही हूँ। कृपया आवश्यक विवरण या अगला समय साझा करें ताकि हम इसे समय पर पूरा कर सकें।\n\nआपके उत्तर की प्रतीक्षा है।\n\nसादर,\n${senderName}`,
    };
  }

  const greeting =
    tone === 'friendly' ? `Hi ${target},` : tone === 'formal' ? `Dear ${target},` : `Hello ${target},`;
  const subject =
    channel === 'email'
      ? cleanTopic.charAt(0).toUpperCase() + cleanTopic.slice(1)
      : channel === 'appointment'
      ? `Appointment request: ${cleanTopic}`
      : undefined;

  if (channel === 'whatsapp') {
    return {
      body:
        lengthMode === 'short'
          ? `${greeting} Quick note on ${cleanTopic}${whenLine} — let me know when you have an update.`
          : `${greeting} Reaching out about ${cleanTopic}${whenLine}. Whenever convenient, could you confirm status or next steps so I can plan accordingly? Thanks — ${senderName}`,
    };
  }

  if (channel === 'appointment') {
    return {
      subject,
      body:
        lengthMode === 'short'
          ? `${greeting}\n\nCould we schedule a brief meeting regarding ${cleanTopic}${whenLine}? Please share a convenient time.\n\nBest,\n${senderName}`
          : `${greeting}\n\nI would like to arrange an appointment to discuss ${cleanTopic}${whenLine}.\n\nPlease share two or three time slots that work for you and I will confirm promptly.\n\nBest regards,\n${senderName}`,
    };
  }

  return {
    subject,
    body:
      lengthMode === 'short'
        ? `${greeting}\n\nFollowing up on ${cleanTopic}${whenLine}. Could you share a quick update or next steps?\n\nThanks,\n${senderName}`
        : `${greeting}\n\nI hope you are doing well. I am writing to follow up regarding ${cleanTopic}${whenLine}.\n\nPlease let me know if any additional details or documents are needed on my side so we can keep things moving smoothly.\n\nBest regards,\n${senderName}`,
  };
}

export function ttsLangTag(language: LanguageCode): string {
  if (language === 'ta') return 'ta-IN';
  if (language === 'hi') return 'hi-IN';
  return 'en-US';
}

export function speakText(text: string, language: LanguageCode): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 600));
    utterance.lang = ttsLangTag(language);
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

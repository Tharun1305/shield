import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, Mic, MicOff, RotateCcw, X } from 'lucide-react';
import type { Priority } from '../types/wakeel';
import { formatShortDate, formatTime12h, todayISO } from '../lib/date';
import {
  detectWakeWord,
  parseVoiceCorrection,
  parseVoiceTask,
  stopSpeaking,
} from '../lib/multilingual';
import { wakeelApi } from '../lib/api';
import { playConfirmChime, playPromptChime, playWakeChime } from '../lib/sound';
import { ShieldLogo } from './ShieldLogo';

export type HeyShieldStage =
  | 'idle'
  | 'listening_wake'
  | 'recording_command'
  | 'asking_task'
  | 'asking_duration'
  | 'confirming'
  | 'saved';

interface SpeechRecAlt {
  transcript: string;
}
interface SpeechRecResult {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecAlt;
}
interface SpeechRecEvent {
  resultIndex: number;
  results: ArrayLike<SpeechRecResult>;
}
interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onresult: ((e: SpeechRecEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}
type SpeechRecCtor = new () => SpeechRecLike;

const MIC_PREF_KEY = 'shield_mic_pref_v1';

interface HeyShieldControllerProps {
  enabled: boolean;
  manualTriggerTick: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN' | 'hi-IN';
  defaultPriority: Priority;
  defaultCategory: string;
  onEnabledChange: (enabled: boolean) => void;
  onSaveTask: (payload: {
    title: string;
    notes: string;
    dueDate: string;
    dueTime: string;
    durationMinutes?: number;
    priority: Priority;
    category: string;
    notifyOffsetMinutes: number;
    enableNotification: boolean;
  }) => void;
}

function getSpeechCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function speakAsync(text: string, lang: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = lang;
      utt.rate = 1.02;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        // Brief acoustic tail guard prevents the mic from hearing speaker echo
        window.setTimeout(resolve, 180);
      };
      utt.onend = finish;
      utt.onerror = finish;
      window.speechSynthesis.speak(utt);
      window.setTimeout(finish, 4800);
    } catch {
      resolve();
    }
  });
}

export function HeyShieldController({
  enabled,
  manualTriggerTick,
  voiceLanguage,
  defaultPriority,
  defaultCategory,
  onEnabledChange,
  onSaveTask,
}: HeyShieldControllerProps) {
  const [stage, setStage] = useState<HeyShieldStage>('idle');
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [promptMessage, setPromptMessage] = useState('');
  const [engineLabel, setEngineLabel] = useState<'API' | 'Local'>('Local');
  const [wakePreview, setWakePreview] = useState('');
  const [wakeActive, setWakeActive] = useState(false);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftTime, setDraftTime] = useState('');
  const [draftDuration, setDraftDuration] = useState<number | undefined>(undefined);
  const [draftRaw, setDraftRaw] = useState('');

  const recRef = useRef<SpeechRecLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const lastWakeMsRef = useRef(0);
  const finalTailRef = useRef('');
  const noSpeechRetriesRef = useRef(0);
  const isSecureMicOrigin =
    typeof window === 'undefined' ||
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

  const stageRef = useRef<HeyShieldStage>('idle');
  const enabledRef = useRef(enabled);
  const draftRef = useRef({
    title: '',
    date: '',
    time: '',
    duration: undefined as number | undefined,
    raw: '',
  });

  stageRef.current = stage;
  enabledRef.current = enabled;
  draftRef.current = {
    title: draftTitle,
    date: draftDate,
    time: draftTime,
    duration: draftDuration,
    raw: draftRaw,
  };

  const langTag = voiceLanguage === 'auto' ? 'en-US' : voiceLanguage;
  const hasSpeechApi = Boolean(getSpeechCtor());

  // NOTE: Do NOT open a second getUserMedia() mic stream while SpeechRecognition is active!
  // On Android Chrome & iOS Safari, a second audio stream steals/aborts SpeechRecognition.
  const isActivelyListening =
    stage === 'recording_command' ||
    stage === 'asking_task' ||
    stage === 'asking_duration' ||
    stage === 'confirming';

  const stopRecognizer = useCallback((immediate = true) => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recRef.current) {
      const old = recRef.current;
      recRef.current = null;
      old.onend = null;
      old.onerror = null;
      old.onresult = null;
      try {
        if (immediate && typeof old.abort === 'function') old.abort();
        else old.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const resetDraft = useCallback(() => {
    setDraftTitle('');
    setDraftDate('');
    setDraftTime('');
    setDraftDuration(undefined);
    setDraftRaw('');
    setLiveText('');
    setTypedInput('');
    setPromptMessage('');
    noSpeechRetriesRef.current = 0;
  }, []);

  const returnToWake = useCallback(() => {
    if (captureTimerRef.current) {
      window.clearTimeout(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    stopRecognizer(true);
    stopSpeaking();
    resetDraft();
    finalTailRef.current = '';
    setWakePreview('');
    setStage(enabledRef.current ? 'listening_wake' : 'idle');
  }, [resetDraft, stopRecognizer]);

  const finishAndSave = useCallback(
    async (spec: { title: string; date: string; time: string; duration?: number; raw: string }) => {
      if (captureTimerRef.current) {
        window.clearTimeout(captureTimerRef.current);
        captureTimerRef.current = null;
      }
      stopRecognizer();
      playConfirmChime();
      setStage('saved');
      setPromptMessage(
        `Saved "${spec.title}" · Alarm set for ${formatShortDate(spec.date)} at ${formatTime12h(spec.time)}.`
      );

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        try {
          await Notification.requestPermission();
        } catch {
          // ignore
        }
      }

      onSaveTask({
        title: spec.title,
        notes: spec.raw ? `Hey SHIELD voice command: "${spec.raw}"` : 'Created via Hey SHIELD.',
        dueDate: spec.date,
        dueTime: spec.time,
        durationMinutes: spec.duration,
        priority: defaultPriority,
        category: defaultCategory,
        notifyOffsetMinutes: 0,
        enableNotification: true,
      });

      await speakAsync(
        `Saved. ${spec.title}, alarm set for ${formatShortDate(spec.date)} at ${formatTime12h(spec.time)}.`,
        langTag
      );

      window.setTimeout(() => returnToWake(), 1400);
    },
    [defaultCategory, defaultPriority, langTag, onSaveTask, returnToWake, stopRecognizer]
  );

  const startCaptureRef = useRef<
    (mode: 'recording_command' | 'asking_task' | 'asking_duration' | 'confirming') => void
  >(() => undefined);

  const processSpokenUtterance = useCallback(
    async (text: string, mode: HeyShieldStage) => {
      const clean = text.trim();
      if (!clean) return;
      noSpeechRetriesRef.current = 0;

      // Prefer server /api/voice/parse API; seamlessly fall back to local parser if unreachable
      const apiRes = await wakeelApi.parseVoice({
        transcript: clean,
        stage: mode,
        draft: {
          title: draftRef.current.title || undefined,
          date: draftRef.current.date || undefined,
          time: draftRef.current.time || undefined,
          durationMinutes: draftRef.current.duration,
        },
      });

      if (apiRes.ok) {
        setEngineLabel('API');
        const data = apiRes.data;
        if (data.action === 'confirm') {
          const d = draftRef.current;
          if (d.title && d.date && d.time) {
            await finishAndSave({ title: d.title, date: d.date, time: d.time, duration: d.duration, raw: d.raw });
          }
          return;
        }
        if (data.action === 'cancel') {
          await speakAsync('Cancelled.', langTag);
          returnToWake();
          return;
        }
        if (data.action === 'update') {
          const nextTitle = data.title ?? draftRef.current.title;
          const nextDate = data.dueDate ?? draftRef.current.date;
          const nextTime = data.dueTime ?? draftRef.current.time;
          const nextDur = data.durationMinutes ?? draftRef.current.duration;
          setDraftTitle(nextTitle);
          setDraftDate(nextDate);
          setDraftTime(nextTime);
          setDraftDuration(nextDur);
          setLiveText('');
          setTypedInput('');
          playPromptChime();
          const msg = `Updated: ${nextTitle}, due ${formatShortDate(nextDate)} at ${formatTime12h(nextTime)}${
            nextDur ? ` (${nextDur} min)` : ''
          }. Say yes to save and set alarm.`;
          setStage('confirming');
          setPromptMessage(msg);
          await speakAsync(msg, langTag);
          if (stageRef.current === 'confirming') startCaptureRef.current('confirming');
          return;
        }

        const mergedRaw = draftRef.current.raw ? `${draftRef.current.raw} | ${clean}` : clean;
        setDraftTitle(data.title ?? '');
        setDraftDate(data.dueDate ?? '');
        setDraftTime(data.dueTime ?? '');
        setDraftDuration(data.durationMinutes);
        setDraftRaw(mergedRaw);
        setLiveText('');
        setTypedInput('');

        const nextStage = data.nextStage ?? 'confirming';
        const friendlyPrompt =
          nextStage === 'confirming' && data.title && data.dueDate && data.dueTime
            ? `Please verify: ${data.title}, due ${formatShortDate(data.dueDate)} at ${formatTime12h(data.dueTime)}${
                data.durationMinutes ? ` (${data.durationMinutes} min)` : ''
              }. Say yes to save, "change time to..." to edit, or cancel.`
            : data.promptMessage ?? 'Please share the missing details.';

        playPromptChime();
        setStage(nextStage);
        setPromptMessage(friendlyPrompt);
        await speakAsync(friendlyPrompt, langTag);
        if (stageRef.current === nextStage) startCaptureRef.current(nextStage);
        return;
      }

      // Transparent local fallback
      setEngineLabel('Local');
      if (mode === 'confirming') {
        if (/\b(yes|yeah|yep|confirm|save|okay|ok|sure|done|do it)\b/i.test(clean)) {
          const d = draftRef.current;
          if (d.title && d.date && d.time) {
            await finishAndSave({ title: d.title, date: d.date, time: d.time, duration: d.duration, raw: d.raw });
          }
          return;
        }
        if (/\b(no|cancel|stop|never mind|discard|abort)\b/i.test(clean)) {
          await speakAsync('Cancelled.', langTag);
          returnToWake();
          return;
        }
        const edit = parseVoiceCorrection(clean);
        if (edit) {
          const nextTitle = edit.title ?? draftRef.current.title;
          const nextDate = edit.dueDate ?? draftRef.current.date;
          const nextTime = edit.dueTime ?? draftRef.current.time;
          const nextDur = edit.durationMinutes ?? draftRef.current.duration;
          setDraftTitle(nextTitle);
          setDraftDate(nextDate);
          setDraftTime(nextTime);
          setDraftDuration(nextDur);
          setLiveText('');
          setTypedInput('');
          playPromptChime();
          const msg = `Updated: ${nextTitle}, due ${formatShortDate(nextDate)} at ${formatTime12h(nextTime)}. Say yes to save.`;
          setStage('confirming');
          setPromptMessage(msg);
          await speakAsync(msg, langTag);
          if (stageRef.current === 'confirming') startCaptureRef.current('confirming');
          return;
        }
      }

      const parsed = parseVoiceTask(clean);
      const mergedTitle =
        mode === 'asking_duration' && draftRef.current.title
          ? draftRef.current.title
          : parsed.title || draftRef.current.title;
      const mergedDate = parsed.dueDate ?? draftRef.current.date;
      const mergedTime = parsed.dueTime ?? draftRef.current.time;
      const mergedDuration = parsed.durationMinutes ?? draftRef.current.duration;
      const mergedRaw = draftRef.current.raw ? `${draftRef.current.raw} | ${clean}` : clean;

      setDraftTitle(mergedTitle);
      setDraftDate(mergedDate);
      setDraftTime(mergedTime);
      setDraftDuration(mergedDuration);
      setDraftRaw(mergedRaw);
      setLiveText('');
      setTypedInput('');

      if (!mergedTitle || mergedTitle.length < 3) {
        playPromptChime();
        const msg = 'I did not catch the task. Please tell me what you need to do.';
        setStage('asking_task');
        setPromptMessage(msg);
        await speakAsync(msg, langTag);
        if (stageRef.current === 'asking_task') startCaptureRef.current('asking_task');
        return;
      }

      if (!mergedDate || !mergedTime) {
        playPromptChime();
        const missing =
          !mergedDate && !mergedTime
            ? 'the time duration or deadline (for example, in 30 minutes, tomorrow 5 p.m., or Monday 9:00 p.m.)'
            : !mergedDate
            ? 'the date (today, tomorrow, or Monday)'
            : 'the exact time (for example, 9:00 p.m. or 30 minutes)';
        const msg = `Got "${mergedTitle}". Please tell me ${missing}.`;
        setStage('asking_duration');
        setPromptMessage(msg);
        await speakAsync(msg, langTag);
        if (stageRef.current === 'asking_duration') startCaptureRef.current('asking_duration');
        return;
      }

      playPromptChime();
      const verifyMsg = `Please verify: ${mergedTitle}, due ${formatShortDate(mergedDate)} at ${formatTime12h(mergedTime)}${
        mergedDuration ? ` (${mergedDuration} min)` : ''
      }. Say yes to save, "change time to..." to edit, or cancel.`;
      setStage('confirming');
      setPromptMessage(verifyMsg);
      await speakAsync(verifyMsg, langTag);
      if (stageRef.current === 'confirming') startCaptureRef.current('confirming');
    },
    [finishAndSave, langTag, returnToWake]
  );

  const startCapture = useCallback(
    (captureStage: 'recording_command' | 'asking_task' | 'asking_duration' | 'confirming') => {
      stopRecognizer();
      setMicError(null);
      setLiveText('');
      const Ctor = getSpeechCtor();
      if (!Ctor) {
        setMicError('SpeechRecognition is unavailable here. Type below to test the exact same Voice API flow.');
        return;
      }
      try {
        const rec = new Ctor();
        rec.continuous = false;
        rec.interimResults = true;
        rec.maxAlternatives = 3;
        rec.lang = langTag;
        let capturedFinal = '';
        let latestInterim = '';
        let processed = false;

        rec.onresult = (event) => {
          let interim = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const chunk = res[0]?.transcript ?? '';
            if (res.isFinal) capturedFinal += `${chunk} `;
            else interim += chunk;
          }
          latestInterim = interim.trim();
          const display = `${capturedFinal}${latestInterim}`.trim();
          setLiveText(display);
          if (capturedFinal.trim() && !processed) {
            processed = true;
            recRef.current = null;
            try {
              rec.stop();
            } catch {
              // ignore
            }
            void processSpokenUtterance(capturedFinal.trim(), captureStage);
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setMicError('Microphone permission denied in browser settings.');
            onEnabledChange(false);
            return;
          }
          if (ev.error === 'no-speech' && noSpeechRetriesRef.current < 2 && stageRef.current === captureStage) {
            noSpeechRetriesRef.current += 1;
            restartTimerRef.current = window.setTimeout(() => {
              if (stageRef.current === captureStage) startCapture(captureStage);
            }, 180);
          }
        };

        rec.onend = () => {
          if (!processed && recRef.current === rec) {
            recRef.current = null;
            const fallback = (capturedFinal || latestInterim).trim();
            if (fallback) {
              processed = true;
              void processSpokenUtterance(fallback, captureStage);
            }
          }
        };

        recRef.current = rec;
        rec.start();
      } catch {
        // Brief retry in case mobile hardware mic is still releasing from the wake loop
        restartTimerRef.current = window.setTimeout(() => {
          if (stageRef.current === captureStage && !recRef.current) {
            try {
              startCapture(captureStage);
            } catch {
              setMicError('Could not start voice recorder. Tap "Tap to speak again".');
            }
          }
        }, 160);
      }
    },
    [langTag, onEnabledChange, processSpokenUtterance, stopRecognizer]
  );

  startCaptureRef.current = startCapture;

  const activateWakeSession = useCallback(
    async (initialRemainder?: string) => {
      const now = Date.now();
      if (now - lastWakeMsRef.current < 900 && !initialRemainder) return;
      lastWakeMsRef.current = now;
      finalTailRef.current = '';
      setWakePreview('');
      setWakeActive(false);

      stopRecognizer(true);
      stopSpeaking();
      playWakeChime();
      resetDraft();
      setStage('recording_command');

      const trimmed = (initialRemainder ?? '').trim();
      if (trimmed.length >= 3) {
        setPromptMessage(`Heard: "${trimmed}"`);
        await processSpokenUtterance(trimmed, 'recording_command');
        return;
      }

      // Immediately open command capture (< 120ms) WITHOUT waiting for slow TTS playback!
      // Use dedicated captureTimerRef so the wake-loop useEffect cleanup CANNOT cancel it!
      if (captureTimerRef.current) window.clearTimeout(captureTimerRef.current);
      setPromptMessage('Listening — speak your task and time limit or duration.');
      captureTimerRef.current = window.setTimeout(() => {
        captureTimerRef.current = null;
        if (stageRef.current === 'recording_command') {
          startCapture('recording_command');
        }
      }, 110);
    },
    [processSpokenUtterance, resetDraft, startCapture, stopRecognizer]
  );

  // Ultra-responsive continuous wake-word engine (mobile & desktop)
  useEffect(() => {
    if (!enabled) {
      stopRecognizer(true);
      setWakeActive(false);
      setWakePreview('');
      if (stageRef.current === 'listening_wake') setStage('idle');
      return;
    }
    if (stage !== 'listening_wake') {
      setWakeActive(false);
      return;
    }
    if (!isSecureMicOrigin) {
      setMicError('Microphone access on mobile requires HTTPS (or localhost).');
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setMicError('Hands-free "Hey SHIELD" needs Chrome/Edge/Safari SpeechRecognition. Tap the mic anytime.');
      return;
    }

    let cancelled = false;

    const startWakeListener = () => {
      if (cancelled || !enabledRef.current || stageRef.current !== 'listening_wake' || recRef.current) return;
      try {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 3;
        rec.lang = langTag;

        rec.onresult = (event) => {
          if (cancelled || Date.now() - lastWakeMsRef.current < 1100) return;

          // Build clean candidate phrases across ALL top alternatives (mobile STT puts "Hey SHIELD" in alt[1]/alt[2] often!)
          let finalChunk = '';
          const interimAlts: string[] = ['', '', ''];
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (res.isFinal) {
              finalChunk += `${res[0]?.transcript ?? ''} `;
              // Also check every final alternative directly
              for (let a = 0; a < Math.min(3, res.length); a += 1) {
                const candidate = `${finalTailRef.current} ${res[a]?.transcript ?? ''}`.trim();
                const hit = detectWakeWord(candidate);
                if (hit.matched) {
                  cancelled = true;
                  lastWakeMsRef.current = 0; // allow instant activation inside activateWakeSession
                  finalTailRef.current = '';
                  recRef.current = null;
                  try {
                    if (typeof rec.abort === 'function') rec.abort();
                    else rec.stop();
                  } catch {
                    // ignore
                  }
                  void activateWakeSession(hit.remainder);
                  return;
                }
              }
            } else {
              for (let a = 0; a < Math.min(3, res.length); a += 1) {
                interimAlts[a] += `${res[a]?.transcript ?? ''} `;
              }
            }
          }

          if (finalChunk.trim()) {
            const mergedFinal = `${finalTailRef.current} ${finalChunk}`.trim();
            finalTailRef.current = mergedFinal.split(/\s+/).slice(-4).join(' ');
          }

          const preview = interimAlts[0].trim() || finalChunk.trim();
          if (preview) {
            setWakePreview(preview.split(/\s+/).slice(-6).join(' '));
          }

          for (let a = 0; a < 3; a += 1) {
            const altText = interimAlts[a].trim();
            if (!altText) continue;
            const combined = `${finalTailRef.current} ${altText}`.trim();
            const check = detectWakeWord(combined);
            if (check.matched) {
              cancelled = true;
              lastWakeMsRef.current = 0;
              finalTailRef.current = '';
              recRef.current = null;
              try {
                if (typeof rec.abort === 'function') rec.abort();
                else rec.stop();
              } catch {
                // ignore
              }
              void activateWakeSession(check.remainder);
              return;
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setWakeActive(false);
            setMicError('Microphone access blocked in browser site settings.');
            onEnabledChange(false);
            return;
          }
          // Transient mobile errors (no-speech, aborted, audio-capture, network) auto-recover quickly
          if (recRef.current === rec) recRef.current = null;
          if (!cancelled && enabledRef.current && stageRef.current === 'listening_wake') {
            restartTimerRef.current = window.setTimeout(startWakeListener, ev.error === 'network' ? 900 : 120);
          }
        };

        rec.onend = () => {
          if (recRef.current === rec) recRef.current = null;
          if (!cancelled && enabledRef.current && stageRef.current === 'listening_wake') {
            restartTimerRef.current = window.setTimeout(startWakeListener, 100);
          }
        };

        recRef.current = rec;
        rec.start();
        setWakeActive(true);
        setMicError(null);
      } catch {
        setWakeActive(false);
        restartTimerRef.current = window.setTimeout(startWakeListener, 350);
      }
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && !cancelled && enabledRef.current && stageRef.current === 'listening_wake') {
        if (!recRef.current) startWakeListener();
      }
    };

    // Watchdog guarantees continuous mobile wake listening recovers even if browser drops onend
    const watchdog = window.setInterval(() => {
      if (!cancelled && enabledRef.current && stageRef.current === 'listening_wake' && !recRef.current) {
        startWakeListener();
      }
    }, 5000);

    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    startWakeListener();

    return () => {
      cancelled = true;
      window.clearInterval(watchdog);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      setWakeActive(false);
      stopRecognizer(true);
    };
  }, [activateWakeSession, enabled, isSecureMicOrigin, langTag, onEnabledChange, stage, stopRecognizer]);

  useEffect(() => {
    if (enabled && stage === 'idle') setStage('listening_wake');
    if (!enabled && stage === 'listening_wake') setStage('idle');
  }, [enabled, stage]);

  const prevTickRef = useRef(manualTriggerTick);
  useEffect(() => {
    if (manualTriggerTick !== prevTickRef.current) {
      prevTickRef.current = manualTriggerTick;
      void activateWakeSession('');
    }
  }, [activateWakeSession, manualTriggerTick]);

  // Initial mic access check on entry
  useEffect(() => {
    const savedPref = (() => {
      try {
        return window.localStorage.getItem(MIC_PREF_KEY);
      } catch {
        return null;
      }
    })();
    const initCheck = async () => {
      if (savedPref === 'denied' || savedPref === 'dismissed') return;
      if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
        try {
          const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
          if (status.state === 'granted') {
            onEnabledChange(true);
            return;
          }
          if (status.state === 'prompt') setShowPermissionPrompt(true);
          return;
        } catch {
          // Permissions API unavailable
        }
      }
      if (!savedPref) setShowPermissionPrompt(true);
    };
    void initCheck();
  }, [onEnabledChange]);

  const handleAllowMic = async () => {
    setMicError(null);
    setShowPermissionPrompt(false);
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        stream.getTracks().forEach((track) => track.stop());
      }
      try {
        window.localStorage.setItem(MIC_PREF_KEY, 'granted');
      } catch {
        // ignore
      }
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
      }
      playWakeChime();
      onEnabledChange(true);
      setStage('listening_wake');
    } catch {
      setMicError('Microphone access was denied. Enable it in browser site settings to use "Hey SHIELD".');
      try {
        window.localStorage.setItem(MIC_PREF_KEY, 'denied');
      } catch {
        // ignore
      }
    }
  };

  const handleDismissPrompt = () => {
    setShowPermissionPrompt(false);
    try {
      window.localStorage.setItem(MIC_PREF_KEY, 'dismissed');
    } catch {
      // ignore
    }
  };

  const overlayVisible = isActivelyListening || stage === 'saved';

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    void processSpokenUtterance(typedInput.trim(), stage);
  };

  const canConfirm = Boolean(draftTitle.trim() && draftDate && draftTime);

  return (
    <>
      {showPermissionPrompt && !enabled && !overlayVisible && (
        <div
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-[calc(0.75rem+env(safe-area-inset-left,0px))] right-[calc(0.75rem+env(safe-area-inset-right,0px))] z-50 mx-auto flex max-w-lg flex-col gap-3 rounded-3xl border p-4 sm:left-auto sm:right-[calc(1.25rem+env(safe-area-inset-right,0px))] lg:bottom-5 lg:flex-row lg:items-center lg:justify-between animate-wakeel-in"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          role="dialog"
          aria-label="Enable Hey SHIELD microphone access"
        >
          <div className="flex items-start gap-3">
            <ShieldLogo size={26} className="mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Allow microphone for “Hey SHIELD”?
              </div>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Say “Hey SHIELD” anytime to record a task with its time limit and automatic alarm.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleDismissPrompt}
              className="min-h-[42px] rounded-xl border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              Not now
            </button>
            <button
              type="button"
              onClick={() => void handleAllowMic()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
              style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
            >
              <Mic className="h-3.5 w-3.5" />
              Allow
            </button>
          </div>
        </div>
      )}

      {enabled && stage === 'listening_wake' && !overlayVisible && !micError && (
        <div
          className="fixed bottom-[calc(76px+env(safe-area-inset-bottom,0px))] left-[calc(0.75rem+env(safe-area-inset-left,0px))] z-40 flex max-w-[calc(100vw-92px)] items-center gap-2 rounded-full border py-1.5 pl-3 pr-1.5 text-[11.5px] lg:bottom-5 lg:left-auto lg:right-[calc(5.5rem+env(safe-area-inset-right,0px))] lg:max-w-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
          role="status"
          aria-live="polite"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full typing-dot"
            style={{ backgroundColor: wakeActive ? 'var(--accent)' : 'var(--text-muted)' }}
          />
          <button
            type="button"
            onClick={() => void activateWakeSession('')}
            className="min-w-0 truncate text-left font-medium"
          >
            {wakePreview ? `“${wakePreview}”` : wakeActive ? 'Listening · “Hey SHIELD”' : 'Starting mic…'}
          </button>
          <button
            type="button"
            onClick={() => onEnabledChange(false)}
            aria-label="Pause Hey SHIELD listening"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {micError && !overlayVisible && (
        <div
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-1/2 z-50 flex max-w-[min(420px,calc(100vw-24px))] -translate-x-1/2 items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs lg:bottom-5"
          style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
        >
          <MicOff className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0">{micError}</span>
          <button
            type="button"
            onClick={() => setMicError(null)}
            aria-label="Close message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {overlayVisible && (
        <div
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-1/2 z-50 max-h-[80dvh] w-[min(460px,calc(100vw-24px))] -translate-x-1/2 overflow-y-auto rounded-3xl border p-4 animate-wakeel-in lg:bottom-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent)' }}
          role="dialog"
          aria-live="polite"
          aria-label="Hey SHIELD voice assistant"
        >
          {/* Header with live Siri-style monochrome audio level bars */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldLogo size={24} />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold tracking-wide" style={{ color: 'var(--text-primary)' }}>
                    Hey SHIELD
                  </span>
                  <span
                    className="rounded border px-1 py-0.5 text-[9px] font-medium"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                  >
                    {engineLabel}
                  </span>
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  {stage === 'recording_command' && 'Listening for task & duration…'}
                  {stage === 'asking_task' && 'Missing task — listening…'}
                  {stage === 'asking_duration' && 'Missing time limit — listening…'}
                  {stage === 'confirming' && 'Verify — say yes or edit'}
                  {stage === 'saved' && 'Saved & alarm scheduled'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isActivelyListening && (
                <div className="flex h-5 items-center gap-[3px]" aria-hidden="true">
                  {[0, 0.15, 0.3, 0.45, 0.2].map((delay, idx) => (
                    <span
                      key={idx}
                      className="typing-dot w-[3px] rounded-full"
                      style={{
                        height: idx === 2 ? '18px' : idx === 1 || idx === 3 ? '14px' : '9px',
                        backgroundColor: 'var(--accent)',
                        animationDelay: `${delay}s`,
                      }}
                    />
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={returnToWake}
                aria-label="Close voice assistant"
                className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {promptMessage && (
            <p className="mt-3 text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
              {promptMessage}
            </p>
          )}

          {liveText && stage !== 'saved' && (
            <div
              className="mt-2.5 rounded-lg border px-3 py-2 text-xs"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              “{liveText}”
            </div>
          )}

          {stage === 'confirming' && (
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Task requirement"
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-base outline-none focus:border-[var(--border-strong)] sm:text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <input
                  type="date"
                  min={todayISO()}
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
                <input
                  type="time"
                  value={draftTime}
                  onChange={(e) => setDraftTime(e.target.value)}
                  className="min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Duration (min)"
                  value={draftDuration ?? ''}
                  onChange={(e) => setDraftDuration(e.target.value ? Number(e.target.value) : undefined)}
                  className="col-span-2 min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none sm:col-span-1"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <Bell className="h-3 w-3" />
                  Alarm &amp; notification ON
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void activateWakeSession('')}
                    className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Retry
                  </button>
                  <button
                    type="button"
                    disabled={!canConfirm}
                    onClick={() =>
                      void finishAndSave({
                        title: draftTitle.trim(),
                        date: draftDate,
                        time: draftTime,
                        duration: draftDuration,
                        raw: draftRaw,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                    style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Confirm &amp; save
                  </button>
                </div>
              </div>
            </div>
          )}

          {isActivelyListening && (
            <form onSubmit={handleTypedSubmit} className="mt-3 space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={typedInput}
                  onChange={(e) => setTypedInput(e.target.value)}
                  placeholder={
                    stage === 'confirming'
                      ? 'Say/type "yes", "change time to 8:30 p.m.", or "cancel"'
                      : stage === 'asking_duration'
                      ? 'Say/type time (e.g., Monday 9:00 p.m. or in 30 minutes)'
                      : 'Or type what you would say…'
                  }
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border px-3 py-2 text-base outline-none focus:border-[var(--border-strong)] sm:text-xs"
                  style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                />
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl px-4 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                >
                  Send
                </button>
              </div>
              {!hasSpeechApi && (
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  SpeechRecognition needs Chrome/Edge for live audio. Voice API parsing works right here via text.
                </p>
              )}
              {hasSpeechApi && (
                <button
                  type="button"
                  onClick={() => startCapture(stage as 'recording_command' | 'asking_task' | 'asking_duration' | 'confirming')}
                  className="inline-flex items-center gap-1 text-[11px] hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <Mic className="h-3 w-3" />
                  Tap to speak again
                </button>
              )}
            </form>
          )}
        </div>
      )}
    </>
  );
}

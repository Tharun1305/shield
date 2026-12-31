import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bell,
  Check,
  Edit3,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { NavPage, Plan, Priority, Reminder, TaskDependency, TaskItem } from '../types/wakeel';
import { createId, formatShortDate, formatTime12h, todayISO } from '../lib/date';
import {
  detectWakeWord,
  parseVoiceCorrection,
  parseVoiceTask,
  stopSpeaking,
} from '../lib/multilingual';
import { wakeelApi } from '../lib/api';
import { playConfirmChime, playPromptChime, playWakeChime } from '../lib/sound';
import {
  classifyVoiceIntent,
  getWakeGreeting,
  speakFriendly,
  summarizeAgentReplyForSpeech,
  type VoiceAgentExecutionResult,
  type VoiceExchange,
} from '../lib/voiceAgent';
import { ShieldLogo } from './ShieldLogo';

export type HeyShieldStage =
  | 'idle'
  | 'listening_wake'
  | 'speaking_wake'
  | 'listening_command'
  | 'thinking'
  | 'speaking_reply'
  | 'asking_task'
  | 'asking_duration'
  | 'confirming'
  | 'listening_followup'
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
const VOICE_REPLIES_KEY = 'shield_voice_replies_v1';
const FOLLOWUP_PREF_KEY = 'shield_voice_followup_v1';

const QUICK_SUGGESTIONS = [
  "What's due today?",
  'Plan my day',
  'Remind me in 30 minutes',
  'Open my tasks',
];

interface HeyShieldControllerProps {
  enabled: boolean;
  manualTriggerTick: number;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN' | 'hi-IN';
  defaultPriority: Priority;
  defaultCategory: string;
  userName?: string;
  tasks?: TaskItem[];
  reminders?: Reminder[];
  plans?: Plan[];
  dependencies?: TaskDependency[];
  onEnabledChange: (enabled: boolean) => void;
  onNavigate?: (page: NavPage) => void;
  onCompleteTask?: (taskId: string) => void;
  onDeleteTask?: (taskId: string) => void;
  onRunAgentPrompt?: (prompt: string) => Promise<VoiceAgentExecutionResult>;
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
  }) => string | void;
}

function getSpeechCtor(): SpeechRecCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function HeyShieldController({
  enabled,
  manualTriggerTick,
  voiceLanguage,
  defaultPriority,
  defaultCategory,
  userName,
  tasks = [],
  reminders = [],
  plans = [],
  dependencies = [],
  onEnabledChange,
  onNavigate,
  onCompleteTask,
  onDeleteTask,
  onRunAgentPrompt,
  onSaveTask,
}: HeyShieldControllerProps) {
  const [stage, setStage] = useState<HeyShieldStage>('idle');
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [liveText, setLiveText] = useState('');
  const [typedInput, setTypedInput] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [wakePreview, setWakePreview] = useState('');
  const [wakeActive, setWakeActive] = useState(false);
  const [exchanges, setExchanges] = useState<VoiceExchange[]>([]);
  const [lastAction, setLastAction] = useState<{ label: string; page: NavPage } | null>(null);
  const [lastSavedTaskId, setLastSavedTaskId] = useState<string | null>(null);
  const [voiceRepliesOn, setVoiceRepliesOn] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(VOICE_REPLIES_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [followUpOn, setFollowUpOn] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(FOLLOWUP_PREF_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Task/alarm draft state (used when asking missing time limit or editing a saved task)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftTime, setDraftTime] = useState('');
  const [draftDuration, setDraftDuration] = useState<number | undefined>(undefined);
  const [draftRaw, setDraftRaw] = useState('');

  const recRef = useRef<SpeechRecLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const idleFollowupTimerRef = useRef<number | null>(null);
  const sessionTokenRef = useRef(0);
  const lastWakeMsRef = useRef(0);
  const finalTailRef = useRef('');
  const noSpeechRetriesRef = useRef(0);
  const transcriptAccumRef = useRef('');
  const transcriptFinalRef = useRef('');
  const captureSubmittedRef = useRef(false);

  const isSecureMicOrigin =
    typeof window === 'undefined' ||
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';

  const stageRef = useRef<HeyShieldStage>('idle');
  const enabledRef = useRef(enabled);
  const voiceRepliesRef = useRef(voiceRepliesOn);
  const followUpRef = useRef(followUpOn);
  const tasksRef = useRef(tasks);
  const remindersRef = useRef(reminders);
  const plansRef = useRef(plans);
  const depsRef = useRef(dependencies);
  const draftRef = useRef({
    title: '',
    date: '',
    time: '',
    duration: undefined as number | undefined,
    raw: '',
  });

  stageRef.current = stage;
  enabledRef.current = enabled;
  voiceRepliesRef.current = voiceRepliesOn;
  followUpRef.current = followUpOn;
  tasksRef.current = tasks;
  remindersRef.current = reminders;
  plansRef.current = plans;
  depsRef.current = dependencies;
  draftRef.current = {
    title: draftTitle,
    date: draftDate,
    time: draftTime,
    duration: draftDuration,
    raw: draftRaw,
  };

  const langTag = voiceLanguage === 'auto' ? 'en-US' : voiceLanguage;
  const hasSpeechApi = Boolean(getSpeechCtor());

  const isCaptureStage =
    stage === 'listening_command' ||
    stage === 'asking_task' ||
    stage === 'asking_duration' ||
    stage === 'confirming' ||
    stage === 'listening_followup';

  const overlayVisible =
    stage !== 'idle' && stage !== 'listening_wake';

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (captureTimerRef.current) {
      window.clearTimeout(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (idleFollowupTimerRef.current) {
      window.clearTimeout(idleFollowupTimerRef.current);
      idleFollowupTimerRef.current = null;
    }
  }, []);

  const stopRecognizer = useCallback((immediate = true) => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (silenceTimerRef.current) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (idleFollowupTimerRef.current) {
      window.clearTimeout(idleFollowupTimerRef.current);
      idleFollowupTimerRef.current = null;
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
    transcriptAccumRef.current = '';
    transcriptFinalRef.current = '';
    captureSubmittedRef.current = false;
    noSpeechRetriesRef.current = 0;
  }, []);

  const pushExchange = useCallback(
    (role: 'user' | 'shield', text: string, action?: { label: string; page: NavPage }) => {
      if (!text.trim()) return;
      setExchanges((prev) => [
        ...prev.slice(-5),
        {
          id: createId('vex'),
          role,
          text: text.trim(),
          timestamp: Date.now(),
          actionLabel: action?.label,
          actionPage: action?.page,
        },
      ]);
    },
    []
  );

  const returnToWake = useCallback(() => {
    sessionTokenRef.current += 1;
    clearTimers();
    stopRecognizer(true);
    stopSpeaking();
    resetDraft();
    setStatusMessage('');
    setLastAction(null);
    setLastSavedTaskId(null);
    setWakePreview('');
    finalTailRef.current = '';
    setStage(enabledRef.current ? 'listening_wake' : 'idle');
  }, [clearTimers, resetDraft, stopRecognizer]);

  const startCaptureRef = useRef<
    (
      mode:
        | 'listening_command'
        | 'asking_task'
        | 'asking_duration'
        | 'confirming'
        | 'listening_followup'
    ) => void
  >(() => undefined);

  const speakAndThen = useCallback(
    async (
      reply: string,
      token: number,
      opts?: {
        nextStage?:
          | 'listening_command'
          | 'asking_task'
          | 'asking_duration'
          | 'confirming'
          | 'listening_followup'
          | 'standby';
        action?: { label: string; page: NavPage } | null;
        customLang?: string;
        showAsExchange?: boolean;
      }
    ) => {
      if (token !== sessionTokenRef.current) return;
      stopRecognizer(true);
      setStatusMessage(reply);
      if (opts?.action !== undefined) setLastAction(opts.action);
      if (opts?.showAsExchange !== false) {
        pushExchange('shield', reply, opts?.action ?? undefined);
      }

      setStage('speaking_reply');
      if (voiceRepliesRef.current) {
        await speakFriendly(reply, opts?.customLang ?? langTag);
      } else {
        // Give user a calm moment to read the reply when muted
        await new Promise((r) => window.setTimeout(r, 900));
      }

      if (token !== sessionTokenRef.current) return;

      const next = opts?.nextStage ?? 'listening_followup';
      if (next === 'standby') {
        returnToWake();
        return;
      }

      if (next === 'listening_followup' && !followUpRef.current) {
        // Keep card visible briefly so user can read/tap actions, then gently go back to wake listening
        idleFollowupTimerRef.current = window.setTimeout(() => {
          if (token === sessionTokenRef.current) returnToWake();
        }, 4200);
        return;
      }

      setStage(next);
      captureTimerRef.current = window.setTimeout(() => {
        captureTimerRef.current = null;
        if (token === sessionTokenRef.current && stageRef.current === next) {
          startCaptureRef.current(next);
        }
      }, 120);
    },
    [langTag, pushExchange, returnToWake, stopRecognizer]
  );

  const finishAndSaveTask = useCallback(
    async (
      spec: { title: string; date: string; time: string; duration?: number; raw: string },
      token: number
    ) => {
      if (token !== sessionTokenRef.current) return;
      clearTimers();
      stopRecognizer(true);
      playConfirmChime();

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        try {
          void Notification.requestPermission();
        } catch {
          // ignore
        }
      }

      const savedId = onSaveTask({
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

      if (typeof savedId === 'string') setLastSavedTaskId(savedId);

      setDraftTitle(spec.title);
      setDraftDate(spec.date);
      setDraftTime(spec.time);
      setDraftDuration(spec.duration);
      setDraftRaw(spec.raw);

      const reply = `All set! I saved "${spec.title}" for ${formatShortDate(spec.date)} at ${formatTime12h(spec.time)}${
        spec.duration ? ` (${spec.duration} min)` : ''
      } and set an alarm for you.`;
      setStage('saved');
      setStatusMessage(reply);
      setLastAction({ label: 'View tasks', page: 'tasks' });
      pushExchange('shield', reply, { label: 'View tasks', page: 'tasks' });

      if (voiceRepliesRef.current) {
        await speakFriendly(reply, langTag);
      } else {
        await new Promise((r) => window.setTimeout(r, 1200));
      }

      if (token !== sessionTokenRef.current) return;

      if (followUpRef.current) {
        setStage('listening_followup');
        captureTimerRef.current = window.setTimeout(() => {
          captureTimerRef.current = null;
          if (token === sessionTokenRef.current && stageRef.current === 'listening_followup') {
            startCaptureRef.current('listening_followup');
          }
        }, 160);
      } else {
        idleFollowupTimerRef.current = window.setTimeout(() => {
          if (token === sessionTokenRef.current) returnToWake();
        }, 3500);
      }
    },
    [
      clearTimers,
      defaultCategory,
      defaultPriority,
      langTag,
      onSaveTask,
      pushExchange,
      returnToWake,
      stopRecognizer,
    ]
  );

  const handleTaskSchedulingFlow = useCallback(
    async (clean: string, mode: HeyShieldStage, token: number) => {
      if (token !== sessionTokenRef.current) return;
      const apiRes = await wakeelApi.parseVoice({
        transcript: clean,
        stage: mode === 'listening_command' || mode === 'listening_followup' ? 'recording_command' : mode,
        draft: {
          title: draftRef.current.title || undefined,
          date: draftRef.current.date || undefined,
          time: draftRef.current.time || undefined,
          durationMinutes: draftRef.current.duration,
        },
      });
      if (token !== sessionTokenRef.current) return;

      if (apiRes.ok) {
        const data = apiRes.data;
        if (data.action === 'confirm') {
          const d = draftRef.current;
          if (d.title && d.date && d.time) {
            await finishAndSaveTask(
              { title: d.title, date: d.date, time: d.time, duration: d.duration, raw: d.raw },
              token
            );
          }
          return;
        }
        if (data.action === 'cancel') {
          await speakAndThen('Cancelled! Just let me know if you need anything else.', token, {
            nextStage: 'standby',
          });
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
          const msg = `Updated! "${nextTitle}" is now set for ${formatShortDate(nextDate)} at ${formatTime12h(nextTime)}. Say yes to save, or tell me another change.`;
          await speakAndThen(msg, token, { nextStage: 'confirming' });
          return;
        }

        const mergedRaw = draftRef.current.raw ? `${draftRef.current.raw} | ${clean}` : clean;
        const mergedTitle = data.title ?? draftRef.current.title;
        const mergedDate = data.dueDate ?? draftRef.current.date;
        const mergedTime = data.dueTime ?? draftRef.current.time;
        const mergedDur = data.durationMinutes ?? draftRef.current.duration;
        setDraftTitle(mergedTitle);
        setDraftDate(mergedDate);
        setDraftTime(mergedTime);
        setDraftDuration(mergedDur);
        setDraftRaw(mergedRaw);
        setLiveText('');
        setTypedInput('');

        if (mergedTitle && mergedTitle.length >= 3 && mergedDate && mergedTime) {
          // User gave us everything — do the task for them immediately!
          await finishAndSaveTask(
            { title: mergedTitle, date: mergedDate, time: mergedTime, duration: mergedDur, raw: mergedRaw },
            token
          );
          return;
        }

        const nextStage = data.nextStage === 'asking_task' ? 'asking_task' : 'asking_duration';
        const friendlyAsk =
          nextStage === 'asking_task'
            ? "I didn't quite catch the task name. What would you like me to remind you about?"
            : `Got it — "${mergedTitle}". When should I set the deadline or alarm? For example, in 30 minutes or tomorrow at 5 p.m.`;
        playPromptChime();
        await speakAndThen(friendlyAsk, token, { nextStage });
        return;
      }

      // Local deterministic fallback (works offline or without backend!)
      if (mode === 'confirming') {
        if (/\b(yes|yeah|yep|confirm|save|okay|ok|sure|done|do it)\b/i.test(clean)) {
          const d = draftRef.current;
          if (d.title && d.date && d.time) {
            await finishAndSaveTask(
              { title: d.title, date: d.date, time: d.time, duration: d.duration, raw: d.raw },
              token
            );
          }
          return;
        }
        if (/\b(no|cancel|stop|never mind|discard|abort)\b/i.test(clean)) {
          await speakAndThen('No problem, I discarded that draft.', token, { nextStage: 'standby' });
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
          await speakAndThen(
            `Updated: "${nextTitle}" for ${formatShortDate(nextDate)} at ${formatTime12h(nextTime)}. Say yes to save!`,
            token,
            { nextStage: 'confirming' }
          );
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
      const mergedDur = parsed.durationMinutes ?? draftRef.current.duration;
      const mergedRaw = draftRef.current.raw ? `${draftRef.current.raw} | ${clean}` : clean;

      setDraftTitle(mergedTitle);
      setDraftDate(mergedDate);
      setDraftTime(mergedTime);
      setDraftDuration(mergedDur);
      setDraftRaw(mergedRaw);
      setLiveText('');
      setTypedInput('');

      if (!mergedTitle || mergedTitle.length < 3) {
        playPromptChime();
        await speakAndThen(
          "I didn't quite catch the task. Tell me what you'd like me to do.",
          token,
          { nextStage: 'asking_task' }
        );
        return;
      }

      if (!mergedDate || !mergedTime) {
        playPromptChime();
        const missing =
          !mergedDate && !mergedTime
            ? 'when it should be done — like in 30 minutes, tomorrow at 5 p.m., or Monday at 9 a.m.'
            : !mergedDate
            ? 'which date — like today, tomorrow, or Monday'
            : 'what time — like 5 p.m. or in 30 minutes';
        await speakAndThen(`Got "${mergedTitle}". Just tell me ${missing}.`, token, {
          nextStage: 'asking_duration',
        });
        return;
      }

      await finishAndSaveTask(
        { title: mergedTitle, date: mergedDate, time: mergedTime, duration: mergedDur, raw: mergedRaw },
        token
      );
    },
    [finishAndSaveTask, speakAndThen]
  );

  const processUtterance = useCallback(
    async (text: string, mode: HeyShieldStage) => {
      const clean = text.trim();
      if (!clean) return;

      const token = ++sessionTokenRef.current;
      clearTimers();
      stopRecognizer(true);
      setLiveText('');
      setTypedInput('');
      transcriptAccumRef.current = '';
      transcriptFinalRef.current = '';
      captureSubmittedRef.current = false;
      noSpeechRetriesRef.current = 0;

      pushExchange('user', clean);
      setLastSavedTaskId(null);

      // Mid-task slot filling or confirmation stays directly in the scheduling loop
      if (mode === 'asking_task' || mode === 'asking_duration' || mode === 'confirming') {
        if (/^(cancel|stop|never ?mind|abort|forget it)[.!]?$/i.test(clean)) {
          await speakAndThen('Cancelled! Say Hey Shield whenever you need me.', token, {
            nextStage: 'standby',
          });
          return;
        }
        setStage('thinking');
        setStatusMessage('Updating your task…');
        await handleTaskSchedulingFlow(clean, mode, token);
        return;
      }

      // Classify natural conversation, quick actions, scheduling, or full agent execution
      const intent = classifyVoiceIntent({
        text: clean,
        langTag,
        userName,
        isFollowUp: mode === 'listening_followup',
        tasks: tasksRef.current,
        reminders: remindersRef.current,
        plans: plansRef.current,
        dependencies: depsRef.current,
      });

      if (intent.kind === 'stop' || intent.kind === 'goodbye') {
        await speakAndThen(intent.reply ?? 'Talk soon!', token, {
          nextStage: 'standby',
          action: null,
        });
        return;
      }

      if (
        intent.kind === 'greeting' ||
        intent.kind === 'smalltalk' ||
        intent.kind === 'thanks' ||
        intent.kind === 'status_summary' ||
        intent.kind === 'reminder_summary' ||
        intent.kind === 'plan_summary'
      ) {
        playPromptChime();
        await speakAndThen(intent.reply ?? "I'm here to help!", token, {
          nextStage: intent.keepListening ? 'listening_followup' : 'standby',
          action:
            intent.actionLabel && intent.actionPage
              ? { label: intent.actionLabel, page: intent.actionPage }
              : null,
        });
        return;
      }

      if (intent.kind === 'navigate' && intent.targetPage) {
        playConfirmChime();
        onNavigate?.(intent.targetPage);
        await speakAndThen(intent.reply ?? `Opening ${intent.targetPageLabel}.`, token, {
          nextStage: 'listening_followup',
          action: { label: `Opened ${intent.targetPageLabel}`, page: intent.targetPage },
        });
        return;
      }

      if (intent.kind === 'complete_task' && intent.taskToComplete) {
        playConfirmChime();
        onCompleteTask?.(intent.taskToComplete.id);
        await speakAndThen(
          intent.reply ?? `Marked "${intent.taskToComplete.title}" done!`,
          token,
          {
            nextStage: 'listening_followup',
            action: { label: 'View tasks', page: 'tasks' },
          }
        );
        return;
      }

      if (intent.kind === 'schedule_task') {
        setStage('thinking');
        setStatusMessage('Setting that up for you…');
        await handleTaskSchedulingFlow(clean, mode, token);
        return;
      }

      // Full multi-agent execution for planning, drafting, complex goals, and open requests
      setStage('thinking');
      setStatusMessage('Shield is working on your request…');
      if (onRunAgentPrompt) {
        try {
          const result = await onRunAgentPrompt(clean);
          if (token !== sessionTokenRef.current) return;
          playConfirmChime();
          const spoken = summarizeAgentReplyForSpeech(result);
          const customLang =
            result.detectedLanguage === 'ta'
              ? 'ta-IN'
              : result.detectedLanguage === 'hi'
              ? 'hi-IN'
              : langTag;
          await speakAndThen(spoken, token, {
            nextStage: 'listening_followup',
            action: { label: 'Open in Chat', page: 'chat' },
            customLang,
          });
          return;
        } catch {
          // Fall back softly to friendly message
        }
      }

      await speakAndThen(
        "I heard you, and I'm ready to help. You can ask me to add a task, check what's due today, plan your day, or open any page.",
        token,
        { nextStage: 'listening_followup' }
      );
    },
    [
      clearTimers,
      handleTaskSchedulingFlow,
      langTag,
      onCompleteTask,
      onNavigate,
      onRunAgentPrompt,
      pushExchange,
      speakAndThen,
      stopRecognizer,
      userName,
    ]
  );

  const submitCapturedTranscript = useCallback(
    (
      captureStage:
        | 'listening_command'
        | 'asking_task'
        | 'asking_duration'
        | 'confirming'
        | 'listening_followup'
    ) => {
      if (captureSubmittedRef.current) return;
      const text = transcriptAccumRef.current.trim();
      if (!text) return;
      captureSubmittedRef.current = true;
      void processUtterance(text, captureStage);
    },
    [processUtterance]
  );

  const startCapture = useCallback(
    (
      captureStage:
        | 'listening_command'
        | 'asking_task'
        | 'asking_duration'
        | 'confirming'
        | 'listening_followup'
    ) => {
      stopRecognizer(true);
      setMicError(null);
      setLiveText('');
      transcriptAccumRef.current = '';
      transcriptFinalRef.current = '';
      captureSubmittedRef.current = false;

      const Ctor = getSpeechCtor();
      if (!Ctor) {
        setMicError(
          'Live voice input needs Chrome, Edge, or Safari. You can type below and Shield will still reply and do the work!'
        );
        return;
      }

      // If waiting for optional follow-up and user stays quiet for 8s, peacefully return to standby
      if (captureStage === 'listening_followup') {
        const tokenAtStart = sessionTokenRef.current;
        idleFollowupTimerRef.current = window.setTimeout(() => {
          if (
            tokenAtStart === sessionTokenRef.current &&
            stageRef.current === 'listening_followup' &&
            !transcriptAccumRef.current.trim()
          ) {
            returnToWake();
          }
        }, 8000);
      }

      const silenceMs = captureStage === 'confirming' ? 1250 : 1700;

      try {
        const rec = new Ctor();
        // Continuous mode lets the user speak full natural sentences without being cut off mid-thought!
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 3;
        rec.lang = langTag;

        rec.onresult = (event) => {
          if (captureSubmittedRef.current || stageRef.current !== captureStage) return;

          if (idleFollowupTimerRef.current) {
            window.clearTimeout(idleFollowupTimerRef.current);
            idleFollowupTimerRef.current = null;
          }

          let interimChunk = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const phrase = res[0]?.transcript ?? '';
            if (res.isFinal) {
              transcriptFinalRef.current = `${transcriptFinalRef.current} ${phrase}`.trim();
            } else {
              interimChunk += `${phrase} `;
            }
          }

          const combined = `${transcriptFinalRef.current} ${interimChunk}`.trim();
          transcriptAccumRef.current = combined;
          setLiveText(combined);

          if (!combined) return;

          // Natural silence endpointing: wait for user to finish speaking before acting
          if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = window.setTimeout(() => {
            silenceTimerRef.current = null;
            if (stageRef.current === captureStage && !captureSubmittedRef.current) {
              submitCapturedTranscript(captureStage);
            }
          }, silenceMs);
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setMicError('Microphone permission denied in browser settings.');
            onEnabledChange(false);
            return;
          }
          if (
            ev.error === 'no-speech' &&
            captureStage !== 'listening_followup' &&
            noSpeechRetriesRef.current < 2 &&
            stageRef.current === captureStage
          ) {
            noSpeechRetriesRef.current += 1;
            if (recRef.current === rec) recRef.current = null;
            restartTimerRef.current = window.setTimeout(() => {
              if (stageRef.current === captureStage) startCapture(captureStage);
            }, 220);
          }
        };

        rec.onend = () => {
          if (recRef.current === rec) recRef.current = null;
          if (captureSubmittedRef.current) return;

          const pending = transcriptAccumRef.current.trim();
          if (pending && stageRef.current === captureStage) {
            submitCapturedTranscript(captureStage);
            return;
          }

          // Keep mic alive on mobile browsers that end continuous sessions early
          if (
            stageRef.current === captureStage &&
            captureStage !== 'listening_followup' &&
            noSpeechRetriesRef.current < 2
          ) {
            noSpeechRetriesRef.current += 1;
            restartTimerRef.current = window.setTimeout(() => {
              if (stageRef.current === captureStage) startCapture(captureStage);
            }, 220);
          }
        };

        recRef.current = rec;
        rec.start();
      } catch {
        restartTimerRef.current = window.setTimeout(() => {
          if (stageRef.current === captureStage && !recRef.current) {
            try {
              startCapture(captureStage);
            } catch {
              setMicError('Could not start microphone. Tap the mic button to try again.');
            }
          }
        }, 180);
      }
    },
    [langTag, onEnabledChange, returnToWake, stopRecognizer, submitCapturedTranscript]
  );

  startCaptureRef.current = startCapture;

  const activateWakeSession = useCallback(
    async (initialRemainder?: string) => {
      const now = Date.now();
      if (now - lastWakeMsRef.current < 900 && !initialRemainder) return;
      lastWakeMsRef.current = now;

      const token = ++sessionTokenRef.current;
      clearTimers();
      stopRecognizer(true);
      stopSpeaking();
      resetDraft();
      setWakePreview('');
      setWakeActive(false);
      setLastAction(null);
      setLastSavedTaskId(null);
      finalTailRef.current = '';

      playWakeChime();

      const trimmed = (initialRemainder ?? '').trim();
      // If user already spoke their task in the same breath ("Hey Shield, what's due today?"), answer immediately!
      if (trimmed.length >= 3) {
        await processUtterance(trimmed, 'listening_command');
        return;
      }

      // Greet warmly out loud first, then listen continuously for the user's words!
      const greeting = getWakeGreeting(langTag, userName);
      setStatusMessage(greeting);
      pushExchange('shield', greeting);
      setStage('speaking_wake');

      if (voiceRepliesRef.current && hasSpeechApi) {
        await speakFriendly(greeting, langTag, { tailGuardMs: 260 });
      } else if (voiceRepliesRef.current) {
        await speakFriendly(greeting, langTag, { tailGuardMs: 200 });
      }

      if (token !== sessionTokenRef.current) return;

      setStage('listening_command');
      setStatusMessage("I'm listening — go ahead and tell me what you need.");
      captureTimerRef.current = window.setTimeout(() => {
        captureTimerRef.current = null;
        if (token === sessionTokenRef.current && stageRef.current === 'listening_command') {
          startCapture('listening_command');
        }
      }, 100);
    },
    [
      clearTimers,
      hasSpeechApi,
      langTag,
      processUtterance,
      pushExchange,
      resetDraft,
      startCapture,
      stopRecognizer,
      userName,
    ]
  );

  // Skip greeting/reply and jump straight into listening
  const interruptAndListen = useCallback(() => {
    sessionTokenRef.current += 1;
    clearTimers();
    stopSpeaking();
    stopRecognizer(true);
    setLiveText('');
    transcriptAccumRef.current = '';
    transcriptFinalRef.current = '';
    captureSubmittedRef.current = false;
    setStatusMessage("I'm listening — speak whenever you're ready.");
    setStage('listening_command');
    captureTimerRef.current = window.setTimeout(() => {
      captureTimerRef.current = null;
      if (stageRef.current === 'listening_command') {
        startCapture('listening_command');
      }
    }, 90);
  }, [clearTimers, startCapture, stopRecognizer]);

  // Continuous hands-free wake-word listener ("Hey Shield" / "Hey Sield" / Tamil / Hindi)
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
      setMicError('Hands-free "Hey SHIELD" needs Chrome/Edge/Safari. Tap the mic anytime.');
      return;
    }

    let cancelled = false;

    const startWakeListener = () => {
      if (
        cancelled ||
        !enabledRef.current ||
        stageRef.current !== 'listening_wake' ||
        recRef.current
      ) {
        return;
      }
      try {
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 3;
        rec.lang = langTag;

        rec.onresult = (event) => {
          if (cancelled || Date.now() - lastWakeMsRef.current < 1100) return;

          let finalChunk = '';
          const interimAlts: string[] = ['', '', ''];
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (res.isFinal) {
              finalChunk += `${res[0]?.transcript ?? ''} `;
              for (let a = 0; a < Math.min(3, res.length); a += 1) {
                const candidate = `${finalTailRef.current} ${res[a]?.transcript ?? ''}`.trim();
                const hit = detectWakeWord(candidate);
                if (hit.matched) {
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
          if (recRef.current === rec) recRef.current = null;
          if (!cancelled && enabledRef.current && stageRef.current === 'listening_wake') {
            restartTimerRef.current = window.setTimeout(
              startWakeListener,
              ev.error === 'network' ? 900 : 140
            );
          }
        };

        rec.onend = () => {
          if (recRef.current === rec) recRef.current = null;
          if (!cancelled && enabledRef.current && stageRef.current === 'listening_wake') {
            restartTimerRef.current = window.setTimeout(startWakeListener, 120);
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
      if (
        document.visibilityState === 'visible' &&
        !cancelled &&
        enabledRef.current &&
        stageRef.current === 'listening_wake'
      ) {
        if (!recRef.current) startWakeListener();
      }
    };

    const watchdog = window.setInterval(() => {
      if (
        !cancelled &&
        enabledRef.current &&
        stageRef.current === 'listening_wake' &&
        !recRef.current
      ) {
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
          const status = await navigator.permissions.query({
            name: 'microphone' as PermissionName,
          });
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

  // Clean up on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      stopRecognizer(true);
      stopSpeaking();
    };
  }, [clearTimers, stopRecognizer]);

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
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => undefined);
      }
      onEnabledChange(true);
      // Immediately greet the user warmly so they can start talking right away!
      void activateWakeSession('');
    } catch {
      setMicError(
        'Microphone access was denied. Enable it in browser site settings to use "Hey SHIELD".'
      );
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

  const toggleVoiceReplies = () => {
    setVoiceRepliesOn((prev) => {
      const next = !prev;
      if (!next) stopSpeaking();
      try {
        window.localStorage.setItem(VOICE_REPLIES_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleFollowUp = () => {
    setFollowUpOn((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(FOLLOWUP_PREF_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;
    void processUtterance(text, stage);
  };

  const canConfirm = Boolean(draftTitle.trim() && draftDate && draftTime);
  const isSpeaking = stage === 'speaking_wake' || stage === 'speaking_reply';

  const stageLabel =
    stage === 'speaking_wake'
      ? 'Shield is greeting you…'
      : stage === 'listening_command'
      ? 'Listening to your words…'
      : stage === 'listening_followup'
      ? 'Listening for follow-up…'
      : stage === 'asking_task'
      ? 'Listening for task name…'
      : stage === 'asking_duration'
      ? 'Listening for time or date…'
      : stage === 'thinking'
      ? 'Working on it…'
      : stage === 'speaking_reply'
      ? 'Shield is answering…'
      : stage === 'confirming'
      ? 'Review & confirm'
      : stage === 'saved'
      ? 'Done & alarm set'
      : 'Ready';

  return (
    <>
      {showPermissionPrompt && !enabled && !overlayVisible && (
        <div
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-[calc(0.75rem+env(safe-area-inset-left,0px))] right-[calc(0.75rem+env(safe-area-inset-right,0px))] z-50 mx-auto flex max-w-lg flex-col gap-3 rounded-3xl border p-4 sm:left-auto sm:right-[calc(1.25rem+env(safe-area-inset-right,0px))] lg:bottom-5 lg:flex-row lg:items-center lg:justify-between animate-wakeel-in"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            boxShadow: '0 12px 36px rgba(0, 0, 0, 0.28)',
          }}
          role="dialog"
          aria-label="Enable Hey SHIELD voice assistant"
        >
          <div className="flex items-start gap-3">
            <ShieldLogo size={28} animated className="mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Talk to Shield hands-free?
              </div>
              <p className="mt-0.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Allow your mic and just say “Hey Shield”. I’ll answer you, listen while you talk, and get tasks done for you.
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
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Mic className="h-3.5 w-3.5" />
              Allow &amp; talk
            </button>
          </div>
        </div>
      )}

      {enabled && stage === 'listening_wake' && !overlayVisible && !micError && (
        <div
          className="fixed bottom-[calc(76px+env(safe-area-inset-bottom,0px))] left-[calc(0.75rem+env(safe-area-inset-left,0px))] z-40 flex max-w-[calc(100vw-92px)] items-center gap-2 rounded-full border py-1.5 pl-3 pr-1.5 text-[11.5px] lg:bottom-6 lg:left-auto lg:right-[calc(11.5rem+env(safe-area-inset-right,0px))] lg:max-w-xs"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.22)',
          }}
          role="status"
          aria-live="polite"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full typing-dot"
            style={{ backgroundColor: wakeActive ? 'var(--accent)' : 'var(--text-muted)' }}
          />
          <button
            type="button"
            onClick={() => void activateWakeSession('')}
            className="min-w-0 truncate text-left font-medium"
          >
            {wakePreview
              ? `“${wakePreview}”`
              : wakeActive
              ? 'Say “Hey Shield” anytime'
              : 'Starting mic…'}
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
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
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
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-1/2 z-50 max-h-[82dvh] w-[min(480px,calc(100vw-24px))] -translate-x-1/2 overflow-y-auto rounded-3xl border p-4 animate-wakeel-in lg:bottom-5"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--accent)',
            boxShadow: '0 16px 48px rgba(0, 0, 0, 0.36)',
          }}
          role="dialog"
          aria-live="polite"
          aria-label="Hey SHIELD voice assistant"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShieldLogo size={26} animated={isSpeaking || isCaptureStage || stage === 'thinking'} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
                    Hey Shield
                  </span>
                  {stage === 'thinking' && (
                    <Sparkles className="h-3.5 w-3.5 animate-pulse" style={{ color: 'var(--accent-text)' }} />
                  )}
                </div>
                <div className="truncate text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                  {stageLabel}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {(isCaptureStage || isSpeaking) && (
                <div className="mr-1 flex h-5 items-center gap-[3px]" aria-hidden="true">
                  {[0, 0.14, 0.28, 0.42, 0.18].map((delay, idx) => (
                    <span
                      key={idx}
                      className="voice-wave-bar w-[3px] rounded-full"
                      style={{
                        height: idx === 2 ? '18px' : idx === 1 || idx === 3 ? '13px' : '8px',
                        backgroundColor: 'var(--accent)',
                        animationDelay: `${delay}s`,
                      }}
                    />
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={toggleVoiceReplies}
                aria-label={voiceRepliesOn ? 'Mute voice replies' : 'Turn on voice replies'}
                title={voiceRepliesOn ? 'Voice replies ON' : 'Voice replies muted'}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: voiceRepliesOn ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                {voiceRepliesOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>

              <button
                type="button"
                onClick={returnToWake}
                aria-label="Close voice assistant"
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Friendly mini conversation feed */}
          {exchanges.length > 0 && stage !== 'confirming' && (
            <div className="mt-3 max-h-40 space-y-2 overflow-y-auto pr-0.5 wakeel-scroll">
              {exchanges.slice(-3).map((item) => (
                <div
                  key={item.id}
                  className={`flex ${item.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className="max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed"
                    style={
                      item.role === 'user'
                        ? {
                            backgroundColor: 'var(--bg-user-bubble)',
                            color: 'var(--text-user-bubble)',
                          }
                        : {
                            backgroundColor: 'var(--bg-canvas)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border-subtle)',
                          }
                    }
                  >
                    {item.text}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Live words while user is speaking */}
          {isCaptureStage && (
            <div
              className="mt-3 rounded-2xl border px-3.5 py-2.5"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: liveText ? 'var(--accent)' : 'var(--border-subtle)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-[11px] font-medium"
                  style={{ color: liveText ? 'var(--accent-text)' : 'var(--text-muted)' }}
                >
                  {liveText ? 'Hearing you…' : 'Speak naturally — I’ll wait until you finish'}
                </span>
                {liveText && (
                  <button
                    type="button"
                    onClick={() =>
                      submitCapturedTranscript(
                        stage as
                          | 'listening_command'
                          | 'asking_task'
                          | 'asking_duration'
                          | 'confirming'
                          | 'listening_followup'
                      )
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <Check className="h-3 w-3" />
                    Done
                  </button>
                )}
              </div>
              {liveText && (
                <p className="mt-1.5 text-sm leading-snug" style={{ color: 'var(--text-primary)' }}>
                  “{liveText}”
                </p>
              )}
            </div>
          )}

          {/* Working indicator */}
          {stage === 'thinking' && (
            <div
              className="mt-3 flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex items-center gap-1">
                {[0, 0.16, 0.32].map((delay, i) => (
                  <span
                    key={i}
                    className="typing-dot h-2 w-2 rounded-full"
                    style={{ backgroundColor: 'var(--accent)', animationDelay: `${delay}s` }}
                  />
                ))}
              </div>
              <span>{statusMessage || 'Shield is doing that for you…'}</span>
            </div>
          )}

          {/* Speaking controls */}
          {isSpeaking && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={interruptAndListen}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Mic className="h-3.5 w-3.5" />
                Speak now
              </button>
              <button
                type="button"
                onClick={returnToWake}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <Square className="h-3 w-3" />
                Stop
              </button>
            </div>
          )}

          {/* Saved quick-actions */}
          {stage === 'saved' && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate?.('tasks');
                  returnToWake();
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                View task
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setStage('confirming')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit time
              </button>
              {lastSavedTaskId && onDeleteTask && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTask(lastSavedTaskId);
                    setLastSavedTaskId(null);
                    setStatusMessage('Undone! Task removed.');
                    pushExchange('shield', 'Undone! I removed that task.');
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Undo
                </button>
              )}
            </div>
          )}

          {/* Action shortcut after agent answers */}
          {lastAction && stage !== 'saved' && stage !== 'confirming' && (
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate?.(lastAction.page);
                  returnToWake();
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--accent-text)' }}
              >
                {lastAction.label}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Editable task confirmation form */}
          {stage === 'confirming' && (
            <div className="mt-3 space-y-2.5">
              {statusMessage && (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                  {statusMessage}
                </p>
              )}
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Task requirement"
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-base outline-none focus:border-[var(--border-strong)] sm:text-xs"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                <input
                  type="date"
                  min={todayISO()}
                  value={draftDate}
                  onChange={(e) => setDraftDate(e.target.value)}
                  className="min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="time"
                  value={draftTime}
                  onChange={(e) => setDraftTime(e.target.value)}
                  className="min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Duration (min)"
                  value={draftDuration ?? ''}
                  onChange={(e) =>
                    setDraftDuration(e.target.value ? Number(e.target.value) : undefined)
                  }
                  className="col-span-2 min-h-[42px] rounded-xl border px-2.5 py-1.5 text-xs outline-none sm:col-span-1"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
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
                    className="inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restart
                  </button>
                  <button
                    type="button"
                    disabled={!canConfirm}
                    onClick={() => {
                      const token = ++sessionTokenRef.current;
                      void finishAndSaveTask(
                        {
                          title: draftTitle.trim(),
                          date: draftDate,
                          time: draftTime,
                          duration: draftDuration,
                          raw: draftRaw,
                        },
                        token
                      );
                    }}
                    className="inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Save &amp; set alarm
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Quick suggestions on first listen */}
          {stage === 'listening_command' && !liveText && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {QUICK_SUGGESTIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void processUtterance(chip, 'listening_command')}
                  className="rounded-full border px-2.5 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {chip}
                </button>
              ))}
            </div>
          )}

          {/* Always-available text input + gentle footer toggles */}
          {isCaptureStage && (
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
                      ? 'Say/type when (e.g., tomorrow 5 p.m. or in 30 minutes)'
                      : 'Or type to Shield anytime…'
                  }
                  className="min-h-[42px] min-w-0 flex-1 rounded-xl border px-3 py-2 text-base outline-none focus:border-[var(--border-strong)] sm:text-xs"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="submit"
                  aria-label="Send to Shield"
                  className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl px-3"
                  style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3">
                  {hasSpeechApi && (
                    <button
                      type="button"
                      onClick={() =>
                        startCapture(
                          stage as
                            | 'listening_command'
                            | 'asking_task'
                            | 'asking_duration'
                            | 'confirming'
                            | 'listening_followup'
                        )
                      }
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <Mic className="h-3 w-3" />
                      Restart mic
                    </button>
                  )}
                  <label
                    className="inline-flex cursor-pointer items-center gap-1.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <input
                      type="checkbox"
                      checked={followUpOn}
                      onChange={toggleFollowUp}
                      className="accent-[var(--accent)]"
                    />
                    Keep listening
                  </label>
                </div>

                {!hasSpeechApi && (
                  <span style={{ color: 'var(--text-muted)' }}>
                    Type above in this browser
                  </span>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </>
  );
}

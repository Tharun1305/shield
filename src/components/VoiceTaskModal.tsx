import { useEffect, useRef, useState } from 'react';
import { Bell, Calendar, Check, Clock, Mic, Square } from 'lucide-react';
import type { Priority } from '../types/wakeel';
import { formatShortDate, formatTime12h, todayISO } from '../lib/date';
import { parseVoiceTask } from '../lib/multilingual';
import { Modal } from './Modal';

interface SpeechRecAlt {
  transcript: string;
}
interface SpeechRecResult {
  0: SpeechRecAlt;
}
interface SpeechRecEvent {
  results: ArrayLike<SpeechRecResult>;
}
interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechRecEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecCtor = new () => SpeechRecLike;

interface VoiceTaskModalProps {
  open: boolean;
  voiceLanguage: 'auto' | 'en-US' | 'ta-IN' | 'hi-IN';
  defaultPriority: Priority;
  defaultCategory: string;
  onClose: () => void;
  onSaveVoiceTask: (payload: {
    title: string;
    notes: string;
    dueDate: string;
    dueTime: string;
    priority: Priority;
    category: string;
    notifyOffsetMinutes: number;
    enableNotification: boolean;
  }) => void;
}

const EXAMPLE_TRANSCRIPT =
  'I need to complete my maths assignment in Monday 9:00 p.m.';

export function VoiceTaskModal({
  open,
  voiceLanguage,
  defaultPriority,
  defaultCategory,
  onClose,
  onSaveVoiceTask,
}: VoiceTaskModalProps) {
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [langChoice, setLangChoice] = useState<'en-US' | 'ta-IN' | 'hi-IN'>(
    voiceLanguage === 'auto' ? 'en-US' : voiceLanguage
  );

  // Parsed / editable fields
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [priority, setPriority] = useState<Priority>(defaultPriority);
  const [category, setCategory] = useState(defaultCategory);
  const [enableNotification, setEnableNotification] = useState(true);
  const [notifyOffsetMinutes, setNotifyOffsetMinutes] = useState(0);
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const recRef = useRef<SpeechRecLike | null>(null);
  const latestTranscriptRef = useRef('');

  useEffect(() => {
    if (!open) {
      recRef.current?.stop();
      recRef.current = null;
      setRecording(false);
      return;
    }
    setTranscript('');
    latestTranscriptRef.current = '';
    setTitle('');
    setDueDate('');
    setDueTime('');
    setPriority(defaultPriority);
    setCategory(defaultCategory);
    setEnableNotification(true);
    setNotifyOffsetMinutes(0);
    setVoiceNotice(null);
    setRecordSeconds(0);
    setLangChoice(voiceLanguage === 'auto' ? 'en-US' : voiceLanguage);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission);
    }
  }, [open, voiceLanguage, defaultPriority, defaultCategory]);

  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording]);

  const applyParsedFromText = (text: string) => {
    const parsed = parseVoiceTask(text);
    setTitle(parsed.title);
    setDueDate(parsed.dueDate ?? '');
    setDueTime(parsed.dueTime ?? '');
    if (/\b(urgent|asap|exam|assignment|deadline|important|high priority)\b/i.test(text)) {
      setPriority('high');
    }
  };

  const startRecording = () => {
    setVoiceNotice(null);
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

    setRecordSeconds(0);
    setRecording(true);
    latestTranscriptRef.current = transcript;

    if (!Ctor) {
      setVoiceNotice(
        'Browser SpeechRecognition is unavailable in this browser. Click "Try example" below or type what you would say.'
      );
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = langChoice;
      rec.onresult = (event) => {
        let full = '';
        for (let i = 0; i < event.results.length; i += 1) {
          full += `${event.results[i][0].transcript} `;
        }
        const cleaned = full.trim();
        latestTranscriptRef.current = cleaned;
        setTranscript(cleaned);
        applyParsedFromText(cleaned);
      };
      rec.onerror = () => {
        setVoiceNotice('Microphone blocked or unavailable. You can type or use the example phrase below.');
      };
      rec.onend = () => {
        recRef.current = null;
        setRecording(false);
      };
      recRef.current = rec;
      rec.start();
    } catch {
      setRecording(false);
      setVoiceNotice('Could not start voice recording.');
    }
  };

  const stopRecording = () => {
    recRef.current?.stop();
    recRef.current = null;
    setRecording(false);
    const finalTxt = latestTranscriptRef.current.trim();
    if (finalTxt) {
      setTranscript(finalTxt);
      applyParsedFromText(finalTxt);
    }
  };

  const useExample = () => {
    recRef.current?.stop();
    recRef.current = null;
    setRecording(false);
    setVoiceNotice(null);
    setTranscript(EXAMPLE_TRANSCRIPT);
    latestTranscriptRef.current = EXAMPLE_TRANSCRIPT;
    applyParsedFromText(EXAMPLE_TRANSCRIPT);
  };

  const requestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
    } catch {
      // Ignore permission rejection.
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !dueDate || !dueTime) return;

    if (enableNotification && notifPermission === 'default') {
      await requestBrowserNotifications();
    }

    onSaveVoiceTask({
      title: title.trim(),
      notes: transcript.trim() ? `Voice note: "${transcript.trim()}"` : 'Created via voice control.',
      dueDate,
      dueTime,
      priority,
      category: category.trim() || 'General',
      notifyOffsetMinutes,
      enableNotification,
    });
    onClose();
  };

  const canSave = title.trim().length > 0 && Boolean(dueDate) && Boolean(dueTime);
  const timerStr = `${Math.floor(recordSeconds / 60)}:${String(recordSeconds % 60).padStart(2, '0')}`;

  return (
    <Modal
      open={open}
      title="Voice Task Control"
      description="Speak what you need to do and the time limit (for example: Monday 9:00 p.m.). SHIELD converts speech to text, saves the task, and notifies you on time."
      onClose={onClose}
      maxWidth="max-w-lg"
    >
      <form onSubmit={handleSave} className="space-y-3">
        {/* Voice recorder panel */}
        <div
          className="rounded-xl border p-3 space-y-2.5"
          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                value={langChoice}
                onChange={(e) => setLangChoice(e.target.value as 'en-US' | 'ta-IN' | 'hi-IN')}
                disabled={recording}
                aria-label="Voice recognition language"
                className="rounded-lg border px-2 py-1 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <option value="en-US">English</option>
                <option value="ta-IN">Tamil (தமிழ்)</option>
                <option value="hi-IN">Hindi (हिन्दी)</option>
              </select>

              <button
                type="button"
                onClick={useExample}
                className="rounded-lg border px-2.5 py-1 text-xs hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                Try example
              </button>
            </div>

            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
              >
                <Square className="h-3.5 w-3.5" />
                Stop ({timerStr})
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
                style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
              >
                <Mic className="h-3.5 w-3.5" />
                Start recording
              </button>
            )}
          </div>

          <textarea
            rows={2}
            value={transcript}
            onChange={(e) => {
              const next = e.target.value;
              setTranscript(next);
              latestTranscriptRef.current = next;
              applyParsedFromText(next);
            }}
            placeholder='Say or type: "I need to complete my maths assignment in Monday 9:00 p.m."'
            className="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            aria-label="Voice transcript"
          />

          {voiceNotice && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {voiceNotice}
            </p>
          )}
        </div>

        {/* Extracted Task Requirements + Time Limit */}
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              What you need to do (Task requirement)
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Complete my maths assignment"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Calendar className="h-3.5 w-3.5" />
                Time limit date
              </label>
              <input
                type="date"
                required
                min={todayISO()}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                <Clock className="h-3.5 w-3.5" />
                Time limit hour
              </label>
              <input
                type="time"
                required
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Category
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          {/* Notification configuration */}
          <div
            className="rounded-xl border p-3.5 space-y-2.5 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 font-medium" style={{ color: 'var(--text-primary)' }}>
                <input
                  type="checkbox"
                  checked={enableNotification}
                  onChange={(e) => setEnableNotification(e.target.checked)}
                />
                <Bell className="h-3.5 w-3.5" />
                Notify me at time limit
              </label>

              {enableNotification && (
                <select
                  value={notifyOffsetMinutes}
                  onChange={(e) => setNotifyOffsetMinutes(Number(e.target.value))}
                  aria-label="Notification timing"
                  className="rounded-md border px-2 py-1 text-[11px] outline-none"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value={0}>Exact time limit</option>
                  <option value={15}>15 min before</option>
                  <option value={60}>1 hour before</option>
                </select>
              )}
            </div>

            {enableNotification && dueDate && dueTime && (
              <p style={{ color: 'var(--text-secondary)' }}>
                Scheduled alert: <strong style={{ color: 'var(--text-primary)' }}>{formatShortDate(dueDate)} · {formatTime12h(dueTime)}</strong>
                {notifyOffsetMinutes > 0 ? ` (${notifyOffsetMinutes}m early warning)` : ''}
              </p>
            )}

            {enableNotification && notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void requestBrowserNotifications()}
                className="underline underline-offset-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                Enable desktop browser notifications
              </button>
            )}
            {enableNotification && notifPermission === 'denied' && (
              <p style={{ color: 'var(--text-muted)' }}>
                Browser popups are blocked — SHIELD will still show an in-app alert and notification badge when the time arrives.
              </p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3.5 py-2 text-sm font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-opacity disabled:opacity-40"
            style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
          >
            <Check className="h-4 w-4" />
            Save task &amp; set alert
          </button>
        </div>
      </form>
    </Modal>
  );
}

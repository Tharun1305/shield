import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  FileText,
  Image as ImageIcon,
  Mic,
  Plus,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, Attachment, LanguageCode } from '../types/wakeel';
import { createId, formatFileSize } from '../lib/date';
import { readAttachmentPreview } from '../lib/assistant';
import { detectLanguage, stopSpeaking } from '../lib/multilingual';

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
  onresult: ((event: SpeechRecEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecCtor = new () => SpeechRecLike;

interface ChatComposerProps {
  settings: AppSettings;
  disabled?: boolean;
  draftPrefill?: string | null;
  onClearPrefill?: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenVoiceTask?: () => void;
  onSend: (payload: { text: string; attachments: Attachment[]; viaVoice: boolean }) => void;
  onFocusChange?: (focused: boolean) => void;
}

const SAMPLE_VOICE_NOTES: Record<'en' | 'ta' | 'hi', string> = {
  en: 'Tomorrow morning I need to visit the bank, but before that I have to collect the documents from my office.',
  ta: 'நாளை காலை வங்கிக்கு செல்ல வேண்டும், அதற்கு முன் அலுவலகத்திலிருந்து ஆவணங்களை எடுக்க வேண்டும்.',
  hi: 'कल सुबह मुझे बैंक जाना है, लेकिन उससे पहले ऑफिस से दस्तावेज़ लेने हैं।',
};

export function ChatComposer({
  settings,
  disabled = false,
  draftPrefill,
  onClearPrefill,
  onUpdateSettings,
  onOpenVoiceTask,
  onSend,
  onFocusChange,
}: ChatComposerProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecLike | null>(null);
  const liveTranscriptRef = useRef('');

  const detected = text.trim().length > 2 ? detectLanguage(text) : null;

  useEffect(() => {
    if (draftPrefill) {
      setText(draftPrefill);
      onClearPrefill?.();
      textareaRef.current?.focus();
    }
  }, [draftPrefill, onClearPrefill]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  useEffect(() => () => recognitionRef.current?.stop(), []);

  const canSend = !disabled && (text.trim().length > 0 || attachments.length > 0);

  const submitMessage = (overrideText?: string, overrideVoice?: boolean) => {
    const finalText = (overrideText ?? text).trim();
    if (!finalText && attachments.length === 0) return;
    onSend({ text: finalText, attachments, viaVoice: overrideVoice ?? usedVoice });
    setText('');
    setAttachments([]);
    setAttachMenuOpen(false);
    setUsedVoice(false);
    setLiveTranscript('');
    liveTranscriptRef.current = '';
    setVoiceNotice(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && settings.enterToSend && !e.shiftKey) {
      e.preventDefault();
      if (canSend) submitMessage();
    }
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const next: Attachment[] = await Promise.all(
      files.map(async (file) => ({
        id: createId('att'),
        name: file.name,
        size: file.size,
        type: file.type || 'application/octet-stream',
        textPreview: await readAttachmentPreview(file),
      }))
    );
    setAttachments((prev) => [...prev, ...next]);
    setAttachMenuOpen(false);
    e.target.value = '';
  };

  const getRecognitionLang = (): string => {
    if (settings.voiceLanguage !== 'auto') return settings.voiceLanguage;
    if (settings.preferredLanguage === 'ta') return 'ta-IN';
    if (settings.preferredLanguage === 'hi') return 'hi-IN';
    return 'en-US';
  };

  const startVoice = () => {
    setAttachMenuOpen(false);
    setVoiceNotice(null);
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecCtor;
      webkitSpeechRecognition?: SpeechRecCtor;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;

    setRecordSeconds(0);
    setLiveTranscript('');
    liveTranscriptRef.current = '';
    setRecording(true);

    if (!Ctor) {
      setVoiceNotice('Voice dictation unavailable here — tap a sample note below.');
      return;
    }

    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = getRecognitionLang();
      rec.onresult = (event) => {
        let out = '';
        for (let i = 0; i < event.results.length; i += 1) {
          out += event.results[i][0].transcript;
        }
        const cleaned = out.trim();
        liveTranscriptRef.current = cleaned;
        setLiveTranscript(cleaned);
      };
      rec.onerror = () => setVoiceNotice('Microphone blocked or unavailable.');
      rec.onend = () => {
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setVoiceNotice('Could not start voice dictation.');
    }
  };

  const stopVoice = (apply: boolean) => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    const captured = liveTranscriptRef.current.trim();
    setRecording(false);
    setRecordSeconds(0);
    if (!apply) {
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      setVoiceNotice(null);
      return;
    }
    if (captured) {
      if (settings.confirmVoiceBeforeSend && !settings.voiceConversationMode) {
        setText((prev) => (prev.trim() ? `${prev.trim()} ${captured}` : captured));
        setUsedVoice(true);
        textareaRef.current?.focus();
      } else {
        submitMessage(captured, true);
      }
      setLiveTranscript('');
      liveTranscriptRef.current = '';
      setVoiceNotice(null);
    }
  };

  const insertSample = (lang: LanguageCode) => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setRecording(false);
    setRecordSeconds(0);
    setVoiceNotice(null);
    const sample = SAMPLE_VOICE_NOTES[lang];
    if (settings.confirmVoiceBeforeSend && !settings.voiceConversationMode) {
      setText(sample);
      setUsedVoice(true);
      textareaRef.current?.focus();
    } else {
      submitMessage(sample, true);
    }
  };

  const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div
      className="relative shrink-0 px-3 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] pt-2 sm:px-5 sm:pb-4"
      style={{ backgroundColor: 'var(--bg-canvas)' }}
    >
      <div className="relative mx-auto max-w-2xl lg:max-w-3xl">
        {/* Functional Attachment Menu Popover */}
        <AnimatePresence>
          {attachMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 30 }}
              className="absolute bottom-[calc(100%+8px)] left-0 z-30 w-64 overflow-hidden rounded-3xl border p-1.5"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
              }}
              role="menu"
              aria-label="Attachment options"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => docInputRef.current?.click()}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-text)' }}>
                  <FileText className="h-4 w-4" />
                </span>
                Document / PDF
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => imgInputRef.current?.click()}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--accent-text)' }}>
                  <ImageIcon className="h-4 w-4" />
                </span>
                Photo / Scanned image
              </button>
              {onOpenVoiceTask && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onOpenVoiceTask();
                  }}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                    <Mic className="h-4 w-4" />
                  </span>
                  Voice task with alarm
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Voice recording bar */}
        <AnimatePresence>
          {recording && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mb-2 rounded-2xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--accent)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-5 items-center gap-1" aria-hidden="true">
                    {[0.5, 0.9, 0.65, 1, 0.55].map((h, i) => (
                      <motion.span
                        key={i}
                        animate={{ scaleY: [0.35, h, 0.4] }}
                        transition={{ duration: 0.72, repeat: Infinity, delay: i * 0.09 }}
                        className="h-4 w-1 rounded-full"
                        style={{ backgroundColor: 'var(--accent)' }}
                      />
                    ))}
                  </div>
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Recording
                  </span>
                  <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatTimer(recordSeconds)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!liveTranscript &&
                    (['en', 'ta', 'hi'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => insertSample(lang)}
                        className="min-h-[34px] rounded-full border px-2.5 text-[11px] font-semibold uppercase hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        {lang}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => stopVoice(false)}
                    className="min-h-[36px] rounded-full px-3 text-xs font-medium hover:bg-[var(--bg-hover)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => stopVoice(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                  >
                    <Square className="h-3 w-3" />
                    Done
                  </button>
                </div>
              </div>
              {(liveTranscript || voiceNotice) && (
                <p
                  className="mt-2 text-[13px] leading-snug"
                  style={{ color: liveTranscript ? 'var(--text-primary)' : 'var(--text-muted)' }}
                >
                  {liveTranscript || voiceNotice}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Hidden real file inputs */}
        <input
          ref={docInputRef}
          type="file"
          multiple
          accept=".pdf,.txt,.md,.csv,.json,.log"
          className="hidden"
          onChange={handleFilesSelected}
        />
        <input
          ref={imgInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={handleFilesSelected}
        />

        {/* Composer pill */}
        <div
          className="rounded-[28px] border transition-colors focus-within:border-[var(--accent)]"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 px-4 pt-3">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-text)' }} />
                  <span className="max-w-[140px] truncate">{att.name}</span>
                  <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatFileSize(att.size)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                    aria-label={`Remove ${att.name}`}
                    className="rounded-full p-0.5 hover:bg-[var(--bg-hover)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="px-4 pb-1 pt-3">
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onFocus={() => onFocusChange?.(true)}
              onBlur={() => onFocusChange?.(false)}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                settings.operatingMode === 'agent'
                  ? 'Give SHIELD a goal…'
                  : 'Ask SHIELD anything…'
              }
              className="max-h-[140px] min-h-[28px] w-full resize-none bg-transparent text-[16px] leading-relaxed outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
              aria-label="Message SHIELD"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-0.5">
            <div className="flex items-center gap-0.5">
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setAttachMenuOpen((v) => !v)}
                aria-expanded={attachMenuOpen}
                aria-label="Open attachment menu"
                className="flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: attachMenuOpen ? 'var(--accent-soft)' : 'transparent',
                  color: attachMenuOpen ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                <Plus className={`h-5 w-5 transition-transform ${attachMenuOpen ? 'rotate-45' : ''}`} />
              </motion.button>

              <select
                value={settings.preferredLanguage}
                onChange={(e) =>
                  onUpdateSettings({ preferredLanguage: e.target.value as 'auto' | LanguageCode })
                }
                aria-label="Language"
                className="h-10 rounded-full border px-2.5 text-[12px] font-medium outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <option value="auto">Auto</option>
                <option value="en">EN</option>
                <option value="ta">தமிழ்</option>
                <option value="hi">हिन्दी</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  const next = !settings.speakResponses;
                  if (!next) stopSpeaking();
                  onUpdateSettings({ speakResponses: next });
                }}
                aria-label="Toggle spoken replies"
                className="hidden h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--bg-hover)] sm:flex"
                style={{ color: settings.speakResponses ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                {settings.speakResponses ? <Volume2 className="h-4.5 w-4.5" /> : <VolumeX className="h-4.5 w-4.5" />}
              </button>

              {detected && detected.label !== 'English' && (
                <span
                  className="ml-1 hidden rounded-full px-2 py-0.5 text-[10.5px] sm:inline"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                >
                  {detected.label}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Pulsing animated Microphone Button */}
              <div className="relative flex h-11 w-11 items-center justify-center">
                {recording && (
                  <motion.span
                    initial={{ scale: 0.9, opacity: 0.6 }}
                    animate={{ scale: 1.55, opacity: 0 }}
                    transition={{ duration: 1.15, repeat: Infinity, ease: 'easeOut' }}
                    className="pointer-events-none absolute inset-0 rounded-full"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.88 }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => (recording ? stopVoice(true) : startVoice())}
                  aria-label={recording ? 'Stop recording' : 'Voice input'}
                  className="relative z-10 flex h-11 w-11 items-center justify-center rounded-full transition-colors"
                  style={{
                    backgroundColor: recording ? 'var(--accent-soft)' : 'transparent',
                    color: recording ? 'var(--accent-text)' : 'var(--text-secondary)',
                  }}
                >
                  {recording ? <Square className="h-[18px] w-[18px]" /> : <Mic className="h-[20px] w-[20px]" />}
                </motion.button>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                disabled={!canSend}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => submitMessage()}
                aria-label="Send message"
                className="flex h-11 w-11 items-center justify-center rounded-full transition-opacity disabled:opacity-30"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <ArrowUp className="h-5 w-5" strokeWidth={2.5} />
              </motion.button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  Mic,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AppSettings, Attachment } from '../types/wakeel';
import { stopSpeaking } from '../lib/multilingual';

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

export function ChatComposer({
  settings,
  disabled = false,
  draftPrefill,
  onClearPrefill,
  onUpdateSettings,
  onSend,
  onFocusChange,
}: ChatComposerProps) {
  const [text, setText] = useState('');
  const [recording, setRecording] = useState(false);
  const [usedVoice, setUsedVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [liveTranscript, setLiveTranscript] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const recognitionRef = useRef<SpeechRecLike | null>(null);
  const liveTranscriptRef = useRef('');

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

  const canSend = !disabled && text.trim().length > 0;

  const submitMessage = (overrideText?: string, overrideVoice?: boolean) => {
    const finalText = (overrideText ?? text).trim();
    if (!finalText) return;
    onSend({ text: finalText, attachments: [], viaVoice: overrideVoice ?? usedVoice });
    setText('');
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

  const getRecognitionLang = (): string => {
    if (settings.voiceLanguage !== 'auto') return settings.voiceLanguage;
    if (settings.preferredLanguage === 'ta') return 'ta-IN';
    if (settings.preferredLanguage === 'hi') return 'hi-IN';
    return 'en-US';
  };

  const startVoice = () => {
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
      setVoiceNotice('Voice dictation unavailable in this browser.');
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

  const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div
      className="relative shrink-0 px-3 pb-[calc(0.625rem+env(safe-area-inset-bottom,0px))] pt-2 sm:px-5 sm:pb-4"
      style={{ backgroundColor: 'transparent' }}
    >
      <div className="relative mx-auto max-w-2xl lg:max-w-3xl">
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

        {/* Composer pill */}
        <div
          className="liquid-glass-composer rounded-[28px] border transition-colors focus-within:border-[var(--border-strong)]"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="px-4 pb-1 pt-3">
            <textarea
              ref={textareaRef}
              rows={1}
              value={text}
              onFocus={() => onFocusChange?.(true)}
              onBlur={() => onFocusChange?.(false)}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Tell SHIELD what you need done…"
              className="max-h-[140px] min-h-[28px] w-full resize-none bg-transparent text-[16px] leading-relaxed outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
              aria-label="Message SHIELD"
            />
          </div>

          <div className="flex items-center justify-between gap-2 px-2 pb-2 pt-0.5">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const next = !settings.speakResponses;
                  if (!next) stopSpeaking();
                  onUpdateSettings({ speakResponses: next });
                }}
                aria-label="Toggle spoken replies"
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: settings.speakResponses ? 'var(--accent-text)' : 'var(--text-muted)' }}
              >
                {settings.speakResponses ? <Volume2 className="h-4.5 w-4.5" /> : <VolumeX className="h-4.5 w-4.5" />}
              </button>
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

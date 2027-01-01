import { AnimatePresence, motion } from 'framer-motion';
import { BellRing, Check, Clock, Volume2, VolumeX, X } from 'lucide-react';
import { formatShortDate, formatTime12h } from '../lib/date';

export interface ActiveDeadlineAlarm {
  key: string;
  sourceType: 'task' | 'reminder';
  sourceId: string;
  title: string;
  date: string;
  time: string;
  targetMs: number;
}

interface DeadlineAlarmOverlayProps {
  alarms: ActiveDeadlineAlarm[];
  nowMs: number;
  muted: boolean;
  onToggleMute: () => void;
  onMarkDone: (alarm: ActiveDeadlineAlarm) => void;
  onSnooze: (alarm: ActiveDeadlineAlarm, minutes: number) => void;
  onDismiss: (alarm: ActiveDeadlineAlarm) => void;
  onDismissAll: () => void;
}

function formatOverdueDuration(diffMs: number): string {
  const totalSec = Math.max(0, Math.floor(diffMs / 1000));
  if (totalSec < 60) return totalSec === 0 ? 'Due now' : `Overdue by ${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (totalMin < 60) return `Overdue by ${totalMin}m ${sec}s`;
  const hrs = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  return `Overdue by ${hrs}h ${min}m`;
}

export function DeadlineAlarmOverlay({
  alarms,
  nowMs,
  muted,
  onToggleMute,
  onMarkDone,
  onSnooze,
  onDismiss,
  onDismissAll,
}: DeadlineAlarmOverlayProps) {
  return (
    <AnimatePresence>
      {alarms.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -14, scale: 0.98 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          role="alertdialog"
          aria-live="assertive"
          aria-label="Deadline alert"
          className="fixed left-3 right-3 top-[calc(0.75rem+env(safe-area-inset-top,0px))] z-50 mx-auto max-w-md rounded-2xl border p-3.5 shadow-2xl sm:left-auto sm:right-5 sm:top-5 sm:w-[390px]"
          style={{
            backgroundColor: 'var(--bg-sidebar)',
            borderColor: 'var(--border-strong)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
            boxShadow: '0 22px 48px rgba(0, 0, 0, 0.55)',
          }}
        >
          {/* Header */}
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border"
                style={{
                  backgroundColor: 'var(--accent)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--accent-ink)',
                }}
              >
                <BellRing className="h-4 w-4 animate-pulse" />
              </span>
              <div className="min-w-0">
                <div className="text-[13px] font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                  {alarms.length === 1 ? 'Deadline Alert' : `${alarms.length} Deadline Alerts`}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Alerts repeat until marked done or stopped
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'Unmute alarm sound' : 'Mute alarm sound'}
                title={muted ? 'Unmute alarm sound' : 'Mute alarm sound'}
                className="flex h-8 w-8 items-center justify-center rounded-full border transition-colors hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
              {alarms.length > 1 && (
                <button
                  type="button"
                  onClick={onDismissAll}
                  className="rounded-full border px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                >
                  Stop all
                </button>
              )}
            </div>
          </div>

          {/* Active overdue items */}
          <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-0.5 wakeel-scroll">
            {alarms.map((alarm) => (
              <div
                key={alarm.key}
                className="rounded-xl border p-3"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {alarm.title}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>
                        {formatShortDate(alarm.date)} · {formatTime12h(alarm.time)}
                      </span>
                      <span>·</span>
                      <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                        {formatOverdueDuration(nowMs - alarm.targetMs)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onMarkDone(alarm)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--accent)',
                      color: 'var(--accent-ink)',
                    }}
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    Mark done
                  </button>
                  <button
                    type="button"
                    onClick={() => onSnooze(alarm, 5)}
                    className="inline-flex min-h-[34px] items-center rounded-full border px-3 text-[11.5px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    Snooze 5m
                  </button>
                  <button
                    type="button"
                    onClick={() => onDismiss(alarm)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border px-3 text-[11.5px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <X className="h-3 w-3" />
                    Stop alert
                  </button>
                </div>
              </div>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

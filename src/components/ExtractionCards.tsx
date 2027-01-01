import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpRight,
  Bell,
  Calendar,
  CalendarRange,
  Check,
  ChevronDown,
  Clock,
  Pencil,
  Plus,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Plan,
  PlanBlock,
  Priority,
  Reminder,
  RepeatCadence,
  TaskItem,
} from '../types/wakeel';
import { createId, formatShortDate, formatTime12h } from '../lib/date';

const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

const REPEAT_LABELS: Record<RepeatCadence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
};

/* -------------------------------------------------------------------------- */
/* Task Extraction Card                                                       */
/* -------------------------------------------------------------------------- */

interface TaskExtractionCardProps {
  task: TaskItem;
  onConfirm: (id: string) => void;
  onReject: (id: string) => void;
  onRestore: (id: string) => void;
  onUpdate: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onViewInTasks?: () => void;
}

export function TaskExtractionCard({
  task,
  onConfirm,
  onReject,
  onRestore,
  onUpdate,
  onViewInTasks,
}: TaskExtractionCardProps) {
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? '');
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [dueTime, setDueTime] = useState(task.dueTime ?? '');
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [category, setCategory] = useState(task.category);

  const openEdit = () => {
    setTitle(task.title);
    setNotes(task.notes ?? '');
    setDueDate(task.dueDate ?? '');
    setDueTime(task.dueTime ?? '');
    setPriority(task.priority);
    setCategory(task.category);
    setEditing(true);
  };

  const handleSave = (confirm: boolean) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    onUpdate(
      task.id,
      {
        title: trimmed,
        notes: notes.trim() || undefined,
        dueDate: dueDate || undefined,
        dueTime: dueTime || undefined,
        priority,
        category: category.trim() || 'General',
      },
      confirm
    );
    setEditing(false);
  };

  const isRejected = task.reviewStatus === 'rejected';
  const isConfirmed = task.reviewStatus === 'confirmed';

  if (editing) {
    return (
      <div
        className="rounded-xl border p-3.5 animate-wakeel-in"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Edit extracted task
          </span>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Cancel edit"
            className="rounded p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Due date
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Time
              </label>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Priority
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Category
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="General"
                className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional context or next step"
              className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSave(false)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            Save changes
          </button>
          {!isConfirmed && (
            <button
              type="button"
              onClick={() => handleSave(true)}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Save &amp; Confirm
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border p-3.5 transition-colors"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        opacity: isRejected ? 0.65 : 1,
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
        >
          <div className="min-w-0 flex-1">
            <span
              className={`text-[13.5px] font-semibold leading-snug sm:text-[15px] ${isRejected ? 'line-through' : ''}`}
              style={{ color: 'var(--text-primary)' }}
            >
              {task.title}
            </span>
          </div>
          <ChevronDown
            className={`mt-0.5 h-4 w-4 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
            style={{ color: 'var(--text-muted)' }}
          />
        </button>

        {isConfirmed && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Check className="h-3 w-3" />
            Confirmed
          </span>
        )}
        {isRejected && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-muted)',
            }}
          >
            Rejected
          </span>
        )}
      </div>

      {/* Metadata line */}
      <div
        className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums sm:mt-2.5 sm:gap-x-3 sm:gap-y-1.5 sm:text-xs"
        style={{ color: 'var(--text-secondary)' }}
      >
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          {formatShortDate(task.dueDate)}
        </span>
        {task.dueTime && (
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
            {formatTime12h(task.dueTime)}
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              backgroundColor:
                task.priority === 'high'
                  ? 'var(--text-primary)'
                  : task.priority === 'medium'
                  ? 'var(--text-secondary)'
                  : 'var(--text-muted)',
            }}
          />
          {PRIORITY_LABELS[task.priority]} priority
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Tag className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} />
          {task.category}
        </span>
      </div>

      {/* Expandable details */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="mt-2.5 space-y-1.5 rounded-xl border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
              <p>{task.notes || 'No extra notes attached to this task.'}</p>
              <div className="flex flex-wrap gap-3 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {task.durationMinutes && <span>Est. {task.durationMinutes} min</span>}
                {task.sourceLabel && <span>Source: {task.sourceLabel}</span>}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Actions */}
      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {task.reviewStatus === 'pending' ? (
          <div className="flex flex-wrap items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => onConfirm(task.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-[11.5px] font-semibold transition-opacity hover:opacity-90 sm:min-h-[42px] sm:px-4 sm:text-xs"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
              Confirm
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={openEdit}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)] sm:min-h-[42px] sm:px-4 sm:text-xs"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => onReject(task.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition-colors hover:bg-[var(--bg-hover)] sm:min-h-[42px] sm:px-3.5 sm:text-xs"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </motion.button>
          </div>
        ) : isConfirmed ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Pencil className="h-3 w-3" />
              Edit
            </button>
            {onViewInTasks && (
              <button
                type="button"
                onClick={onViewInTasks}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                View in My Tasks
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onRestore(task.id)}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-primary)' }}
          >
            <RotateCcw className="h-3 w-3" />
            Restore for review
          </button>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Reminder Extraction Card                                                   */
/* -------------------------------------------------------------------------- */

interface ReminderExtractionCardProps {
  reminder: Reminder;
  onConfirm: (id: string) => void;
  onReject: (id: string) => void;
  onRestore: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Reminder>, confirm?: boolean) => void;
  onViewInReminders?: () => void;
}

export function ReminderExtractionCard({
  reminder,
  onConfirm,
  onReject,
  onRestore,
  onUpdate,
  onViewInReminders,
}: ReminderExtractionCardProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(reminder.title);
  const [date, setDate] = useState(reminder.date);
  const [time, setTime] = useState(reminder.time);
  const [repeat, setRepeat] = useState<RepeatCadence>(reminder.repeat);

  const openEdit = () => {
    setTitle(reminder.title);
    setDate(reminder.date);
    setTime(reminder.time);
    setRepeat(reminder.repeat);
    setEditing(true);
  };

  const handleSave = (confirm: boolean) => {
    if (!title.trim()) return;
    onUpdate(reminder.id, { title: title.trim(), date, time, repeat }, confirm);
    setEditing(false);
  };

  const isConfirmed = reminder.reviewStatus === 'confirmed';
  const isRejected = reminder.reviewStatus === 'rejected';

  if (editing) {
    return (
      <div
        className="rounded-xl border p-3.5 animate-wakeel-in"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="mb-2.5 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Edit reminder
        </div>
        <div className="space-y-2.5">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none focus:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
            <select
              value={repeat}
              onChange={(e) => setRepeat(e.target.value as RepeatCadence)}
              className="rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <option value="none">One-time</option>
              <option value="daily">Daily</option>
              <option value="weekdays">Weekdays</option>
              <option value="weekly">Weekly</option>
            </select>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSave(!isConfirmed)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium hover:opacity-90"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            <Check className="h-3.5 w-3.5" />
            {isConfirmed ? 'Save changes' : 'Save & Confirm'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border p-3.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        opacity: isRejected ? 0.65 : 1,
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <Bell className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <div className="min-w-0">
            <div
              className={`text-sm font-medium ${isRejected ? 'line-through' : ''}`}
              style={{ color: 'var(--text-primary)' }}
            >
              {reminder.title}
            </div>
            <div
              className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums"
              style={{ color: 'var(--text-secondary)' }}
            >
              <span>{formatShortDate(reminder.date)}</span>
              <span>{formatTime12h(reminder.time)}</span>
              <span>{REPEAT_LABELS[reminder.repeat]}</span>
            </div>
          </div>
        </div>
        {isConfirmed && (
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Check className="h-3 w-3" />
            Confirmed
          </span>
        )}
        {isRejected && (
          <span
            className="shrink-0 rounded-md border px-2 py-0.5 text-[11px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            Rejected
          </span>
        )}
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {reminder.reviewStatus === 'pending' ? (
          <>
            <button
              type="button"
              onClick={() => onConfirm(reminder.id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Confirm
            </button>
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => onReject(reminder.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </button>
          </>
        ) : isConfirmed ? (
          <>
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Pencil className="h-3 w-3" />
              Edit
            </button>
            {onViewInReminders && (
              <button
                type="button"
                onClick={onViewInReminders}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                View in Reminders
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => onRestore(reminder.id)}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-primary)' }}
          >
            <RotateCcw className="h-3 w-3" />
            Restore
          </button>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Planning Result Card                                                       */
/* -------------------------------------------------------------------------- */

interface PlanResultCardProps {
  plan: Plan;
  onConfirm: (id: string) => void;
  onReject: (id: string) => void;
  onRestore: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Plan>, confirm?: boolean) => void;
  onViewInPlans?: () => void;
}

export function PlanResultCard({
  plan,
  onConfirm,
  onReject,
  onRestore,
  onUpdate,
  onViewInPlans,
}: PlanResultCardProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(plan.title);
  const [summary, setSummary] = useState(plan.summary);
  const [blocks, setBlocks] = useState<PlanBlock[]>(plan.blocks);

  const openEdit = () => {
    setTitle(plan.title);
    setSummary(plan.summary);
    setBlocks(plan.blocks.map((b) => ({ ...b })));
    setEditing(true);
  };

  const updateBlock = (id: string, patch: Partial<PlanBlock>) => {
    setBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const removeBlock = (id: string) => {
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const addBlock = () => {
    setBlocks((prev) => [
      ...prev,
      { id: createId('blk'), time: '16:00', duration: '30m', title: '', done: false },
    ]);
  };

  const handleSave = (confirm: boolean) => {
    const cleanBlocks = blocks.filter((b) => b.title.trim().length > 0);
    if (!title.trim() || cleanBlocks.length === 0) return;
    onUpdate(
      plan.id,
      { title: title.trim(), summary: summary.trim(), blocks: cleanBlocks },
      confirm
    );
    setEditing(false);
  };

  const isConfirmed = plan.reviewStatus === 'confirmed';
  const isRejected = plan.reviewStatus === 'rejected';

  if (editing) {
    return (
      <div
        className="rounded-xl border p-4 animate-wakeel-in"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Edit plan
          </span>
          <button
            type="button"
            onClick={() => setEditing(false)}
            aria-label="Cancel edit"
            className="rounded p-1 hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-muted)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-lg border px-2.5 py-1.5 text-sm font-medium outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
          <textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="w-full resize-none rounded-lg border px-2.5 py-1.5 text-xs outline-none"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />

          <div className="space-y-2">
            {blocks.map((block) => (
              <div key={block.id} className="grid grid-cols-12 items-center gap-1.5">
                <input
                  type="text"
                  value={block.time}
                  onChange={(e) => updateBlock(block.id, { time: e.target.value })}
                  className="col-span-3 rounded-lg border px-2 py-1.5 text-xs tabular-nums outline-none sm:col-span-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  value={block.duration}
                  onChange={(e) => updateBlock(block.id, { duration: e.target.value })}
                  className="col-span-3 rounded-lg border px-2 py-1.5 text-xs tabular-nums outline-none sm:col-span-2"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <input
                  type="text"
                  value={block.title}
                  placeholder="Block title"
                  onChange={(e) => updateBlock(block.id, { title: e.target.value })}
                  className="col-span-5 rounded-lg border px-2 py-1.5 text-xs outline-none sm:col-span-7"
                  style={{
                    backgroundColor: 'var(--bg-canvas)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={() => removeBlock(block.id)}
                  aria-label="Remove block"
                  className="col-span-1 flex items-center justify-center rounded p-1.5 hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={addBlock}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add block
          </button>
        </div>

        <div className="mt-3.5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSave(!isConfirmed)}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium hover:opacity-90"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            <Check className="h-3.5 w-3.5" />
            {isConfirmed ? 'Save changes' : 'Save & Confirm plan'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="rounded-xl border p-4"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)',
        opacity: isRejected ? 0.65 : 1,
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
            <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              {plan.title}
            </h4>
          </div>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {plan.dateLabel} · {plan.scope.charAt(0).toUpperCase() + plan.scope.slice(1)} ·{' '}
            {plan.blocks.length} blocks
          </p>
        </div>
        {isConfirmed && (
          <span
            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-primary)',
            }}
          >
            <Check className="h-3 w-3" />
            {plan.scope === 'daily' ? 'Saved to Daily Tasks' : 'Saved to Plans'}
          </span>
        )}
        {isRejected && (
          <span
            className="rounded-md border px-2 py-0.5 text-[11px]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            Rejected
          </span>
        )}
      </div>

      {plan.summary && (
        <p className="mt-2.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          {plan.summary}
        </p>
      )}

      <div
        className="mt-3 divide-y rounded-lg border"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {plan.blocks.map((block) => (
          <div
            key={block.id}
            className="flex items-baseline justify-between gap-3 px-3 py-2 text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex min-w-0 items-baseline gap-3">
              <span
                className="w-12 shrink-0 font-medium tabular-nums"
                style={{ color: 'var(--text-secondary)' }}
              >
                {block.time}
              </span>
              <div className="min-w-0">
                <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                  {block.title}
                </div>
                {block.notes && (
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {block.notes}
                  </div>
                )}
              </div>
            </div>
            <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {block.duration}
            </span>
          </div>
        ))}
      </div>

      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t pt-2.5"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        {plan.reviewStatus === 'pending' ? (
          <>
            <button
              type="button"
              onClick={() => onConfirm(plan.id)}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              <Check className="h-3.5 w-3.5" />
              Confirm
            </button>
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
            <button
              type="button"
              onClick={() => onReject(plan.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </button>
          </>
        ) : isConfirmed ? (
          <>
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Pencil className="h-3 w-3" />
              Edit
            </button>
            {onViewInPlans && (
              <button
                type="button"
                onClick={onViewInPlans}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-primary)' }}
              >
                Open in My Plans
                <ArrowUpRight className="h-3 w-3" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => onRestore(plan.id)}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-primary)' }}
          >
            <RotateCcw className="h-3 w-3" />
            Restore
          </button>
        )}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Clock,
  Plus,
  Repeat,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Plan, PlanBlock, Reminder, RepeatCadence, TaskItem } from '../types/wakeel';
import { createId, formatTime12h } from '../lib/date';
import { Modal } from './Modal';
import { STAGGER_CONTAINER, STAGGER_ITEM } from '../lib/motion';

interface DailyTasksViewProps {
  plans: Plan[];
  tasks: TaskItem[];
  reminders: Reminder[];
  onTogglePlanBlock: (planId: string, blockId: string) => void;
  onAddPlanBlock: (planId: string, block: PlanBlock) => void;
  onRemovePlanBlock: (planId: string, blockId: string) => void;
  onDeletePlan: (planId: string) => void;
  onToggleTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onToggleReminderDone: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onCreateDailyTask: (data: {
    title: string;
    time: string;
    repeat: 'daily' | 'weekdays';
    notes?: string;
  }) => void;
  onResetDailyChecklist: () => void;
  onBuildScheduleInChat: () => void;
}

const REPEAT_LABEL: Record<RepeatCadence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
};

export function DailyTasksView({
  plans,
  tasks,
  reminders,
  onTogglePlanBlock,
  onAddPlanBlock,
  onRemovePlanBlock,
  onDeletePlan,
  onToggleTask,
  onDeleteTask,
  onToggleReminderDone,
  onDeleteReminder,
  onCreateDailyTask,
  onResetDailyChecklist,
  onBuildScheduleInChat,
}: DailyTasksViewProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [addBlockPlanId, setAddBlockPlanId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00');
  const [repeat, setRepeat] = useState<'daily' | 'weekdays'>('daily');
  const [notes, setNotes] = useState('');

  const [blockTitle, setBlockTitle] = useState('');
  const [blockTime, setBlockTime] = useState('09:00');
  const [blockDuration, setBlockDuration] = useState('45m');

  const dailyPlans = useMemo(
    () => plans.filter((p) => p.scope === 'daily' && p.reviewStatus !== 'rejected'),
    [plans]
  );

  const recurringTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.reviewStatus !== 'rejected' && (t.repeat === 'daily' || t.repeat === 'weekdays'))
        .sort((a, b) => (a.dueTime ?? '23:59').localeCompare(b.dueTime ?? '23:59')),
    [tasks]
  );

  const recurringReminders = useMemo(
    () =>
      reminders
        .filter((r) => r.reviewStatus === 'confirmed' && (r.repeat === 'daily' || r.repeat === 'weekdays'))
        .sort((a, b) => a.time.localeCompare(b.time)),
    [reminders]
  );

  const progress = useMemo(() => {
    const planTotal = dailyPlans.reduce((s, p) => s + p.blocks.length, 0);
    const planDone = dailyPlans.reduce((s, p) => s + p.blocks.filter((b) => b.done).length, 0);
    const taskTotal = recurringTasks.length;
    const taskDone = recurringTasks.filter((t) => t.completed).length;
    const remTotal = recurringReminders.length;
    const remDone = recurringReminders.filter((r) => r.done).length;
    const total = planTotal + taskTotal + remTotal;
    const done = planDone + taskDone + remDone;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    return { total, done, pct };
  }, [dailyPlans, recurringTasks, recurringReminders]);

  const handleSubmitDailyTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreateDailyTask({
      title: title.trim(),
      time: time || '09:00',
      repeat,
      notes: notes.trim() || undefined,
    });
    setTitle('');
    setNotes('');
    setTime('09:00');
    setRepeat('daily');
    setAddOpen(false);
  };

  const handleSubmitBlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addBlockPlanId || !blockTitle.trim()) return;
    onAddPlanBlock(addBlockPlanId, {
      id: createId('blk'),
      time: blockTime || '09:00',
      duration: blockDuration.trim() || '45m',
      title: blockTitle.trim(),
      done: false,
    });
    setBlockTitle('');
    setBlockDuration('45m');
    setAddBlockPlanId(null);
  };

  const isEmpty = dailyPlans.length === 0 && recurringTasks.length === 0 && recurringReminders.length === 0;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-4 sm:px-6 lg:px-8 lg:pb-10 wakeel-scroll">
      <div className="mx-auto max-w-2xl space-y-5 lg:max-w-3xl">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="heading-hero" style={{ color: 'var(--text-primary)' }}>
              Daily Tasks
            </h1>
            <p className="mt-1 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Your repeating daily schedules and routines.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {progress.total > 0 && progress.done > 0 && (
              <button
                type="button"
                onClick={onResetDailyChecklist}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset today
              </button>
            )}
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              Add daily
            </button>
          </div>
        </div>

        {/* Daily Progress Summary */}
        {progress.total > 0 && (
          <div
            className="rounded-3xl border p-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                Today&apos;s progress
              </span>
              <span className="tabular-nums font-medium" style={{ color: 'var(--text-secondary)' }}>
                {progress.done} of {progress.total} ({progress.pct}%)
              </span>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--bg-canvas)' }}
            >
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${progress.pct}%` }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
            </div>
          </div>
        )}

        {isEmpty ? (
          <div
            className="flex flex-col items-center rounded-3xl border px-5 py-12 text-center"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <span
              className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Repeat className="h-5 w-5" />
            </span>
            <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              No daily tasks yet
            </h2>
            <p className="mt-1 max-w-sm text-[13px]" style={{ color: 'var(--text-muted)' }}>
              Tell SHIELD your time window in chat (e.g. 9:00 a.m. to 5:00 p.m.) and it will ask quick questions to build your daily schedule here.
            </p>
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={onBuildScheduleInChat}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Create schedule
              </button>
            </div>
          </div>
        ) : (
          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="space-y-5"
          >
            {/* Daily Plans / Timetables */}
            {dailyPlans.map((plan) => {
              const doneCount = plan.blocks.filter((b) => b.done).length;
              return (
                <motion.section
                  key={plan.id}
                  variants={STAGGER_ITEM}
                  className="overflow-hidden rounded-3xl border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <div
                    className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3.5 sm:px-5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[15px] font-bold" style={{ color: 'var(--text-primary)' }}>
                          {plan.title}
                        </h2>
                        <span
                          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
                          style={{
                            borderColor: 'var(--border-subtle)',
                            backgroundColor: 'var(--bg-canvas)',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <Repeat className="h-2.5 w-2.5" />
                          {plan.dateLabel || 'Every day'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {plan.summary} · {doneCount}/{plan.blocks.length} done
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setBlockTime('17:00');
                          setAddBlockPlanId(plan.id);
                        }}
                        aria-label="Add session"
                        className="inline-flex h-9 items-center gap-1 rounded-full border px-3 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Block
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlan(plan.id)}
                        aria-label={`Delete ${plan.title}`}
                        className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                    {plan.blocks.map((block) => (
                      <div
                        key={block.id}
                        className="group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-[var(--bg-hover)] sm:px-5"
                      >
                        <button
                          type="button"
                          onClick={() => onTogglePlanBlock(plan.id, block.id)}
                          aria-label={block.done ? `Mark ${block.title} incomplete` : `Mark ${block.title} done`}
                          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors"
                          style={{
                            backgroundColor: block.done ? 'var(--accent)' : 'transparent',
                            borderColor: block.done ? 'var(--accent)' : 'var(--border-strong)',
                            color: 'var(--accent-ink)',
                          }}
                        >
                          {block.done && <Check className="h-3.5 w-3.5" strokeWidth={2.7} />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span
                              className="inline-flex items-center gap-1 font-mono text-[11.5px] font-medium tabular-nums"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <Clock className="h-3 w-3" />
                              {formatTime12h(block.time)}
                            </span>
                            <span
                              className="rounded-md px-1.5 py-0.5 text-[10px] font-medium tabular-nums"
                              style={{
                                backgroundColor: 'var(--bg-canvas)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {block.duration}
                            </span>
                          </div>
                          <div
                            className={`mt-0.5 text-[14px] font-semibold ${block.done ? 'line-through opacity-55' : ''}`}
                            style={{ color: 'var(--text-primary)' }}
                          >
                            {block.title}
                          </div>
                          {block.notes && (
                            <p className="mt-0.5 text-[12px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                              {block.notes}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemovePlanBlock(plan.id, block.id)}
                          aria-label={`Remove ${block.title}`}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full opacity-60 hover:bg-[var(--bg-canvas)] lg:opacity-0 lg:group-hover:opacity-100"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </motion.section>
              );
            })}

            {/* Repeated Daily Tasks & Daily Reminders */}
            {(recurringTasks.length > 0 || recurringReminders.length > 0) && (
              <motion.section variants={STAGGER_ITEM} className="space-y-2">
                <h2 className="px-1 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                  Repeated daily tasks ({recurringTasks.length + recurringReminders.length})
                </h2>
                <div className="space-y-2">
                  {recurringTasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center gap-3 rounded-2xl border px-3.5 py-3"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleTask(t.id)}
                        aria-label={t.completed ? `Mark ${t.title} incomplete` : `Mark ${t.title} done`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: t.completed ? 'var(--accent)' : 'transparent',
                          borderColor: t.completed ? 'var(--accent)' : 'var(--border-strong)',
                          color: 'var(--accent-ink)',
                        }}
                      >
                        {t.completed && <Check className="h-3.5 w-3.5" strokeWidth={2.7} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-[14px] font-semibold ${t.completed ? 'line-through opacity-55' : ''}`}
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {t.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {t.dueTime && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock className="h-3 w-3" />
                              {formatTime12h(t.dueTime)}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Repeat className="h-3 w-3" />
                            {REPEAT_LABEL[t.repeat ?? 'daily']}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteTask(t.id)}
                        aria-label={`Delete ${t.title}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}

                  {recurringReminders.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center gap-3 rounded-2xl border px-3.5 py-3"
                      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleReminderDone(r.id)}
                        aria-label={r.done ? `Mark ${r.title} incomplete` : `Mark ${r.title} done`}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: r.done ? 'var(--accent)' : 'transparent',
                          borderColor: r.done ? 'var(--accent)' : 'var(--border-strong)',
                          color: 'var(--accent-ink)',
                        }}
                      >
                        {r.done && <Check className="h-3.5 w-3.5" strokeWidth={2.7} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div
                          className={`truncate text-[14px] font-semibold ${r.done ? 'line-through opacity-55' : ''}`}
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {r.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" />
                            {formatTime12h(r.time)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Repeat className="h-3 w-3" />
                            {REPEAT_LABEL[r.repeat]}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteReminder(r.id)}
                        aria-label={`Delete ${r.title}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </motion.section>
            )}
          </motion.div>
        )}
      </div>

      {/* Add Daily Task Modal */}
      <Modal open={addOpen} title="Add daily task" onClose={() => setAddOpen(false)}>
        <form onSubmit={handleSubmitDailyTask} className="space-y-3.5">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Solve 2 coding problems"
            className="min-h-[48px] w-full rounded-2xl border px-3.5 text-[15px] outline-none"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <select
              value={repeat}
              onChange={(e) => setRepeat(e.target.value as 'daily' | 'weekdays')}
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <option value="daily">Every day</option>
              <option value="weekdays">Weekdays (Mon–Fri)</option>
            </select>
          </div>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes..."
            className="w-full rounded-2xl border px-3.5 py-2.5 text-sm outline-none"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <button
            type="submit"
            className="min-h-[46px] w-full rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Save daily task
          </button>
        </form>
      </Modal>

      {/* Add Session Block to Daily Plan */}
      <Modal open={Boolean(addBlockPlanId)} title="Add schedule block" onClose={() => setAddBlockPlanId(null)}>
        <form onSubmit={handleSubmitBlock} className="space-y-3.5">
          <input
            type="text"
            required
            value={blockTitle}
            onChange={(e) => setBlockTitle(e.target.value)}
            placeholder="Session name (e.g. Revision)"
            className="min-h-[48px] w-full rounded-2xl border px-3.5 text-[15px] outline-none"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="time"
              value={blockTime}
              onChange={(e) => setBlockTime(e.target.value)}
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <input
              type="text"
              value={blockDuration}
              onChange={(e) => setBlockDuration(e.target.value)}
              placeholder="e.g. 45m"
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>
          <button
            type="submit"
            className="min-h-[46px] w-full rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            Add block
          </button>
        </form>
      </Modal>
    </div>
  );
}

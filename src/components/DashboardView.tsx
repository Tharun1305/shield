import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  ChevronDown,
  Clock,
  GitBranch,
  MessageCircle,
  Mic,
  Sparkles,
} from 'lucide-react';
import type {
  AgentRun,
  AuditEntry,
  NavPage,
  Plan,
  Reminder,
  TaskDependency,
  TaskItem,
  UserProfile,
} from '../types/wakeel';
import { formatMessageTime, formatShortDate, formatTime12h, isOverdueDate, todayISO } from '../lib/date';
import { analyzeDependencyGraph } from '../lib/dependencies';
import { CompletionRing } from './CompletionRing';
import { ShieldLogo } from './ShieldLogo';
import { CompletionBurst } from './MotionPrimitives';

interface DashboardViewProps {
  profile: UserProfile;
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  plans: Plan[];
  reminders: Reminder[];
  agentRuns?: AgentRun[];
  auditLogs?: AuditEntry[];
  onNavigate: (page: NavPage) => void;
  onNewConversation: () => void;
  onOpenConversation: (id: string) => void;
  onOpenVoiceTask: () => void;
  onTriggerHeyShield: () => void;
  onToggleTask: (id: string) => void;
  onConfirmTask: (id: string) => void;
  onRejectTask: (id: string) => void;
  onRestoreTask: (id: string) => void;
  onUpdateTask: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onToggleReminderDone: (id: string) => void;
  onTogglePlanBlock: (planId: string, blockId: string) => void;
}

const listVariants = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.03,
      delayChildren: 0.01,
    },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 10, scale: 0.99 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 440, damping: 32 },
  },
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatLiveClock(date: Date): { dateText: string; timeText: string } {
  return {
    dateText: date.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    }),
    timeText: date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    }),
  };
}

export function DashboardView({
  profile,
  tasks,
  dependencies,
  plans,
  reminders,
  agentRuns = [],
  auditLogs = [],
  onNavigate,
  onOpenConversation,
  onOpenVoiceTask,
  onTriggerHeyShield,
  onToggleTask,
  onConfirmTask,
  onToggleReminderDone,
}: DashboardViewProps) {
  const [now, setNow] = useState(() => new Date());
  const [ringExpanded, setRingExpanded] = useState(false);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [burstId, setBurstId] = useState<string | null>(null);

  const handleCompleteWithBurst = (id: string) => {
    setBurstId(id);
    window.setTimeout(() => setBurstId((prev) => (prev === id ? null : prev)), 460);
    onToggleTask(id);
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(id);
  }, []);

  const clock = formatLiveClock(now);
  const firstName = profile.name.trim().split(/\s+/)[0] || '';

  const data = useMemo(() => {
    const today = todayISO();
    const confirmed = tasks.filter((t) => t.reviewStatus === 'confirmed');
    const open = confirmed.filter((t) => !t.completed);
    const completed = confirmed.filter((t) => t.completed);
    const dueToday = open.filter((t) => t.dueDate && t.dueDate <= today);
    const overdue = open.filter((t) => t.dueDate && t.dueDate < today);
    const pendingReview = tasks.filter((t) => t.reviewStatus === 'pending');
    const pct = confirmed.length > 0 ? Math.round((completed.length / confirmed.length) * 100) : 0;

    const graph = analyzeDependencyGraph(tasks, dependencies);

    const priorityRank = { high: 0, medium: 1, low: 2 };
    const priorityTasks = [...open]
      .sort((a, b) => {
        const pr = priorityRank[a.priority] - priorityRank[b.priority];
        if (pr !== 0) return pr;
        return (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31');
      })
      .slice(0, 4);

    const upcomingDeadlines = reminders
      .filter((r) => r.reviewStatus === 'confirmed' && !r.done)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .slice(0, 3);

    const suggestions: Array<{
      id: string;
      title: string;
      summary: string;
      rationale: string;
      cta: string;
      target: NavPage;
    }> = [];

    if (graph.conflicts.length > 0) {
      suggestions.push({
        id: 'sug_conflict',
        title: 'Deadline conflict found',
        summary: graph.conflicts[0].message,
        rationale: graph.conflicts[0].suggestion,
        cta: 'Open workflow',
        target: 'plans',
      });
    }
    if (pendingReview.length > 0) {
      suggestions.push({
        id: 'sug_review',
        title: `Review ${pendingReview.length} extracted item${pendingReview.length === 1 ? '' : 's'}`,
        summary: 'Confirm tasks captured from recent conversations.',
        rationale: 'SHIELD waits for confirmation before placing extracted items onto your schedule.',
        cta: 'Review queue',
        target: 'tasks',
      });
    }
    if (suggestions.length < 2) {
      suggestions.push({
        id: 'sug_focus',
        title: 'Organize tomorrow’s focus',
        summary: 'Group deep work blocks before afternoon follow-ups.',
        rationale: `Tailored around your ${profile.workStart}–${profile.workEnd} working hours.`,
        cta: 'Ask SHIELD',
        target: 'chat',
      });
    }

    // Recent activity feed (unified from agent runs, audit events, and completed tasks)
    const activity: Array<{ id: string; title: string; detail: string; time: string; target: NavPage }> = [];
    for (const r of agentRuns.slice(0, 2)) {
      activity.push({
        id: r.id,
        title: r.mode === 'agent' ? 'Agent Run completed' : 'Assistant analyzed message',
        detail: r.objective,
        time: r.createdAt,
        target: 'activity',
      });
    }
    for (const t of completed.slice(0, 2)) {
      activity.push({
        id: `done_${t.id}`,
        title: 'Task completed',
        detail: t.title,
        time: t.completedAt ?? t.updatedAt,
        target: 'tasks',
      });
    }
    for (const a of auditLogs.slice(0, 2)) {
      if (!activity.some((x) => x.time === a.createdAt)) {
        activity.push({
          id: a.id,
          title: a.eventType.replace(/[._]/g, ' '),
          detail: `Actor: ${a.actor}`,
          time: a.createdAt,
          target: 'activity',
        });
      }
    }
    activity.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

    return {
      pct,
      openCount: open.length,
      completedCount: completed.length,
      dueTodayCount: dueToday.length,
      overdueCount: overdue.length,
      blockedCount: graph.blockedTaskIds.length,
      blockedSet: new Set(graph.blockedTaskIds),
      priorityTasks,
      upcomingDeadlines,
      pendingReview: pendingReview.slice(0, 2),
      suggestions: suggestions.slice(0, 2),
      activity: activity.slice(0, 4),
      planCount: plans.filter((p) => p.reviewStatus === 'confirmed').length,
    };
  }, [agentRuns, auditLogs, dependencies, plans, profile.workEnd, profile.workStart, reminders, tasks]);

  const toggleExpand = (id: string) => {
    setExpandedCardId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-24 pt-4 sm:px-6 wakeel-scroll">
      <motion.div
        variants={listVariants}
        initial="hidden"
        animate="visible"
        className="mx-auto max-w-xl space-y-6"
      >
        {/* Hero: Animated SHIELD logo + live clock + bold greeting */}
        <motion.section variants={cardVariants} className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldLogo size={38} animated />
              <div className="leading-tight">
                <div
                  className="font-display text-xs font-extrabold uppercase tracking-[0.18em]"
                  style={{ color: 'var(--accent-text)' }}
                >
                  SHIELD
                </div>
                <div
                  className="mt-0.5 flex items-center gap-1.5 text-xs font-medium tabular-nums"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <span>{clock.dateText}</span>
                  <span style={{ color: 'var(--text-muted)' }}>·</span>
                  <span>{clock.timeText}</span>
                </div>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onTriggerHeyShield}
              aria-label="Activate Hey SHIELD voice"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--accent-text)',
              }}
            >
              <Mic className="h-5 w-5" />
            </motion.button>
          </div>

          <div className="pt-1">
            <h1 className="heading-hero" style={{ color: 'var(--text-primary)' }}>
              {getGreeting()}
              {firstName ? `, ${firstName}.` : '.'}
            </h1>
            <p
              className="mt-1.5 text-[16px] font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              Think. Plan. Protect. Execute.
            </p>
          </div>
        </motion.section>

        {/* Expandable Daily Productivity Ring Card */}
        <motion.section
          variants={cardVariants}
          className="overflow-hidden rounded-[26px] border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            type="button"
            onClick={() => setRingExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-4 p-5 text-left"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Today’s summary
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${ringExpanded ? 'rotate-180' : ''}`}
                />
              </div>
              <div className="heading-card" style={{ color: 'var(--text-primary)' }}>
                {data.completedCount} done of {data.completedCount + data.openCount}
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs tabular-nums">
                <span
                  className="rounded-full px-2.5 py-1 font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  {data.dueTodayCount} due today
                </span>
                {data.overdueCount > 0 && (
                  <span
                    className="rounded-full px-2.5 py-1 font-semibold"
                    style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                  >
                    {data.overdueCount} overdue
                  </span>
                )}
              </div>
            </div>
            <CompletionRing percent={data.pct} size={86} strokeWidth={8} label="today" />
          </button>

          <AnimatePresence initial={false}>
            {ringExpanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div
                  className="grid grid-cols-3 gap-2 border-t px-5 py-3.5 text-center tabular-nums"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {[
                    { label: 'Active', value: data.openCount },
                    { label: 'Blocked', value: data.blockedCount },
                    { label: 'Plans', value: data.planCount },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-2xl py-2"
                      style={{ backgroundColor: 'var(--bg-canvas)' }}
                    >
                      <div className="font-display text-lg font-bold" style={{ color: 'var(--text-primary)' }}>
                        {item.value}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {item.label}
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.section>

        {/* Priority Task Cards (expandable) */}
        <motion.section variants={cardVariants} className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="heading-section" style={{ color: 'var(--text-primary)' }}>
              Priority tasks
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="min-h-[36px] text-xs font-semibold"
              style={{ color: 'var(--accent-text)' }}
            >
              All tasks
            </button>
          </div>

          {data.priorityTasks.length === 0 ? (
            <div
              className="rounded-2xl border p-6 text-center text-sm"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
            >
              You’re all caught up.
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.priorityTasks.map((task) => {
                const isExpanded = expandedCardId === task.id;
                const isBlocked = data.blockedSet.has(task.id);
                const overdue = isOverdueDate(task.dueDate);

                return (
                  <motion.div
                    key={task.id}
                    layout
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    className="overflow-hidden rounded-2xl border"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: task.priority === 'high' ? 'var(--border-strong)' : 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center gap-2 px-3 py-3">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.82 }}
                        onClick={() => handleCompleteWithBurst(task.id)}
                        aria-label={`Complete ${task.title}`}
                        className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                      >
                        <CompletionBurst active={burstId === task.id} />
                        <span
                          className="flex h-6 w-6 items-center justify-center rounded-full border-2"
                          style={{
                            borderColor: task.priority === 'high' ? 'var(--accent)' : 'var(--border-strong)',
                          }}
                        />
                      </motion.button>

                      <button
                        type="button"
                        onClick={() => toggleExpand(task.id)}
                        className="min-w-0 flex-1 py-1 text-left"
                      >
                        <div className="truncate text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {task.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] tabular-nums">
                          <span
                            className="rounded-full px-2 py-0.5 font-medium"
                            style={{
                              backgroundColor: overdue ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                              color: overdue ? 'var(--accent-text)' : 'var(--text-secondary)',
                            }}
                          >
                            {formatShortDate(task.dueDate)}
                            {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 capitalize font-semibold"
                            style={{
                              backgroundColor: task.priority === 'high' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                              color: task.priority === 'high' ? 'var(--accent-text)' : 'var(--text-muted)',
                            }}
                          >
                            {task.priority}
                          </span>
                          {isBlocked && (
                            <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>
                              <GitBranch className="h-3 w-3" />
                              Blocked
                            </span>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleExpand(task.id)}
                        aria-label="Expand task"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <ChevronDown className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                      </button>
                    </div>

                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-3 border-t px-4 pb-3.5 pt-3 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                            <p style={{ color: 'var(--text-secondary)' }}>
                              {task.notes || 'No extra details yet. Open Tasks to edit or add notes.'}
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onToggleTask(task.id)}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 font-semibold"
                                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                              >
                                <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                                Mark done
                              </button>
                              <button
                                type="button"
                                onClick={() => onNavigate('tasks')}
                                className="min-h-[38px] rounded-full border px-3.5 font-medium"
                                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                              >
                                Edit
                              </button>
                              {task.conversationId && (
                                <button
                                  type="button"
                                  onClick={() => onOpenConversation(task.conversationId!)}
                                  className="min-h-[38px] rounded-full border px-3.5 font-medium"
                                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                                >
                                  Source chat
                                </button>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </div>
          )}
        </motion.section>

        {/* AI Suggestions (expandable) */}
        <motion.section variants={cardVariants} className="space-y-3">
          <h2 className="heading-card px-0.5" style={{ color: 'var(--text-primary)' }}>
            AI suggestions
          </h2>
          <div className="space-y-2.5">
            {data.suggestions.map((sug) => {
              const isExpanded = expandedCardId === sug.id;
              return (
                <div
                  key={sug.id}
                  className="overflow-hidden rounded-2xl border"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(sug.id)}
                    className="flex w-full items-start justify-between gap-3 p-4 text-left"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span
                        className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                        style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}
                      >
                        <Sparkles className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                          {sug.title}
                        </div>
                        <p className="mt-0.5 text-[13px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                          {sug.summary}
                        </p>
                      </div>
                    </div>
                    <ChevronDown className={`mt-1 h-4 w-4 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
                  </button>

                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                          <span className="max-w-[260px]" style={{ color: 'var(--text-muted)' }}>
                            {sug.rationale}
                          </span>
                          <button
                            type="button"
                            onClick={() => onNavigate(sug.target)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-full px-3.5 font-semibold"
                            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                          >
                            {sug.cta}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </motion.section>

        {/* Quick Review Queue */}
        {data.pendingReview.length > 0 && (
          <motion.section variants={cardVariants} className="space-y-2.5">
            <h2 className="heading-card px-0.5" style={{ color: 'var(--text-primary)' }}>
              Awaiting confirmation
            </h2>
            {data.pendingReview.map((task) => (
              <div
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {task.title}
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatShortDate(task.dueDate)}
                    {task.dueTime ? ` · ${formatTime12h(task.dueTime)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onConfirmTask(task.id)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-full px-4 text-xs font-semibold"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  Confirm
                </button>
              </div>
            ))}
          </motion.section>
        )}

        {/* Upcoming Deadlines (expandable) */}
        <motion.section variants={cardVariants} className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="heading-card" style={{ color: 'var(--text-primary)' }}>
              Upcoming deadlines
            </h2>
            <button
              type="button"
              onClick={onOpenVoiceTask}
              className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold"
              style={{ color: 'var(--accent-text)' }}
            >
              <Mic className="h-3.5 w-3.5" />
              Add by voice
            </button>
          </div>
          {data.upcomingDeadlines.length === 0 ? (
            <div className="rounded-2xl border p-5 text-center text-xs" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              No upcoming reminders.
            </div>
          ) : (
            <div className="space-y-2">
              {data.upcomingDeadlines.map((r) => {
                const isExpanded = expandedCardId === `rem_${r.id}`;
                return (
                  <div key={r.id} className="overflow-hidden rounded-2xl border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <button
                      type="button"
                      onClick={() => toggleExpand(`rem_${r.id}`)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                          <Bell className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[14.5px] font-medium" style={{ color: 'var(--text-primary)' }}>
                            {r.title}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                            <Clock className="h-3 w-3" />
                            {formatShortDate(r.date)} · {formatTime12h(r.time)}
                          </div>
                        </div>
                      </div>
                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} />
                    </button>
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                            <span style={{ color: 'var(--text-secondary)' }}>
                              {r.notes || `Repeat: ${r.repeat}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => onToggleReminderDone(r.id)}
                              className="min-h-[38px] rounded-full border px-3.5 font-medium"
                              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                            >
                              Mark done
                            </button>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )}
        </motion.section>

        {/* Recent Activity */}
        <motion.section variants={cardVariants} className="space-y-3">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="heading-card" style={{ color: 'var(--text-primary)' }}>
              Recent activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="min-h-[36px] text-xs font-semibold"
              style={{ color: 'var(--accent-text)' }}
            >
              History
            </button>
          </div>
          {data.activity.length === 0 ? (
            <div className="rounded-2xl border p-5 text-center text-xs" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              Start a chat or complete a task to see live activity here.
            </div>
          ) : (
            <div className="divide-y rounded-2xl border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              {data.activity.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.target)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <Activity className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-text)' }} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium capitalize" style={{ color: 'var(--text-primary)' }}>
                      {item.title}
                    </div>
                    <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                      {item.detail}
                    </div>
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatMessageTime(item.time)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </motion.section>
      </motion.div>

      {/* Floating AI Assistant Button (anchored cleanly above mobile BottomNav; sleek circle on narrow phones) */}
      <motion.button
        type="button"
        initial={{ scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 440, damping: 28, delay: 0.04 }}
        whileTap={{ scale: 0.92 }}
        onClick={() => onNavigate('chat')}
        aria-label="Open SHIELD AI assistant"
        className="fixed bottom-[calc(82px+env(safe-area-inset-bottom,0px))] right-[calc(0.875rem+env(safe-area-inset-right,0px))] z-30 inline-flex h-12 w-12 items-center justify-center gap-2 rounded-full font-display text-sm font-bold sm:h-13 sm:w-auto sm:px-5 lg:bottom-6 lg:right-[calc(1.5rem+env(safe-area-inset-right,0px))]"
        style={{
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-ink)',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.28)',
        }}
      >
        <MessageCircle className="h-5 w-5" strokeWidth={2.4} />
        <span className="hidden sm:inline">Ask SHIELD</span>
      </motion.button>
    </div>
  );
}

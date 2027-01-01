import { useDeferredValue, useMemo, useState } from 'react';
import { motion, useMotionValue, useTransform } from 'framer-motion';
import {
  Calendar,
  Check,
  Clock,
  GitBranch,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Priority, TaskDependency, TaskItem } from '../types/wakeel';
import { formatShortDate, formatTime12h, todayISO } from '../lib/date';
import { analyzeDependencyGraph } from '../lib/dependencies';
import { computePriorityFromDeadline, parseVoiceTask } from '../lib/multilingual';
import { Modal } from './Modal';
import { TaskDetailSheet } from './TaskDetailSheet';
import { CompletionBurst } from './MotionPrimitives';
import { SHIELD_SPRING, STAGGER_CONTAINER, STAGGER_ITEM } from '../lib/motion';

interface SwipeableTaskCardProps {
  task: TaskItem;
  isOverdue: boolean;
  isBlocked: boolean;
  prereqCount: number;
  burstActive: boolean;
  onSelect: () => void;
  onComplete: () => void;
  onConfirm: () => void;
  onReject: () => void;
  onDelete: () => void;
}

function SwipeableTaskCard({
  task,
  isOverdue,
  isBlocked,
  prereqCount,
  burstActive,
  onSelect,
  onComplete,
  onConfirm,
  onReject,
  onDelete,
}: SwipeableTaskCardProps) {
  const isPending = task.reviewStatus === 'pending';
  const x = useMotionValue(0);
  const doneOpacity = useTransform(x, [10, 72], [0, 1]);
  const deleteOpacity = useTransform(x, [-72, -10], [1, 0]);
  const underlayOpacity = useTransform(x, [-24, 0, 24], [1, 0, 1]);

  return (
    <motion.div
      variants={STAGGER_ITEM}
      layout
      transition={SHIELD_SPRING}
      className="relative overflow-hidden rounded-2xl"
    >
      {!isPending && (
        <motion.div
          className="pointer-events-none absolute inset-0 flex items-center justify-between px-5 text-xs font-semibold"
          style={{ backgroundColor: 'var(--bg-elevated)', opacity: underlayOpacity }}
          aria-hidden="true"
        >
          <motion.span
            className="inline-flex items-center gap-1.5"
            style={{ color: 'var(--accent-text)', opacity: doneOpacity }}
          >
            <Check className="h-4 w-4" strokeWidth={2.5} />
            Done
          </motion.span>
          <motion.span
            className="inline-flex items-center gap-1.5"
            style={{ color: 'var(--text-muted)', opacity: deleteOpacity }}
          >
            Delete
            <Trash2 className="h-4 w-4" />
          </motion.span>
        </motion.div>
      )}

      <motion.div
        drag={!isPending ? 'x' : false}
        style={{
          x,
          backgroundColor: 'var(--bg-surface)',
          borderColor: isOverdue || isBlocked ? 'var(--border-strong)' : 'var(--border-subtle)',
        }}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.32}
        onDragEnd={(_, info) => {
          if (info.offset.x > 85) onComplete();
          if (info.offset.x < -85) onDelete();
        }}
        className="relative rounded-2xl border"
      >
        <div className="flex items-center gap-2 px-3 py-3">
          {!isPending ? (
            <motion.button
              type="button"
              whileTap={{ scale: 0.8 }}
              onClick={onComplete}
              aria-label={task.completed ? 'Mark incomplete' : 'Mark complete'}
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            >
              <CompletionBurst active={burstActive} />
              <span
                className="flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors"
                style={{
                  backgroundColor: task.completed ? 'var(--accent)' : 'transparent',
                  borderColor: task.completed
                    ? 'var(--accent)'
                    : task.priority === 'high'
                    ? 'var(--accent)'
                    : 'var(--border-strong)',
                  color: 'var(--accent-ink)',
                }}
              >
                {task.completed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
            </motion.button>
          ) : (
            <span
              className="ml-3 mr-1 h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: 'var(--accent)' }}
            />
          )}

          <button
            type="button"
            onClick={onSelect}
            className="min-w-0 flex-1 py-1 text-left"
          >
            <div
              className={`truncate text-[13.5px] font-semibold leading-snug sm:text-[15px] ${task.completed ? 'line-through' : ''}`}
              style={{ color: task.completed ? 'var(--text-muted)' : 'var(--text-primary)' }}
            >
              {task.title}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums sm:text-[11.5px]">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                style={{
                  backgroundColor: isOverdue ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  color: isOverdue ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                <Calendar className="h-3 w-3" />
                {formatShortDate(task.dueDate)}
              </span>
              {task.dueTime && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}
                >
                  <Clock className="h-3 w-3" />
                  {formatTime12h(task.dueTime)}
                </span>
              )}
              <span
                className="rounded-full px-2 py-0.5 capitalize font-semibold"
                style={{
                  backgroundColor:
                    task.priority === 'high' ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  color: task.priority === 'high' ? 'var(--accent-text)' : 'var(--text-muted)',
                }}
              >
                {task.priority}
              </span>
              {(isBlocked || prereqCount > 0) && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
                >
                  <GitBranch className="h-3 w-3" />
                  {isBlocked ? 'Blocked' : `${prereqCount} link`}
                </span>
              )}
            </div>
          </button>

          {isPending && (
            <div className="flex shrink-0 items-center gap-1 pr-1">
              <button
                type="button"
                onClick={onConfirm}
                aria-label="Confirm task"
                className="flex h-10 w-10 items-center justify-center rounded-full"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                <Check className="h-4 w-4" strokeWidth={2.5} />
              </button>
              <button
                type="button"
                onClick={onReject}
                aria-label="Reject task"
                className="flex h-10 w-10 items-center justify-center rounded-full border"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

interface TasksViewProps {
  tasks: TaskItem[];
  dependencies?: TaskDependency[];
  defaultCategory: string;
  defaultPriority: Priority;
  onCreateTask: (task: {
    title: string;
    notes?: string;
    dueDate?: string;
    dueTime?: string;
    durationMinutes?: number;
    priority: Priority;
    category: string;
  }) => void;
  onToggleTask: (id: string) => void;
  onUpdateTask: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onConfirmTask: (id: string) => void;
  onRejectTask: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onClearCompleted: () => void;
  onConvertToReminder: (task: TaskItem) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenVoiceTask: () => void;
  onAddDependency?: (taskId: string, dependsOnTaskId: string) => void;
}

export function TasksView({
  tasks,
  dependencies = [],
  defaultCategory,
  defaultPriority,
  onCreateTask,
  onToggleTask,
  onUpdateTask,
  onConfirmTask,
  onRejectTask,
  onDeleteTask,
  onClearCompleted,
  onConvertToReminder,
  onOpenConversation,
  onAddDependency,
}: TasksViewProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [burstTaskId, setBurstTaskId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [formTitle, setFormTitle] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formDate, setFormDate] = useState(todayISO());
  const [formTime, setFormTime] = useState('');
  const [formDuration, setFormDuration] = useState('');
  const [formPriority, setFormPriority] = useState<Priority>(defaultPriority);
  const [formCategory, setFormCategory] = useState(defaultCategory);

  const graph = useMemo(() => analyzeDependencyGraph(tasks, dependencies), [tasks, dependencies]);
  const blockedSet = useMemo(() => new Set(graph.blockedTaskIds), [graph.blockedTaskIds]);

  const sections = useMemo(() => {
    const today = todayISO();
    const q = deferredSearch.trim().toLowerCase();

    const filtered = tasks.filter((t) => {
      if (t.reviewStatus === 'rejected') return false;
      if (t.repeat === 'daily' || t.repeat === 'weekdays') return false;
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (q && !`${t.title} ${t.notes ?? ''} ${t.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const sortDue = (a: TaskItem, b: TaskItem) => {
      const ad = a.dueDate ?? '9999-12-31';
      const bd = b.dueDate ?? '9999-12-31';
      if (ad !== bd) return ad.localeCompare(bd);
      return (a.dueTime ?? '23:59').localeCompare(b.dueTime ?? '23:59');
    };

    const overdue = filtered
      .filter((t) => t.reviewStatus === 'confirmed' && !t.completed && t.dueDate && t.dueDate < today)
      .sort(sortDue);
    const todayList = filtered
      .filter((t) => t.reviewStatus === 'confirmed' && !t.completed && t.dueDate === today)
      .sort(sortDue);
    const upcoming = filtered
      .filter(
        (t) =>
          t.reviewStatus === 'confirmed' &&
          !t.completed &&
          (!t.dueDate || t.dueDate > today)
      )
      .sort(sortDue);
    const pending = filtered.filter((t) => t.reviewStatus === 'pending').sort(sortDue);
    const completed = filtered
      .filter((t) => t.reviewStatus === 'confirmed' && t.completed)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    return { overdue, todayList, upcoming, pending, completed };
  }, [tasks, deferredSearch, priorityFilter]);

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  );

  const triggerComplete = (task: TaskItem) => {
    if (!task.completed) {
      setBurstTaskId(task.id);
      window.setTimeout(() => setBurstTaskId((prev) => (prev === task.id ? null : prev)), 460);
    }
    onToggleTask(task.id);
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;
    const parsed = parseVoiceTask(formTitle);
    const hasSpokenTime = Boolean(parsed.dueTime || parsed.durationMinutes);
    const finalDate = (hasSpokenTime ? parsed.dueDate : undefined) || formDate || undefined;
    const finalTime = formTime || parsed.dueTime || undefined;
    const finalTitle = hasSpokenTime && parsed.title ? parsed.title : formTitle.trim();
    const finalPriority =
      finalDate || finalTime
        ? computePriorityFromDeadline(finalDate, finalTime, formPriority)
        : formPriority;
    onCreateTask({
      title: finalTitle,
      notes: formNotes.trim() || undefined,
      dueDate: finalDate,
      dueTime: finalTime,
      durationMinutes: formDuration ? Math.max(1, Number(formDuration)) : parsed.durationMinutes,
      priority: finalPriority,
      category: formCategory.trim() || 'General',
    });
    setFormTitle('');
    setFormNotes('');
    setFormTime('');
    setFormDuration('');
    setCreateOpen(false);
  };

  const renderTaskCard = (task: TaskItem, isOverdue = false) => (
    <SwipeableTaskCard
      key={task.id}
      task={task}
      isOverdue={isOverdue}
      isBlocked={!task.completed && blockedSet.has(task.id)}
      prereqCount={dependencies.filter((d) => d.taskId === task.id).length}
      burstActive={burstTaskId === task.id}
      onSelect={() => setSelectedTaskId(task.id)}
      onComplete={() => triggerComplete(task)}
      onConfirm={() => onConfirmTask(task.id)}
      onReject={() => onRejectTask(task.id)}
      onDelete={() => onDeleteTask(task.id)}
    />
  );

  const groups: Array<{ key: string; title: string; items: TaskItem[]; overdue?: boolean }> = [
    { key: 'overdue', title: 'Overdue', items: sections.overdue, overdue: true },
    { key: 'today', title: "Today's tasks", items: sections.todayList },
    { key: 'pending', title: 'Needs review', items: sections.pending },
    { key: 'upcoming', title: 'Upcoming', items: sections.upcoming },
    { key: 'completed', title: 'Completed', items: sections.completed },
  ].filter((g) => g.items.length > 0);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-4 sm:px-6 wakeel-scroll">
      <div className="mx-auto max-w-xl space-y-5">
        {/* Heading + quick create */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="heading-hero" style={{ color: 'var(--text-primary)' }}>
              Tasks
            </h1>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Tap any card for details · swipe right to complete.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={() => setCreateOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus className="h-4.5 w-4.5" strokeWidth={2.5} />
              Add
            </motion.button>
          </div>
        </div>

        {/* Search */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks, notes, or categories…"
            className="min-h-[46px] w-full rounded-2xl border py-2 pl-10 pr-3 text-[14.5px] outline-none focus:border-[var(--accent)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {/* Priority Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          {(['all', 'high', 'medium', 'low'] as const).map((p) => {
            const active = priorityFilter === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPriorityFilter(p)}
                className="min-h-[38px] shrink-0 rounded-full border px-3.5 text-xs font-semibold capitalize transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  color: active ? 'var(--accent-text)' : 'var(--text-secondary)',
                }}
              >
                {p === 'all' ? 'All priorities' : `${p} priority`}
              </button>
            );
          })}
        </div>

        {/* Grouped Sections */}
        {groups.length === 0 ? (
          <div
            className="rounded-3xl border px-6 py-12 text-center"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
          >
            <p className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>
              No matching tasks
            </p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Try another filter or add a new task by voice or text.
            </p>
          </div>
        ) : (
          <motion.div
            variants={STAGGER_CONTAINER}
            initial="hidden"
            animate="visible"
            className="space-y-6"
          >
            {groups.map((group) => (
              <section key={group.key} className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h2
                    className="font-display text-[13.5px] font-bold tracking-tight sm:text-[15px]"
                    style={{ color: group.overdue ? 'var(--accent-text)' : 'var(--text-secondary)' }}
                  >
                    {group.title}{' '}
                    <span className="ml-1 text-xs font-semibold tabular-nums opacity-75">
                      {group.items.length}
                    </span>
                  </h2>
                  {group.key === 'completed' && (
                    <button
                      type="button"
                      onClick={onClearCompleted}
                      className="text-xs font-medium hover:underline"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {group.items.map((t) => renderTaskCard(t, group.overdue))}
                </div>
              </section>
            ))}
          </motion.div>
        )}
      </div>

      {/* Animated Task Detail Bottom Sheet */}
      <TaskDetailSheet
        task={selectedTask}
        allTasks={tasks}
        dependencies={dependencies}
        onClose={() => setSelectedTaskId(null)}
        onSave={onUpdateTask}
        onToggleComplete={(id) => {
          const target = tasks.find((t) => t.id === id);
          if (target) triggerComplete(target);
        }}
        onDelete={onDeleteTask}
        onConvertToReminder={onConvertToReminder}
        onOpenConversation={onOpenConversation}
        onSelectTask={(nextId) => setSelectedTaskId(nextId)}
        onAddDependency={onAddDependency}
      />

      {/* New Task Bottom Sheet */}
      <Modal open={createOpen} title="New task" onClose={() => setCreateOpen(false)}>
        <form onSubmit={handleCreateSubmit} className="space-y-3.5">
          <input
            type="text"
            required
            value={formTitle}
            onChange={(e) => {
              const val = e.target.value;
              setFormTitle(val);
              const parsed = parseVoiceTask(val);
              if (parsed.dueDate) setFormDate(parsed.dueDate);
              if (parsed.dueTime) {
                setFormTime(parsed.dueTime);
                setFormPriority(computePriorityFromDeadline(parsed.dueDate || formDate, parsed.dueTime, formPriority));
              }
            }}
            placeholder="What needs to get done?"
            className="min-h-[48px] w-full rounded-2xl border px-3.5 text-[15px] outline-none focus:border-[var(--accent)]"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="date"
              value={formDate}
              onChange={(e) => {
                const next = e.target.value;
                setFormDate(next);
                if (next) setFormPriority(computePriorityFromDeadline(next, formTime || undefined, formPriority));
              }}
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
            <input
              type="time"
              value={formTime}
              onChange={(e) => {
                const next = e.target.value;
                setFormTime(next);
                if (next) setFormPriority(computePriorityFromDeadline(formDate || undefined, next, formPriority));
              }}
              className="min-h-[44px] rounded-2xl border px-3 text-xs outline-none"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <select value={formPriority} onChange={(e) => setFormPriority(e.target.value as Priority)} className="min-h-[44px] rounded-2xl border px-2.5 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
              <option value="low">Low priority</option>
              <option value="medium">Medium priority</option>
              <option value="high">High priority</option>
            </select>
            <input type="number" min={1} placeholder="Duration (min)" value={formDuration} onChange={(e) => setFormDuration(e.target.value)} className="min-h-[44px] rounded-2xl border px-2.5 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
            <input type="text" value={formCategory} onChange={(e) => setFormCategory(e.target.value)} placeholder="Category" className="col-span-2 min-h-[44px] rounded-2xl border px-3 text-xs outline-none sm:col-span-1" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
          </div>
          <textarea rows={2} value={formNotes} onChange={(e) => setFormNotes(e.target.value)} placeholder="Notes (optional)" className="w-full resize-none rounded-2xl border px-3.5 py-2.5 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
          <button type="submit" className="min-h-[48px] w-full rounded-full text-sm font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
            Save task
          </button>
        </form>
      </Modal>
    </div>
  );
}

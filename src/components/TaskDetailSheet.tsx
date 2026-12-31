import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellPlus,
  Check,
  GitBranch,
  MessageCircle,
  Trash2,
} from 'lucide-react';
import type { Priority, TaskDependency, TaskItem } from '../types/wakeel';
import { formatShortDate } from '../lib/date';
import { BottomSheet } from './BottomSheet';

interface TaskDetailSheetProps {
  task: TaskItem | null;
  allTasks: TaskItem[];
  dependencies: TaskDependency[];
  onClose: () => void;
  onSave: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onToggleComplete: (id: string) => void;
  onDelete: (id: string) => void;
  onConvertToReminder?: (task: TaskItem) => void;
  onOpenConversation?: (conversationId: string) => void;
  onSelectTask?: (taskId: string) => void;
  onAddDependency?: (taskId: string, dependsOnTaskId: string) => void;
}

export function TaskDetailSheet({
  task,
  allTasks,
  dependencies,
  onClose,
  onSave,
  onToggleComplete,
  onDelete,
  onConvertToReminder,
  onOpenConversation,
  onSelectTask,
  onAddDependency,
}: TaskDetailSheetProps) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [category, setCategory] = useState('General');
  const [newPrereqId, setNewPrereqId] = useState('');

  useEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setNotes(task.notes ?? '');
    setDueDate(task.dueDate ?? '');
    setDueTime(task.dueTime ?? '');
    setDurationMinutes(task.durationMinutes ? String(task.durationMinutes) : '');
    setPriority(task.priority);
    setCategory(task.category);
    setNewPrereqId('');
  }, [task]);

  if (!task) return null;

  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const prereqs = dependencies
    .filter((d) => d.taskId === task.id)
    .map((d) => ({ edge: d, node: taskMap.get(d.dependsOnTaskId) }))
    .filter((x): x is { edge: TaskDependency; node: TaskItem } => Boolean(x.node));

  const dependents = dependencies
    .filter((d) => d.dependsOnTaskId === task.id)
    .map((d) => ({ edge: d, node: taskMap.get(d.taskId) }))
    .filter((x): x is { edge: TaskDependency; node: TaskItem } => Boolean(x.node));

  const openBlockers = prereqs.filter((p) => !p.node.completed);
  const candidatePrereqs = allTasks.filter(
    (t) => t.id !== task.id && t.reviewStatus !== 'rejected' && !prereqs.some((p) => p.node.id === t.id)
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onSave(
      task.id,
      {
        title: title.trim(),
        notes: notes.trim() || undefined,
        dueDate: dueDate || undefined,
        dueTime: dueTime || undefined,
        durationMinutes: durationMinutes ? Math.max(1, Number(durationMinutes)) : undefined,
        priority,
        category: category.trim() || 'General',
      },
      task.reviewStatus === 'pending'
    );
    onClose();
  };

  return (
    <BottomSheet
      open={Boolean(task)}
      title={task.completed ? 'Completed task' : task.reviewStatus === 'pending' ? 'Review task' : 'Task details'}
      description={
        openBlockers.length > 0
          ? `Blocked by ${openBlockers.length} incomplete prerequisite${openBlockers.length === 1 ? '' : 's'}.`
          : task.sourceLabel
          ? `Source: ${task.sourceLabel}`
          : undefined
      }
      onClose={onClose}
    >
      <div className="space-y-4">
        {/* Blocked callout + suggested next step */}
        {!task.completed && openBlockers.length > 0 && (
          <div
            className="space-y-2 rounded-2xl border p-3.5 text-xs"
            style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
          >
            <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--accent-text)' }}>
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Blocked — suggested next step
            </div>
            <p style={{ color: 'var(--text-primary)' }}>
              Complete <strong>{openBlockers[0].node.title}</strong> first
              {openBlockers[0].node.dueDate ? ` (due ${formatShortDate(openBlockers[0].node.dueDate)})` : ''} to unblock this task.
            </p>
            {onSelectTask && (
              <button
                type="button"
                onClick={() => onSelectTask(openBlockers[0].node.id)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11.5px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Open prerequisite
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        {/* Dependencies summary */}
        {(prereqs.length > 0 || dependents.length > 0 || onAddDependency) && (
          <div
            className="space-y-2.5 rounded-2xl border p-3.5 text-xs"
            style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <GitBranch className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              Dependencies
            </div>
            {prereqs.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Depends on</div>
                {prereqs.map((p) => (
                  <button
                    key={p.edge.id}
                    type="button"
                    onClick={() => onSelectTask?.(p.node.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                    style={{ backgroundColor: 'var(--bg-surface)' }}
                  >
                    <span className={`truncate font-medium ${p.node.completed ? 'line-through' : ''}`} style={{ color: p.node.completed ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                      {p.node.title}
                    </span>
                    <span className="shrink-0 text-[10.5px]" style={{ color: p.node.completed ? 'var(--accent-text)' : 'var(--text-muted)' }}>
                      {p.node.completed ? 'Done' : 'Pending'}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {dependents.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Unlocks next</div>
                {dependents.map((d) => (
                  <button
                    key={d.edge.id}
                    type="button"
                    onClick={() => onSelectTask?.(d.node.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                    style={{ backgroundColor: 'var(--bg-surface)' }}
                  >
                    <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
                      {d.node.title}
                    </span>
                    <ArrowRight className="h-3 w-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                  </button>
                ))}
              </div>
            )}
            {onAddDependency && candidatePrereqs.length > 0 && (
              <div className="flex gap-1.5 pt-1">
                <select
                  value={newPrereqId}
                  onChange={(e) => setNewPrereqId(e.target.value)}
                  aria-label="Add prerequisite"
                  className="min-h-[38px] min-w-0 flex-1 rounded-xl border px-2 text-xs outline-none"
                  style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
                >
                  <option value="">Link prerequisite…</option>
                  {candidatePrereqs.map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!newPrereqId}
                  onClick={() => {
                    onAddDependency(task.id, newPrereqId);
                    setNewPrereqId('');
                  }}
                  className="min-h-[38px] rounded-xl px-3 text-xs font-semibold disabled:opacity-40"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  Link
                </button>
              </div>
            )}
          </div>
        )}

        {/* Editable fields */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="min-h-[46px] w-full rounded-2xl border px-3.5 text-[15px] outline-none focus:border-[var(--accent)]"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Due date</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border px-3 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Time</label>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border px-3 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Priority</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="min-h-[44px] w-full rounded-2xl border px-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Duration (min)</label>
              <input
                type="number"
                min={1}
                placeholder="45"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border px-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Category</label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="min-h-[44px] w-full rounded-2xl border px-2.5 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes…"
              className="w-full resize-none rounded-2xl border px-3.5 py-2.5 text-xs outline-none focus:border-[var(--accent)]"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            />
          </div>

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-full text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            {task.reviewStatus === 'pending' ? 'Save & confirm task' : 'Save changes'}
          </button>
        </form>

        {/* Secondary actions */}
        <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--border-subtle)' }}>
          {task.reviewStatus !== 'pending' && (
            <button
              type="button"
              onClick={() => {
                onToggleComplete(task.id);
                onClose();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <Check className="h-3.5 w-3.5" />
              {task.completed ? 'Reopen' : 'Mark done'}
            </button>
          )}
          {onConvertToReminder && (
            <button
              type="button"
              onClick={() => {
                onConvertToReminder(task);
                onClose();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <BellPlus className="h-3.5 w-3.5" />
              Add reminder
            </button>
          )}
          {task.conversationId && onOpenConversation && (
            <button
              type="button"
              onClick={() => {
                onOpenConversation(task.conversationId!);
                onClose();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Chat
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onDelete(task.id);
              onClose();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

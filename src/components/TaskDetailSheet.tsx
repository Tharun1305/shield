import { useEffect, useState } from 'react';
import {
  BellPlus,
  Check,
  MessageCircle,
  Trash2,
} from 'lucide-react';
import type { Priority, TaskDependency, TaskItem } from '../types/wakeel';
import { computePriorityFromDeadline, parseVoiceTask } from '../lib/multilingual';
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
  onClose,
  onSave,
  onToggleComplete,
  onDelete,
  onConvertToReminder,
  onOpenConversation,
}: TaskDetailSheetProps) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [category, setCategory] = useState('General');

  useEffect(() => {
    if (!task) return;
    const parsedFromTitle = !task.dueDate || !task.dueTime ? parseVoiceTask(task.title) : null;
    const nextDate = task.dueDate || parsedFromTitle?.dueDate || '';
    const nextTime = task.dueTime || parsedFromTitle?.dueTime || '';
    setTitle(task.title);
    setNotes(task.notes ?? '');
    setDueDate(nextDate);
    setDueTime(nextTime);
    setDurationMinutes(task.durationMinutes ? String(task.durationMinutes) : '');
    setPriority(
      nextDate && nextTime
        ? computePriorityFromDeadline(nextDate, nextTime, task.priority)
        : task.priority
    );
    setCategory(task.category);
  }, [task]);

  if (!task) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const parsed = (!dueDate || !dueTime) ? parseVoiceTask(title) : null;
    const finalDate = dueDate || parsed?.dueDate || '';
    const finalTime = dueTime || parsed?.dueTime || '';
    const finalPriority =
      finalDate || finalTime
        ? computePriorityFromDeadline(finalDate || undefined, finalTime || undefined, priority)
        : priority;
    onSave(
      task.id,
      {
        title: title.trim(),
        notes: notes.trim() || undefined,
        dueDate: finalDate || undefined,
        dueTime: finalTime || undefined,
        durationMinutes: durationMinutes ? Math.max(1, Number(durationMinutes)) : undefined,
        priority: finalPriority,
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
      description={task.sourceLabel ? `Source: ${task.sourceLabel}` : undefined}
      onClose={onClose}
    >
      <div className="space-y-4">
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
                onChange={(e) => {
                  const next = e.target.value;
                  setDueDate(next);
                  if (next) {
                    setPriority(computePriorityFromDeadline(next, dueTime || undefined, priority));
                  }
                }}
                className="min-h-[44px] w-full rounded-2xl border px-3 text-xs outline-none"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Time</label>
              <input
                type="time"
                value={dueTime}
                onChange={(e) => {
                  const next = e.target.value;
                  setDueTime(next);
                  if (next) {
                    setPriority(computePriorityFromDeadline(dueDate || undefined, next, priority));
                  }
                }}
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

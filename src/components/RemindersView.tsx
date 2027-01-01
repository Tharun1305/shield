import { useMemo, useState } from 'react';
import {
  Bell,
  Check,
  Clock,
  MessageSquare,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Reminder, RepeatCadence } from '../types/wakeel';
import {
  formatShortDate,
  formatTime12h,
  offsetDateISO,
  todayISO,
} from '../lib/date';
import { Modal } from './Modal';

type ReminderTab = 'upcoming' | 'pending' | 'done' | 'all';

interface RemindersViewProps {
  reminders: Reminder[];
  onCreateReminder: (data: {
    title: string;
    notes?: string;
    date: string;
    time: string;
    repeat: RepeatCadence;
  }) => void;
  onUpdateReminder: (id: string, patch: Partial<Reminder>, confirm?: boolean) => void;
  onToggleDone: (id: string) => void;
  onSnoozeTomorrow: (id: string) => void;
  onConfirmReminder: (id: string) => void;
  onRejectReminder: (id: string) => void;
  onDeleteReminder: (id: string) => void;
  onOpenConversation: (conversationId: string) => void;
}

const REPEAT_LABELS: Record<RepeatCadence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
};

export function RemindersView({
  reminders,
  onCreateReminder,
  onUpdateReminder,
  onToggleDone,
  onSnoozeTomorrow,
  onConfirmReminder,
  onRejectReminder,
  onDeleteReminder,
  onOpenConversation,
}: RemindersViewProps) {
  const [tab, setTab] = useState<ReminderTab>('upcoming');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Reminder | null>(null);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(offsetDateISO(1));
  const [time, setTime] = useState('09:00');
  const [repeat, setRepeat] = useState<RepeatCadence>('none');

  const nonDailyReminders = useMemo(
    () => reminders.filter((r) => r.repeat !== 'daily' && r.repeat !== 'weekdays'),
    [reminders]
  );

  const counts = useMemo(
    () => ({
      upcoming: nonDailyReminders.filter((r) => r.reviewStatus === 'confirmed' && !r.done).length,
      pending: nonDailyReminders.filter((r) => r.reviewStatus === 'pending').length,
      done: nonDailyReminders.filter((r) => r.reviewStatus === 'confirmed' && r.done).length,
      all: nonDailyReminders.filter((r) => r.reviewStatus !== 'rejected').length,
    }),
    [nonDailyReminders]
  );

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const today = todayISO();
    const tomorrow = offsetDateISO(1);

    const list = nonDailyReminders
      .filter((r) => {
        if (r.reviewStatus === 'rejected') return false;
        if (tab === 'upcoming' && (r.reviewStatus !== 'confirmed' || r.done)) return false;
        if (tab === 'pending' && r.reviewStatus !== 'pending') return false;
        if (tab === 'done' && (r.reviewStatus !== 'confirmed' || !r.done)) return false;
        if (q && !`${r.title} ${r.notes ?? ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

    if (tab !== 'upcoming') {
      return [{ label: tab === 'pending' ? 'Awaiting confirmation' : tab === 'done' ? 'Completed' : 'All reminders', items: list }].filter(
        (g) => g.items.length > 0
      );
    }

    const buckets: Array<{ label: string; items: Reminder[] }> = [
      { label: 'Overdue', items: [] },
      { label: 'Today', items: [] },
      { label: 'Tomorrow', items: [] },
      { label: 'Upcoming', items: [] },
    ];
    for (const r of list) {
      if (r.date < today) buckets[0].items.push(r);
      else if (r.date === today) buckets[1].items.push(r);
      else if (r.date === tomorrow) buckets[2].items.push(r);
      else buckets[3].items.push(r);
    }
    return buckets.filter((b) => b.items.length > 0);
  }, [reminders, tab, search]);

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setNotes('');
    setDate(offsetDateISO(1));
    setTime('09:00');
    setRepeat('none');
    setModalOpen(true);
  };

  const openEdit = (r: Reminder) => {
    setEditing(r);
    setTitle(r.title);
    setNotes(r.notes ?? '');
    setDate(r.date);
    setTime(r.time);
    setRepeat(r.repeat);
    setModalOpen(true);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (editing) {
      onUpdateReminder(
        editing.id,
        { title: title.trim(), notes: notes.trim() || undefined, date, time, repeat },
        editing.reviewStatus === 'pending'
      );
    } else {
      onCreateReminder({
        title: title.trim(),
        notes: notes.trim() || undefined,
        date,
        time,
        repeat,
      });
    }
    setModalOpen(false);
  };

  const tabs: Array<{ id: ReminderTab; label: string; count: number }> = [
    { id: 'upcoming', label: 'Upcoming', count: counts.upcoming },
    { id: 'pending', label: 'Pending review', count: counts.pending },
    { id: 'done', label: 'Done', count: counts.done },
    { id: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-4xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              className="text-xl font-semibold tracking-tight"
              style={{ color: 'var(--text-primary)' }}
            >
              Reminders
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Keep follow-ups and time-sensitive check-ins organized in one place.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--btn-primary-bg)',
              color: 'var(--btn-primary-text)',
            }}
          >
            <Plus className="h-4 w-4" />
            Add reminder
          </button>
        </div>

        {/* Tabs */}
        <div
          className="mt-6 flex items-center gap-1 overflow-x-auto border-b"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="relative inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm"
                style={{
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  fontWeight: active ? 500 : 400,
                }}
              >
                {item.label}
                <span
                  className="rounded px-1.5 py-0.5 text-[11px] tabular-nums"
                  style={{
                    backgroundColor: active ? 'var(--bg-elevated)' : 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {item.count}
                </span>
                {active && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[2px]"
                    style={{ backgroundColor: 'var(--text-primary)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Search */}
        <div className="relative mt-4">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--text-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reminders…"
            aria-label="Search reminders"
            className="w-full rounded-lg border py-2 pl-9 pr-3 text-sm outline-none focus:border-[var(--border-strong)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        {/* Groups */}
        <div className="mt-5 space-y-6">
          {grouped.length === 0 ? (
            <div
              className="rounded-xl border px-6 py-12 text-center"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <Bell className="mx-auto mb-2 h-5 w-5" style={{ color: 'var(--text-muted)' }} />
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                No reminders here
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                Add a reminder above or say "Remind me to…" in a conversation.
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <section key={group.label}>
                <h3
                  className="mb-2 px-0.5 text-xs font-medium uppercase tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {group.label}
                </h3>
                <div
                  className="divide-y rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {group.items.map((r) => {
                    const isPending = r.reviewStatus === 'pending';
                    return (
                      <div
                        key={r.id}
                        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          {!isPending ? (
                            <button
                              type="button"
                              onClick={() => onToggleDone(r.id)}
                              aria-label={r.done ? 'Mark reminder active' : 'Mark reminder done'}
                              className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border"
                              style={{
                                backgroundColor: r.done ? 'var(--btn-primary-bg)' : 'transparent',
                                borderColor: r.done
                                  ? 'var(--btn-primary-bg)'
                                  : 'var(--border-strong)',
                                color: 'var(--btn-primary-text)',
                              }}
                            >
                              {r.done && <Check className="h-3 w-3 stroke-[2.5]" />}
                            </button>
                          ) : (
                            <Bell
                              className="mt-0.5 h-4 w-4 shrink-0"
                              style={{ color: 'var(--text-secondary)' }}
                            />
                          )}

                          <div className="min-w-0">
                            <div
                              className={`text-sm font-medium ${r.done ? 'line-through' : ''}`}
                              style={{
                                color: r.done ? 'var(--text-muted)' : 'var(--text-primary)',
                              }}
                            >
                              {r.title}
                            </div>
                            {r.notes && (
                              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                                {r.notes}
                              </p>
                            )}
                            <div
                              className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" />
                                {formatShortDate(r.date)} · {formatTime12h(r.time)}
                              </span>
                              {r.repeat !== 'none' && (
                                <span className="inline-flex items-center gap-1">
                                  <Repeat className="h-3 w-3" />
                                  {REPEAT_LABELS[r.repeat]}
                                </span>
                              )}
                              {r.conversationId && (
                                <button
                                  type="button"
                                  onClick={() => onOpenConversation(r.conversationId!)}
                                  className="inline-flex items-center gap-1 hover:underline"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  Source chat
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                          {isPending ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onConfirmReminder(r.id)}
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium hover:opacity-90"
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
                                onClick={() => openEdit(r)}
                                className="rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                                style={{
                                  borderColor: 'var(--border-strong)',
                                  color: 'var(--text-primary)',
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => onRejectReminder(r.id)}
                                className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs hover:bg-[var(--bg-hover)]"
                                style={{
                                  borderColor: 'var(--border-subtle)',
                                  color: 'var(--text-secondary)',
                                }}
                              >
                                <X className="h-3.5 w-3.5" />
                                Reject
                              </button>
                            </>
                          ) : (
                            <>
                              {!r.done && (
                                <button
                                  type="button"
                                  onClick={() => onSnoozeTomorrow(r.id)}
                                  className="rounded-lg border px-2.5 py-1 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                                  style={{
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)',
                                  }}
                                >
                                  Snooze +1d
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEdit(r)}
                                aria-label={`Edit ${r.title}`}
                                className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteReminder(r.id)}
                                aria-label={`Delete ${r.title}`}
                                className="rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={editing ? 'Edit reminder' : 'Add reminder'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={submitForm} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Reminder
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Call Daniel about updated timeline"
              className="w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Date
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border px-2.5 py-2 text-sm outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Time
              </label>
              <input
                type="time"
                required
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-lg border px-2.5 py-2 text-sm outline-none"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Repeat
              </label>
              <select
                value={repeat}
                onChange={(e) => setRepeat(e.target.value as RepeatCadence)}
                className="w-full rounded-lg border px-2.5 py-2 text-sm outline-none"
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

          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
              Notes
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional note"
              className="w-full resize-none rounded-lg border px-3 py-2 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border px-3.5 py-2 text-sm font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg px-4 py-2 text-sm font-medium hover:opacity-90"
              style={{
                backgroundColor: 'var(--btn-primary-bg)',
                color: 'var(--btn-primary-text)',
              }}
            >
              {editing ? 'Save changes' : 'Add reminder'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

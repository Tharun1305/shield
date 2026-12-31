import { useMemo, useState } from 'react';
import { Calendar, Check, Clock, Download, Plus, Trash2 } from 'lucide-react';
import type { CalendarEvent, TaskItem, UserProfile } from '../types/wakeel';
import { createId, formatShortDate, formatTime12h, offsetDateISO } from '../lib/date';
import { exportCalendarIcs } from '../lib/storage';

interface CalendarViewProps {
  events: CalendarEvent[];
  tasks: TaskItem[];
  profile: UserProfile;
  googleOAuthConfigured: boolean;
  onAddEvent: (ev: CalendarEvent) => void;
  onConfirmEvent: (id: string) => void;
  onDeleteEvent: (id: string) => void;
}

export function CalendarView({
  events,
  tasks,
  profile,
  googleOAuthConfigured,
  onAddEvent,
  onConfirmEvent,
  onDeleteEvent,
}: CalendarViewProps) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(offsetDateISO(1));
  const [startTime, setStartTime] = useState('11:00');
  const [endTime, setEndTime] = useState('12:00');

  const conflicts = useMemo(() => {
    const sorted = [...events].sort((a, b) => a.startIso.localeCompare(b.startIso));
    const list: string[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i].startIso < sorted[i - 1].endIso) {
        list.push(`"${sorted[i - 1].title}" overlaps with "${sorted[i].title}".`);
      }
    }
    return list;
  }, [events]);

  // Free slot finder for tomorrow based on user working hours
  const freeSlots = useMemo(() => {
    const target = offsetDateISO(1);
    const startH = Number((profile.workStart || '09:00').split(':')[0]) || 9;
    const endH = Number((profile.workEnd || '17:30').split(':')[0]) || 17;
    const busy = events.filter((e) => e.startIso.startsWith(target));
    const slots: string[] = [];
    for (let h = startH; h < endH; h += 1) {
      const sIso = `${target}T${String(h).padStart(2, '0')}:00:00`;
      const eIso = `${target}T${String(h + 1).padStart(2, '0')}:00:00`;
      const overlaps = busy.some((ev) => ev.startIso < eIso && ev.endIso > sIso);
      if (!overlaps) slots.push(`${String(h).padStart(2, '0')}:00–${String(h + 1).padStart(2, '0')}:00`);
    }
    return slots.slice(0, 6);
  }, [events, profile.workStart, profile.workEnd]);

  const unscheduledTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.reviewStatus === 'confirmed' && !t.completed && !events.some((e) => e.taskId === t.id))
        .slice(0, 5),
    [tasks, events]
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddEvent({
      id: createId('cal'),
      provider: 'local',
      title: title.trim(),
      startIso: `${date}T${startTime}:00`,
      endIso: `${date}T${endTime}:00`,
      status: 'confirmed',
      createdAt: new Date().toISOString(),
    });
    setTitle('');
  };

  const proposeTaskBlock = (task: TaskItem) => {
    const d = task.dueDate ?? offsetDateISO(1);
    const st = task.dueTime ?? '11:00';
    const [hh, mm] = st.split(':').map(Number);
    const totalEnd = Math.min(22 * 60, (hh || 11) * 60 + (mm || 0) + (task.durationMinutes ?? 45));
    const et = `${String(Math.floor(totalEnd / 60)).padStart(2, '0')}:${String(totalEnd % 60).padStart(2, '0')}`;
    onAddEvent({
      id: createId('cal'),
      provider: 'local',
      title: task.title,
      startIso: `${d}T${st}:00`,
      endIso: `${d}T${et}:00`,
      status: 'proposed',
      taskId: task.id,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
              Calendar &amp; Scheduling
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
              Local scheduling, overlap detection, available slots, and `.ics` export. External calendar mutations always require approval.
            </p>
          </div>
          <button
            type="button"
            onClick={() => exportCalendarIcs(events)}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            <Download className="h-3.5 w-3.5" />
            Export .ics
          </button>
        </div>

        {/* Google Calendar honest status */}
        <div
          className="rounded-xl border px-4 py-3 text-xs"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            Google Calendar integration:
          </span>{' '}
          {googleOAuthConfigured
            ? 'OAuth environment credentials detected on server. All event changes remain gated behind user authorization.'
            : 'Not connected (local calendar active). To enable live Google Calendar sync on the server, set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET environment variables. Export .ics works immediately.'}
        </div>

        {conflicts.length > 0 && (
          <div
            className="rounded-xl border px-4 py-3 text-xs"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
          >
            {conflicts.map((c, i) => (
              <div key={i}>Conflict: {c}</div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-7">
            <form
              onSubmit={handleAdd}
              className="rounded-xl border p-4 grid grid-cols-1 gap-2.5 sm:grid-cols-12"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Event title…"
                className="rounded-lg border px-3 py-2 text-xs outline-none sm:col-span-5"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-lg border px-2 py-2 text-xs outline-none sm:col-span-3"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="rounded-lg border px-2 py-2 text-xs outline-none sm:col-span-2"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="rounded-lg border px-2 py-2 text-xs outline-none sm:col-span-2"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-medium sm:col-span-12"
                style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
              >
                <Plus className="h-3.5 w-3.5" />
                Add event to schedule
              </button>
            </form>

            <div className="divide-y rounded-xl border" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              {events.length === 0 ? (
                <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>No events scheduled.</p>
              ) : (
                events
                  .slice()
                  .sort((a, b) => a.startIso.localeCompare(b.startIso))
                  .map((ev) => (
                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-3.5 w-3.5" style={{ color: 'var(--text-secondary)' }} />
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{ev.title}</span>
                          {ev.status === 'proposed' && (
                            <span className="rounded border px-1.5 py-0.5 text-[10px]" style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}>
                              Awaiting confirmation
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          <Clock className="h-3 w-3" />
                          {formatShortDate(ev.startIso.slice(0, 10))} · {formatTime12h(ev.startIso.slice(11, 16))}–{formatTime12h(ev.endIso.slice(11, 16))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {ev.status === 'proposed' && (
                          <button
                            type="button"
                            onClick={() => onConfirmEvent(ev.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium"
                            style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
                          >
                            <Check className="h-3 w-3" />
                            Authorize
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteEvent(ev.id)}
                          aria-label={`Remove ${ev.title}`}
                          className="rounded p-1 hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>

          <div className="space-y-4 lg:col-span-5">
            <section className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Available slots tomorrow
              </h3>
              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                Working hours: {profile.workStart}–{profile.workEnd}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {freeSlots.map((slot) => (
                  <span
                    key={slot}
                    className="rounded-md border px-2 py-1 text-xs tabular-nums"
                    style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {slot}
                  </span>
                ))}
              </div>
            </section>

            <section className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                Schedule open tasks
              </h3>
              <div className="mt-2 space-y-2">
                {unscheduledTasks.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>All active tasks are scheduled.</p>
                ) : (
                  unscheduledTasks.map((t) => (
                    <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate" style={{ color: 'var(--text-primary)' }}>{t.title}</span>
                      <button
                        type="button"
                        onClick={() => proposeTaskBlock(t)}
                        className="shrink-0 rounded-md border px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                      >
                        Propose slot
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

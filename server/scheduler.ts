import type { DatabaseSync } from 'node:sqlite';
import { safeId } from './security.ts';
import { analyzeDependencyGraph, type DependencyEdge, type GraphTaskNode } from './dependencies.ts';
import { offsetISO } from './multilingual.ts';

function isWithinQuietHours(quietStart: string, quietEnd: string, now: Date): boolean {
  const parseMin = (t: string) => {
    const m = /^(\d{2}):(\d{2})$/.exec(t);
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  };
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = parseMin(quietStart);
  const e = parseMin(quietEnd);
  if (s === e) return false;
  if (s < e) return cur >= s && cur < e;
  return cur >= s || cur < e;
}

export function runProactiveChecksForUser(
  db: DatabaseSync,
  userId: string,
  ignoreQuietHours = false
): { createdCount: number; skippedReason?: string } {
  let prefs = db
    .prepare('SELECT * FROM notification_prefs WHERE user_id = ?')
    .get(userId) as Record<string, unknown> | undefined;

  if (!prefs) {
    db.prepare('INSERT OR IGNORE INTO notification_prefs (user_id) VALUES (?)').run(userId);
    prefs = db
      .prepare('SELECT * FROM notification_prefs WHERE user_id = ?')
      .get(userId) as Record<string, unknown>;
  }

  if (prefs.frequency === 'off' && !ignoreQuietHours) {
    return { createdCount: 0, skippedReason: 'Proactive checks are turned off.' };
  }

  const now = new Date();
  if (
    !ignoreQuietHours &&
    isWithinQuietHours(String(prefs.quiet_start || '22:00'), String(prefs.quiet_end || '07:00'), now)
  ) {
    return { createdCount: 0, skippedReason: 'Quiet hours active.' };
  }

  const today = offsetISO(0);
  const tomorrow = offsetISO(1);
  const nowIso = now.toISOString();

  const tasks = db
    .prepare('SELECT * FROM tasks WHERE user_id = ? AND review_status = ?')
    .all(userId, 'confirmed') as Array<Record<string, unknown>>;

  const deps = db
    .prepare('SELECT * FROM task_dependencies WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;

  const nodes: GraphTaskNode[] = tasks.map((t) => ({
    id: String(t.id),
    title: String(t.title),
    dueDate: t.due_date ? String(t.due_date) : undefined,
    dueTime: t.due_time ? String(t.due_time) : undefined,
    durationMinutes: typeof t.duration_minutes === 'number' ? t.duration_minutes : undefined,
    priority: String(t.priority) as 'low' | 'medium' | 'high',
    completed: Number(t.completed) === 1,
    reviewStatus: 'confirmed',
  }));

  const edges: DependencyEdge[] = deps.map((d) => ({
    id: String(d.id),
    taskId: String(d.task_id),
    dependsOnTaskId: String(d.depends_on_task_id),
    kind: String(d.kind) as 'explicit' | 'user_confirmed' | 'verified_rule',
  }));

  const analysis = analyzeDependencyGraph(nodes, edges);
  let createdCount = 0;

  const insertNotif = (
    dedupeKey: string,
    kind: string,
    title: string,
    body: string,
    severity: 'info' | 'warning',
    actionPage: string
  ) => {
    const res = db
      .prepare(`
        INSERT OR IGNORE INTO notifications
          (id, user_id, dedupe_key, kind, title, body, severity, read, action_page, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
      `)
      .run(safeId('ntf'), userId, dedupeKey, kind, title, body, severity, actionPage, nowIso);
    if (Number(res.changes) > 0) createdCount += 1;
  };

  // Overdue task alerts
  if (Number(prefs.overdue_alerts) === 1) {
    const overdue = nodes.filter((t) => !t.completed && t.dueDate && t.dueDate < today);
    if (overdue.length > 0) {
      insertNotif(
        `overdue_${today}_${overdue.length}`,
        'overdue',
        `${overdue.length} overdue ${overdue.length === 1 ? 'task' : 'tasks'}`,
        overdue
          .slice(0, 3)
          .map((t) => t.title)
          .join(', '),
        'warning',
        'tasks'
      );
    }
  }

  // Upcoming deadlines (today / tomorrow)
  if (Number(prefs.deadline_warnings) === 1) {
    const soon = nodes.filter(
      (t) => !t.completed && t.dueDate && (t.dueDate === today || t.dueDate === tomorrow)
    );
    if (soon.length > 0) {
      insertNotif(
        `deadlines_${today}_${soon.length}`,
        'deadline',
        `${soon.length} upcoming ${soon.length === 1 ? 'deadline' : 'deadlines'}`,
        soon
          .slice(0, 3)
          .map((t) => `${t.title} (${t.dueDate})`)
          .join(' · '),
        'info',
        'tasks'
      );
    }
  }

  // Blocker notifications
  if (Number(prefs.blocker_alerts) === 1 && analysis.blockedTaskIds.length > 0) {
    insertNotif(
      `blocked_${today}_${analysis.blockedTaskIds.length}`,
      'blocker',
      `${analysis.blockedTaskIds.length} blocked ${analysis.blockedTaskIds.length === 1 ? 'task' : 'tasks'}`,
      'Complete upstream prerequisites first to keep your dependency chain on track.',
      'warning',
      'dependencies'
    );
  }

  // Morning daily briefing (once per day)
  if (Number(prefs.daily_briefing) === 1 && (now.getHours() >= 7 || ignoreQuietHours)) {
    const openCount = nodes.filter((t) => !t.completed).length;
    const dueToday = nodes.filter((t) => !t.completed && t.dueDate === today).length;
    insertNotif(
      `briefing_${today}`,
      'daily_briefing',
      'Morning briefing',
      `${openCount} active task(s), ${dueToday} due today, ${analysis.blockedTaskIds.length} blocked.`,
      'info',
      'dashboard'
    );
  }

  // Weekly progress summary (Mondays or on manual check)
  if (Number(prefs.weekly_summary) === 1 && (now.getDay() === 1 || ignoreQuietHours)) {
    const completedCount = nodes.filter((t) => t.completed).length;
    const pendingCount = nodes.filter((t) => !t.completed).length;
    const weekKey = `${today.slice(0, 7)}_w${Math.ceil(now.getDate() / 7)}`;
    insertNotif(
      `weekly_${weekKey}`,
      'weekly_summary',
      'Weekly progress summary',
      `Completed ${completedCount} confirmed task(s) with ${pendingCount} remaining.`,
      'info',
      'dashboard'
    );
  }

  return { createdCount };
}

export function startProactiveScheduler(db: DatabaseSync): NodeJS.Timeout {
  return setInterval(() => {
    try {
      const users = db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
      for (const u of users) {
        runProactiveChecksForUser(db, u.id, false);
      }
    } catch {
      // Keep scheduler resilient across transient errors.
    }
  }, 60_000);
}

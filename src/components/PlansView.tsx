import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Check,
  Clock,
  GitBranch,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { NavPage, Plan, PlanBlock, PlanScope, TaskDependency, TaskItem } from '../types/wakeel';
import { createId, formatShortDate, isOverdueDate } from '../lib/date';
import { analyzeDependencyGraph } from '../lib/dependencies';
import { Modal } from './Modal';
import { TaskDetailSheet } from './TaskDetailSheet';
import { SHIELD_SPRING, STAGGER_CONTAINER, STAGGER_ITEM } from '../lib/motion';

interface PlansViewProps {
  plans: Plan[];
  tasks?: TaskItem[];
  dependencies?: TaskDependency[];
  onCreatePlan: (plan: {
    title: string;
    summary: string;
    scope: PlanScope;
    dateLabel: string;
    blocks: PlanBlock[];
  }) => void;
  onToggleBlock: (planId: string, blockId: string) => void;
  onAddBlock: (planId: string, block: PlanBlock) => void;
  onRemoveBlock: (planId: string, blockId: string) => void;
  onConfirmPlan: (planId: string) => void;
  onRejectPlan: (planId: string) => void;
  onDeletePlan: (planId: string) => void;
  onAskWakeelAboutPlan: (plan: Plan) => void;
  onOpenConversation: (conversationId: string) => void;
  onNavigate?: (page: NavPage) => void;
  onUpdateTask?: (id: string, patch: Partial<TaskItem>, confirm?: boolean) => void;
  onToggleTask?: (id: string) => void;
  onDeleteTask?: (id: string) => void;
  onAddDependency?: (taskId: string, dependsOnTaskId: string) => void;
  onTriggerReplan?: () => void;
}

export function PlansView({
  plans,
  tasks = [],
  dependencies = [],
  onCreatePlan,
  onToggleBlock,
  onDeletePlan,
  onConfirmPlan,
  onAskWakeelAboutPlan,
  onOpenConversation,
  onNavigate,
  onUpdateTask,
  onToggleTask,
  onDeleteTask,
  onAddDependency,
  onTriggerReplan,
}: PlansViewProps) {
  const [section, setSection] = useState<'workflow' | 'plans'>('workflow');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<PlanScope>('daily');
  const [dateLabel, setDateLabel] = useState('Tomorrow');
  const [draftBlocks, setDraftBlocks] = useState<PlanBlock[]>([
    { id: createId('blk'), time: '09:00', duration: '60m', title: '', done: false },
  ]);

  const visiblePlans = useMemo(() => plans.filter((p) => p.reviewStatus !== 'rejected'), [plans]);
  const graph = useMemo(() => analyzeDependencyGraph(tasks, dependencies), [tasks, dependencies]);
  const taskMap = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);

  const orderedSteps = useMemo(() => {
    const active = graph.orderedTaskIds
      .map((id) => taskMap.get(id))
      .filter((t): t is TaskItem => Boolean(t) && t!.reviewStatus !== 'rejected');
    const done = active.filter((t) => t.completed);
    const open = active.filter((t) => !t.completed);
    return [...open, ...done];
  }, [graph.orderedTaskIds, taskMap]);

  const stats = useMemo(() => {
    const total = orderedSteps.length;
    const done = orderedSteps.filter((t) => t.completed).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const blocked = graph.blockedTaskIds.length;
    const overdue = orderedSteps.filter((t) => !t.completed && isOverdueDate(t.dueDate)).length;
    return { total, done, pct, blocked, overdue };
  }, [graph.blockedTaskIds.length, orderedSteps]);

  // Highlight upstream prerequisites + downstream dependents of the currently selected task
  const relatedHighlight = useMemo(() => {
    const related = new Set<string>();
    if (!selectedTaskId) return related;
    related.add(selectedTaskId);
    for (const d of dependencies) {
      if (d.taskId === selectedTaskId) related.add(d.dependsOnTaskId);
      if (d.dependsOnTaskId === selectedTaskId) related.add(d.taskId);
    }
    return related;
  }, [dependencies, selectedTaskId]);

  const selectedTask = selectedTaskId ? taskMap.get(selectedTaskId) ?? null : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanBlocks = draftBlocks.filter((b) => b.title.trim().length > 0);
    if (!title.trim() || cleanBlocks.length === 0) return;
    onCreatePlan({
      title: title.trim(),
      summary: '',
      scope,
      dateLabel: dateLabel.trim() || 'Upcoming',
      blocks: cleanBlocks,
    });
    setModalOpen(false);
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 pt-4 sm:px-6 wakeel-scroll">
      <div className="mx-auto max-w-xl space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="heading-hero" style={{ color: 'var(--text-primary)' }}>
              Plans
            </h1>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              Vertical execution order, blockers, and AI re-planning.
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={() => {
              setTitle('');
              setDraftBlocks([
                { id: createId('blk'), time: '09:00', duration: '60m', title: '', done: false },
                { id: createId('blk'), time: '10:30', duration: '45m', title: '', done: false },
              ]);
              setModalOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus className="h-4.5 w-4.5" strokeWidth={2.5} />
            New plan
          </motion.button>
        </div>

        {/* Navigation pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 no-scrollbar">
          {[
            { id: 'workflow' as const, label: `Timeline (${orderedSteps.length})` },
            { id: 'plans' as const, label: `Schedules (${visiblePlans.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className="min-h-[40px] shrink-0 rounded-full border px-4 text-[13px] font-semibold"
              style={{
                backgroundColor: section === item.id ? 'var(--accent-soft)' : 'var(--bg-surface)',
                borderColor: section === item.id ? 'var(--accent)' : 'var(--border-subtle)',
                color: section === item.id ? 'var(--accent-text)' : 'var(--text-secondary)',
              }}
            >
              {item.label}
            </button>
          ))}
          {onNavigate && (
            <>
              <button type="button" onClick={() => onNavigate('reminders')} className="min-h-[40px] shrink-0 rounded-full border px-3.5 text-[13px] font-medium" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                Reminders
              </button>
              <button type="button" onClick={() => onNavigate('calendar')} className="min-h-[40px] shrink-0 rounded-full border px-3.5 text-[13px] font-medium" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                Calendar
              </button>
              <button type="button" onClick={() => onNavigate('dependencies')} className="min-h-[40px] shrink-0 rounded-full border px-3.5 text-[13px] font-medium" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>
                Graph
              </button>
            </>
          )}
        </div>

        {/* AI Plan Summary Card */}
        <section
          className="space-y-3 rounded-3xl border p-5"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent-text)' }}>
                <Sparkles className="h-3.5 w-3.5" />
                AI Plan Summary
              </div>
              <div className="heading-card mt-1" style={{ color: 'var(--text-primary)' }}>
                {stats.done}/{stats.total} steps complete
              </div>
            </div>
            <span className="font-display text-lg font-bold tabular-nums" style={{ color: 'var(--accent-text)' }}>
              {stats.pct}%
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${stats.pct}%` }}
              transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
              className="h-full rounded-full"
              style={{ backgroundColor: 'var(--accent)' }}
            />
          </div>

          <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {stats.blocked > 0
              ? `${stats.blocked} task${stats.blocked === 1 ? ' is' : 's are'} waiting on prerequisites. Clearing upstream steps first keeps your critical path moving.`
              : stats.overdue > 0
              ? `${stats.overdue} overdue item${stats.overdue === 1 ? '' : 's'} detected — consider re-planning dates around your working hours.`
              : 'Execution order is clear with zero blocked tasks.'}
            {graph.criticalPathMinutes > 0 ? ` Estimated critical path: ${graph.criticalPathMinutes} min.` : ''}
          </p>

          {onTriggerReplan && (
            <button
              type="button"
              onClick={onTriggerReplan}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
              Ask AI to re-plan
            </button>
          )}
        </section>

        {/* Re-planning Suggestions on conflicts */}
        {graph.conflicts.length > 0 && (
          <section
            className="space-y-2.5 rounded-2xl border p-4 text-xs"
            style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent)' }}
          >
            <div className="flex items-center gap-2 font-semibold" style={{ color: 'var(--accent-text)' }}>
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Re-planning suggested ({graph.conflicts.length})
            </div>
            {graph.conflicts.map((c, idx) => {
              const sug = graph.suggestedSchedule.find((s) => s.taskId === c.taskId);
              return (
                <div key={idx} className="space-y-1.5">
                  <p style={{ color: 'var(--text-primary)' }}>{c.message}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span style={{ color: 'var(--text-secondary)' }}>{c.suggestion}</span>
                    {sug?.suggestedDate && onUpdateTask && (
                      <button
                        type="button"
                        onClick={() => onUpdateTask(sug.taskId, { dueDate: sug.suggestedDate })}
                        className="min-h-[34px] rounded-full px-3 text-[11px] font-semibold"
                        style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                      >
                        Move to {formatShortDate(sug.suggestedDate)}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {section === 'workflow' ? (
          <motion.div variants={STAGGER_CONTAINER} initial="hidden" animate="visible" className="space-y-1">
            {orderedSteps.length === 0 ? (
              <div className="rounded-3xl border px-6 py-12 text-center text-sm" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                No tasks in the execution timeline yet.
              </div>
            ) : (
              orderedSteps.map((task, idx) => {
                const isBlocked = !task.completed && graph.blockedTaskIds.includes(task.id);
                const overdue = !task.completed && isOverdueDate(task.dueDate);
                const isHighlighted = relatedHighlight.has(task.id);
                const downstreamCount = dependencies.filter((d) => d.dependsOnTaskId === task.id).length;
                const openBlockers = (graph.blockersByTask[task.id] ?? [])
                  .map((id) => taskMap.get(id)?.title)
                  .filter(Boolean);

                return (
                  <motion.div key={task.id} variants={STAGGER_ITEM} className="flex gap-3">
                    {/* Vertical connector rail */}
                    <div className="flex flex-col items-center">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold tabular-nums"
                        style={{
                          backgroundColor: task.completed
                            ? 'var(--accent)'
                            : isBlocked
                            ? 'var(--accent-soft)'
                            : 'var(--bg-surface)',
                          borderColor: task.completed || isBlocked || isHighlighted ? 'var(--accent)' : 'var(--border-strong)',
                          color: task.completed
                            ? 'var(--accent-ink)'
                            : isBlocked || isHighlighted
                            ? 'var(--accent-text)'
                            : 'var(--text-primary)',
                        }}
                      >
                        {task.completed ? <Check className="h-4 w-4" strokeWidth={2.5} /> : idx + 1}
                      </span>
                      {idx < orderedSteps.length - 1 && (
                        <span
                          className="my-1 w-[2px] flex-1 rounded-full"
                          style={{
                            minHeight: 20,
                            backgroundColor: task.completed ? 'var(--accent)' : 'var(--border-subtle)',
                          }}
                        />
                      )}
                    </div>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.985 }}
                      transition={SHIELD_SPRING}
                      onClick={() => setSelectedTaskId(task.id)}
                      className="mb-3 min-w-0 flex-1 rounded-2xl border p-4 text-left transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: isHighlighted || isBlocked ? 'var(--accent)' : 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className={`text-[15px] font-semibold leading-snug ${task.completed ? 'line-through' : ''}`}
                            style={{ color: task.completed ? 'var(--text-muted)' : 'var(--text-primary)' }}
                          >
                            {task.title}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] tabular-nums">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                              style={{
                                backgroundColor: overdue ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                                color: overdue ? 'var(--accent-text)' : 'var(--text-secondary)',
                              }}
                            >
                              <Calendar className="h-3 w-3" />
                              {overdue ? `Overdue · ${formatShortDate(task.dueDate)}` : formatShortDate(task.dueDate)}
                            </span>
                            {task.durationMinutes && (
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}>
                                <Clock className="h-3 w-3" />
                                {task.durationMinutes}m
                              </span>
                            )}
                            {isBlocked && (
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent-text)' }}>
                                <GitBranch className="h-3 w-3" />
                                Blocked
                              </span>
                            )}
                            {downstreamCount > 0 && (
                              <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5" style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                                Unlocks {downstreamCount}
                                <ArrowRight className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          {isBlocked && openBlockers.length > 0 && (
                            <p className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                              Next step: finish <strong>{openBlockers[0]}</strong> first.
                            </p>
                          )}
                        </div>
                      </div>
                    </motion.button>
                  </motion.div>
                );
              })
            )}
          </motion.div>
        ) : (
          <div className="space-y-4">
            {visiblePlans.length === 0 ? (
              <div className="rounded-3xl border px-6 py-12 text-center text-sm" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
                No schedules saved yet.
              </div>
            ) : (
              visiblePlans.map((plan) => {
                const done = plan.blocks.filter((b) => b.done).length;
                const pct = plan.blocks.length > 0 ? Math.round((done / plan.blocks.length) * 100) : 0;

                return (
                  <section key={plan.id} className="space-y-3 rounded-3xl border p-5" style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="heading-card" style={{ color: 'var(--text-primary)' }}>{plan.title}</h2>
                        <div className="mt-0.5 text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {plan.dateLabel} · {done}/{plan.blocks.length} blocks done
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {plan.reviewStatus === 'pending' ? (
                          <button type="button" onClick={() => onConfirmPlan(plan.id)} className="min-h-[38px] rounded-full px-3.5 text-xs font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
                            Confirm
                          </button>
                        ) : (
                          <button type="button" onClick={() => onAskWakeelAboutPlan(plan)} className="inline-flex min-h-[38px] items-center gap-1 rounded-full border px-3 text-xs font-medium" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
                            <Sparkles className="h-3.5 w-3.5" style={{ color: 'var(--accent-text)' }} />
                            Refine
                          </button>
                        )}
                        <button type="button" onClick={() => onDeletePlan(plan.id)} aria-label="Delete plan" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-muted)' }}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                      <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} className="h-full rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                    </div>

                    <div className="space-y-2">
                      {plan.blocks.map((block) => (
                        <button
                          key={block.id}
                          type="button"
                          onClick={() => onToggleBlock(plan.id, block.id)}
                          className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left"
                          style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2" style={{ backgroundColor: block.done ? 'var(--accent)' : 'transparent', borderColor: block.done ? 'var(--accent)' : 'var(--border-strong)', color: 'var(--accent-ink)' }}>
                            {block.done && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className={`text-[14.5px] font-medium ${block.done ? 'line-through' : ''}`} style={{ color: block.done ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                              {block.title}
                            </div>
                            <div className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              {block.time} · {block.duration}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Tap any timeline task -> rich animated TaskDetailSheet */}
      <TaskDetailSheet
        task={selectedTask}
        allTasks={tasks}
        dependencies={dependencies}
        onClose={() => setSelectedTaskId(null)}
        onSave={onUpdateTask ?? (() => undefined)}
        onToggleComplete={onToggleTask ?? (() => undefined)}
        onDelete={onDeleteTask ?? (() => undefined)}
        onOpenConversation={onOpenConversation}
        onSelectTask={(nextId) => setSelectedTaskId(nextId)}
        onAddDependency={onAddDependency}
      />

      {/* Create Schedule Bottom Sheet */}
      <Modal open={modalOpen} title="Create schedule" onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Plan title" className="min-h-[48px] w-full rounded-2xl border px-3.5 text-[15px] outline-none focus:border-[var(--accent)]" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
          <div className="grid grid-cols-2 gap-2.5">
            <select value={scope} onChange={(e) => setScope(e.target.value as PlanScope)} className="min-h-[46px] rounded-2xl border px-3 text-sm outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="project">Project</option>
            </select>
            <input type="text" value={dateLabel} onChange={(e) => setDateLabel(e.target.value)} placeholder="Date label" className="min-h-[46px] rounded-2xl border px-3 text-sm outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
          </div>
          <div className="space-y-2">
            {draftBlocks.map((b) => (
              <div key={b.id} className="grid grid-cols-12 gap-1.5">
                <input type="text" value={b.time} onChange={(e) => setDraftBlocks((prev) => prev.map((r) => (r.id === b.id ? { ...r, time: e.target.value } : r)))} className="col-span-3 min-h-[44px] rounded-xl border px-2 text-xs tabular-nums outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
                <input type="text" value={b.title} placeholder="Block title" onChange={(e) => setDraftBlocks((prev) => prev.map((r) => (r.id === b.id ? { ...r, title: e.target.value } : r)))} className="col-span-9 min-h-[44px] rounded-xl border px-3 text-xs outline-none" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }} />
              </div>
            ))}
            <button type="button" onClick={() => setDraftBlocks((prev) => [...prev, { id: createId('blk'), time: '14:00', duration: '45m', title: '', done: false }])} className="min-h-[40px] rounded-full px-3 text-xs font-medium" style={{ color: 'var(--accent-text)' }}>
              + Add block
            </button>
          </div>
          <button type="submit" className="min-h-[50px] w-full rounded-full text-[15px] font-semibold" style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}>
            Save schedule
          </button>
        </form>
      </Modal>
    </div>
  );
}

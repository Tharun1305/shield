import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  GitBranch,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TaskDependency, TaskItem, VerifiedRule } from '../types/wakeel';
import { analyzeDependencyGraph } from '../lib/dependencies';
import { formatShortDate } from '../lib/date';

interface DependenciesViewProps {
  tasks: TaskItem[];
  dependencies: TaskDependency[];
  verifiedRules: VerifiedRule[];
  onAddDependency: (taskId: string, dependsOnTaskId: string) => void;
  onRemoveDependency: (id: string) => void;
  onApplySuggestedDate: (taskId: string, nextDate: string) => void;
}

export function DependenciesView({
  tasks,
  dependencies,
  verifiedRules,
  onAddDependency,
  onRemoveDependency,
  onApplySuggestedDate,
}: DependenciesViewProps) {
  const activeTasks = useMemo(
    () => tasks.filter((t) => t.reviewStatus !== 'rejected'),
    [tasks]
  );
  const taskMap = useMemo(() => new Map(activeTasks.map((t) => [t.id, t])), [activeTasks]);

  const [prereqId, setPrereqId] = useState('');
  const [depId, setDepId] = useState('');

  const analysis = useMemo(
    () => analyzeDependencyGraph(activeTasks, dependencies),
    [activeTasks, dependencies]
  );

  // Connected nodes for compact clean DAG SVG layout
  const dagLayout = useMemo(() => {
    const connectedIds = new Set<string>();
    for (const d of dependencies) {
      if (taskMap.has(d.taskId) && taskMap.has(d.dependsOnTaskId)) {
        connectedIds.add(d.taskId);
        connectedIds.add(d.dependsOnTaskId);
      }
    }
    const nodes = analysis.orderedTaskIds
      .filter((id) => connectedIds.has(id))
      .map((id) => taskMap.get(id)!)
      .filter(Boolean);

    // Add remaining connected nodes if part of a cycle
    for (const id of connectedIds) {
      if (!nodes.some((n) => n.id === id) && taskMap.has(id)) nodes.push(taskMap.get(id)!);
    }

    const level = new Map<string, number>();
    for (const n of nodes) level.set(n.id, 0);
    for (let i = 0; i < nodes.length; i += 1) {
      for (const e of dependencies) {
        if (connectedIds.has(e.taskId) && connectedIds.has(e.dependsOnTaskId)) {
          const nextLvl = Math.min(6, (level.get(e.dependsOnTaskId) ?? 0) + 1);
          if (nextLvl > (level.get(e.taskId) ?? 0)) level.set(e.taskId, nextLvl);
        }
      }
    }

    const cols = new Map<number, TaskItem[]>();
    for (const n of nodes) {
      const l = level.get(n.id) ?? 0;
      if (!cols.has(l)) cols.set(l, []);
      cols.get(l)!.push(n);
    }

    const positions = new Map<string, { x: number; y: number }>();
    const nodeW = 190;
    const nodeH = 54;
    const gapX = 68;
    const gapY = 26;
    let maxRows = 1;
    let maxCol = 0;
    for (const [c, list] of cols.entries()) {
      maxCol = Math.max(maxCol, c);
      maxRows = Math.max(maxRows, list.length);
      list.forEach((n, idx) => {
        positions.set(n.id, { x: 20 + c * (nodeW + gapX), y: 20 + idx * (nodeH + gapY) });
      });
    }
    return {
      nodes,
      positions,
      nodeW,
      nodeH,
      width: Math.max(520, (maxCol + 1) * (nodeW + gapX) + 20),
      height: Math.max(140, maxRows * (nodeH + gapY) + 24),
    };
  }, [analysis.orderedTaskIds, dependencies, taskMap]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prereqId || !depId || prereqId === depId) return;
    onAddDependency(depId, prereqId);
    setPrereqId('');
    setDepId('');
  };

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 wakeel-scroll">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h2 className="text-xl font-semibold tracking-tight" style={{ color: 'var(--text-primary)' }}>
            Dependencies
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Visualize task prerequisites, blocker propagation, critical path, and verified official rules.
          </p>
        </div>

        {/* Summary row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Links', value: dependencies.length },
            { label: 'Blocked tasks', value: analysis.blockedTaskIds.length },
            { label: 'Conflicts', value: analysis.conflicts.length },
            {
              label: 'Critical path',
              value: analysis.criticalPathMinutes > 0 ? `${analysis.criticalPathMinutes}m` : '—',
            },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-xl border p-3.5"
              style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>{s.label}</div>
              <div className="mt-1 text-xl font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                {s.value}
              </div>
            </div>
          ))}
        </div>

        {/* Conflict & rescheduling alerts */}
        {analysis.conflicts.length > 0 && (
          <div
            className="space-y-2 rounded-xl border p-4"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              <AlertTriangle className="h-4 w-4" />
              Conflicts detected
            </div>
            {analysis.conflicts.map((c, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span style={{ color: 'var(--text-primary)' }}>{c.message}</span>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{c.suggestion}</span>
                </div>
                {c.type === 'deadline_inversion' && (
                  <button
                    type="button"
                    onClick={() => {
                      const sug = analysis.suggestedSchedule.find((s) => s.taskId === c.taskId);
                      if (sug?.suggestedDate) onApplySuggestedDate(sug.taskId, sug.suggestedDate);
                    }}
                    className="rounded-md border px-2.5 py-1 font-medium hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-strong)', color: 'var(--text-primary)' }}
                  >
                    Apply suggested date
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Graph SVG visualization */}
        <section
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              <GitBranch className="h-4 w-4" />
              Dependency graph
            </div>
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Solid outline indicates critical path or blocked prerequisite chain
            </span>
          </div>

          {dagLayout.nodes.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No linked dependencies yet. Add one below or tell SHIELD "First X, then Y" or ask about Ejari → Visa → Emirates ID.
            </p>
          ) : (
            <div className="overflow-x-auto wakeel-scroll">
              <svg
                width={dagLayout.width}
                height={dagLayout.height}
                viewBox={`0 0 ${dagLayout.width} ${dagLayout.height}`}
                className="block"
              >
                <defs>
                  <marker
                    id="wakeel-arrow"
                    markerWidth="8"
                    markerHeight="8"
                    refX="7"
                    refY="4"
                    orient="auto"
                  >
                    <path d="M0,1 L7,4 L0,7" fill="var(--text-secondary)" />
                  </marker>
                </defs>
                {dependencies.map((e) => {
                  const p1 = dagLayout.positions.get(e.dependsOnTaskId);
                  const p2 = dagLayout.positions.get(e.taskId);
                  if (!p1 || !p2) return null;
                  const x1 = p1.x + dagLayout.nodeW;
                  const y1 = p1.y + dagLayout.nodeH / 2;
                  const x2 = p2.x;
                  const y2 = p2.y + dagLayout.nodeH / 2;
                  const midX = (x1 + x2) / 2;
                  return (
                    <path
                      key={e.id}
                      d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                      fill="none"
                      stroke="var(--text-secondary)"
                      strokeWidth="1.5"
                      markerEnd="url(#wakeel-arrow)"
                    />
                  );
                })}
                {dagLayout.nodes.map((node) => {
                  const pos = dagLayout.positions.get(node.id)!;
                  const isBlocked = analysis.blockedTaskIds.includes(node.id);
                  const isCrit = analysis.criticalPathIds.includes(node.id);
                  return (
                    <g key={node.id} transform={`translate(${pos.x}, ${pos.y})`}>
                      <rect
                        width={dagLayout.nodeW}
                        height={dagLayout.nodeH}
                        rx="8"
                        fill="var(--bg-canvas)"
                        stroke={isCrit || isBlocked ? 'var(--text-primary)' : 'var(--border-subtle)'}
                        strokeWidth={isCrit ? 1.8 : 1}
                      />
                      <text
                        x="10"
                        y="22"
                        fontSize="11.5"
                        fontWeight="500"
                        fill="var(--text-primary)"
                      >
                        {node.title.length > 26 ? `${node.title.slice(0, 24)}…` : node.title}
                      </text>
                      <text x="10" y="40" fontSize="10" fill="var(--text-muted)">
                        {node.completed
                          ? 'Done'
                          : isBlocked
                          ? 'Blocked'
                          : node.dueDate
                          ? formatShortDate(node.dueDate)
                          : 'Unscheduled'}
                        {node.durationMinutes ? ` · ${node.durationMinutes}m` : ''}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        {/* Add dependency + list */}
        <section
          className="rounded-xl border p-4 space-y-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Manage links
          </h3>
          <form onSubmit={handleAdd} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
            <select
              value={prereqId}
              onChange={(e) => setPrereqId(e.target.value)}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none sm:col-span-5"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Prerequisite task"
            >
              <option value="">Prerequisite task (first)…</option>
              {activeTasks.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
            <div className="hidden items-center justify-center sm:col-span-1 sm:flex">
              <ArrowRight className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
            </div>
            <select
              value={depId}
              onChange={(e) => setDepId(e.target.value)}
              className="rounded-lg border px-2.5 py-2 text-xs outline-none sm:col-span-4"
              style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
              aria-label="Dependent task"
            >
              <option value="">Dependent task (after)…</option>
              {activeTasks.map((t) => (
                <option key={t.id} value={t.id}>{t.title}</option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!prereqId || !depId || prereqId === depId}
              className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-40 sm:col-span-2"
              style={{ backgroundColor: 'var(--btn-primary-bg)', color: 'var(--btn-primary-text)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              Link
            </button>
          </form>

          {dependencies.length > 0 && (
            <div className="divide-y rounded-lg border" style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}>
              {dependencies.map((d) => (
                <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {taskMap.get(d.dependsOnTaskId)?.title ?? d.dependsOnTaskId}
                    </span>
                    <span className="mx-2" style={{ color: 'var(--text-muted)' }}>→</span>
                    <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                      {taskMap.get(d.taskId)?.title ?? d.taskId}
                    </span>
                    <span className="ml-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      ({d.kind.replace(/_/g, ' ')})
                      {d.jurisdiction ? ` · ${d.jurisdiction}` : ''}
                      {d.verifiedAt ? ` · Verified ${d.verifiedAt}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {d.sourceUrl && (
                      <a
                        href={d.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        Source
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveDependency(d.id)}
                      aria-label="Remove dependency"
                      className="rounded p-1 hover:bg-[var(--bg-hover)]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Verified Official Rules Registry */}
        <section
          className="rounded-xl border p-4"
          style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
        >
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Verified official procedure rules
          </h3>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            SHIELD never fabricates government dependencies. Every official rule stores jurisdiction, portal URL, and verification date.
          </p>
          <div className="mt-3 space-y-2.5">
            {verifiedRules.map((rule) => (
              <div
                key={rule.id}
                className="rounded-lg border p-3 text-xs"
                style={{ backgroundColor: 'var(--bg-canvas)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {rule.title}
                  </span>
                  <a
                    href={rule.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {new URL(rule.sourceUrl).hostname}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  Jurisdiction: {rule.jurisdiction} · Verified: {rule.verifiedAt}
                </div>
                <div className="mt-1.5" style={{ color: 'var(--text-secondary)' }}>
                  {rule.chain.join(' → ')}
                </div>
                <p className="mt-1 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  {rule.notes}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

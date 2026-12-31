export interface GraphTaskNode {
  id: string;
  title: string;
  dueDate?: string;
  dueTime?: string;
  durationMinutes?: number;
  priority: 'low' | 'medium' | 'high';
  completed: boolean;
  reviewStatus: 'pending' | 'confirmed' | 'rejected';
}

export interface DependencyEdge {
  id: string;
  taskId: string;
  dependsOnTaskId: string;
  kind: 'explicit' | 'user_confirmed' | 'verified_rule';
  sourceUrl?: string;
  verifiedAt?: string;
  jurisdiction?: string;
}

export interface DependencyConflict {
  taskId: string;
  prerequisiteId: string;
  type: 'deadline_inversion' | 'cycle';
  message: string;
  suggestion: string;
}

export interface DependencyAnalysis {
  orderedTaskIds: string[];
  criticalPathIds: string[];
  criticalPathMinutes: number;
  hasDurationEstimates: boolean;
  blockedTaskIds: string[];
  blockersByTask: Record<string, string[]>;
  cycles: string[][];
  conflicts: DependencyConflict[];
  suggestedSchedule: Array<{ taskId: string; title: string; suggestedDate?: string; note: string }>;
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function analyzeDependencyGraph(
  tasks: GraphTaskNode[],
  edges: DependencyEdge[]
): DependencyAnalysis {
  const activeTasks = tasks.filter((t) => t.reviewStatus !== 'rejected');
  const taskMap = new Map(activeTasks.map((t) => [t.id, t]));
  const validEdges = edges.filter(
    (e) => taskMap.has(e.taskId) && taskMap.has(e.dependsOnTaskId) && e.taskId !== e.dependsOnTaskId
  );

  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const inDegree = new Map<string, number>();

  for (const t of activeTasks) {
    outgoing.set(t.id, []);
    incoming.set(t.id, []);
    inDegree.set(t.id, 0);
  }
  for (const e of validEdges) {
    outgoing.get(e.dependsOnTaskId)!.push(e.taskId);
    incoming.get(e.taskId)!.push(e.dependsOnTaskId);
    inDegree.set(e.taskId, (inDegree.get(e.taskId) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const orderedTaskIds: string[] = [];
  const tempDeg = new Map(inDegree);
  while (queue.length > 0) {
    const id = queue.shift()!;
    orderedTaskIds.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const nd = (tempDeg.get(next) ?? 0) - 1;
      tempDeg.set(next, nd);
      if (nd === 0) queue.push(next);
    }
  }

  const cycles: string[][] = [];
  if (orderedTaskIds.length < activeTasks.length) {
    const state = new Map<string, number>();
    const stack: string[] = [];
    const dfs = (nodeId: string) => {
      state.set(nodeId, 1);
      stack.push(nodeId);
      for (const next of outgoing.get(nodeId) ?? []) {
        const st = state.get(next) ?? 0;
        if (st === 0) dfs(next);
        else if (st === 1) {
          const idx = stack.indexOf(next);
          if (idx >= 0) cycles.push([...stack.slice(idx), next]);
        }
      }
      stack.pop();
      state.set(nodeId, 2);
    };
    for (const t of activeTasks) {
      if ((state.get(t.id) ?? 0) === 0) dfs(t.id);
    }
  }

  const blockersByTask: Record<string, string[]> = {};
  const blockedSet = new Set<string>();
  const findOpenBlockers = (taskId: string, seen: Set<string>): Set<string> => {
    const result = new Set<string>();
    if (seen.has(taskId)) return result;
    seen.add(taskId);
    for (const preId of incoming.get(taskId) ?? []) {
      const pre = taskMap.get(preId);
      if (pre && !pre.completed) result.add(preId);
      for (const nested of findOpenBlockers(preId, seen)) result.add(nested);
    }
    return result;
  };

  for (const t of activeTasks) {
    if (t.completed) continue;
    const blockers = Array.from(findOpenBlockers(t.id, new Set()));
    if (blockers.length > 0) {
      blockersByTask[t.id] = blockers;
      blockedSet.add(t.id);
    }
  }

  const conflicts: DependencyConflict[] = [];
  for (const cyc of cycles) {
    conflicts.push({
      taskId: cyc[0],
      prerequisiteId: cyc[cyc.length - 2] ?? cyc[0],
      type: 'cycle',
      message: `Circular dependency: ${cyc.map((id) => taskMap.get(id)?.title ?? id).join(' → ')}`,
      suggestion: 'Remove one edge to restore a valid execution order.',
    });
  }

  const suggestedSchedule: DependencyAnalysis['suggestedSchedule'] = [];
  for (const e of validEdges) {
    const pre = taskMap.get(e.dependsOnTaskId);
    const dep = taskMap.get(e.taskId);
    if (!pre || !dep) continue;
    if (pre.dueDate && dep.dueDate && dep.dueDate < pre.dueDate) {
      const moved = addDaysISO(pre.dueDate, 1);
      conflicts.push({
        taskId: dep.id,
        prerequisiteId: pre.id,
        type: 'deadline_inversion',
        message: `"${dep.title}" is due ${dep.dueDate}, before prerequisite "${pre.title}" (${pre.dueDate}).`,
        suggestion: `Move "${dep.title}" to ${moved} or pull "${pre.title}" earlier.`,
      });
      suggestedSchedule.push({
        taskId: dep.id,
        title: dep.title,
        suggestedDate: moved,
        note: `After "${pre.title}" (${pre.dueDate})`,
      });
    }
  }

  const hasDurationEstimates = activeTasks.some(
    (t) => typeof t.durationMinutes === 'number' && t.durationMinutes > 0
  );
  let criticalPathIds: string[] = [];
  let criticalPathMinutes = 0;

  if (hasDurationEstimates && cycles.length === 0 && orderedTaskIds.length > 0 && validEdges.length > 0) {
    const dist = new Map<string, number>();
    const prevNode = new Map<string, string | null>();
    for (const id of orderedTaskIds) {
      const node = taskMap.get(id)!;
      const ownDur = !node.completed ? Math.max(0, node.durationMinutes ?? 0) : 0;
      let bestPrev: string | null = null;
      let bestPreDist = 0;
      for (const preId of incoming.get(id) ?? []) {
        const cand = dist.get(preId) ?? 0;
        if (cand >= bestPreDist) {
          bestPreDist = cand;
          bestPrev = preId;
        }
      }
      dist.set(id, bestPreDist + ownDur);
      prevNode.set(id, bestPrev);
    }

    let endNode: string | null = null;
    for (const [id, total] of dist.entries()) {
      if ((incoming.get(id)?.length ?? 0) > 0 || (outgoing.get(id)?.length ?? 0) > 0) {
        if (total >= criticalPathMinutes) {
          criticalPathMinutes = total;
          endNode = id;
        }
      }
    }

    if (endNode && criticalPathMinutes > 0) {
      let cur: string | null = endNode;
      while (cur) {
        criticalPathIds.unshift(cur);
        cur = prevNode.get(cur) ?? null;
      }
    }
  }

  return {
    orderedTaskIds,
    criticalPathIds,
    criticalPathMinutes,
    hasDurationEstimates,
    blockedTaskIds: Array.from(blockedSet),
    blockersByTask,
    cycles,
    conflicts,
    suggestedSchedule,
  };
}

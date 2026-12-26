import type { Task } from "./types.ts";

type PathTask = Pick<Task, "task_id" | "depends_on" | "execution_time">;

type PathNode = {
  id: string;
  duration: number;
  total: number;
  length: number;
  incoming: number;
  dependents: PathNode[];
  previous?: PathNode;
};

function better(total: number, length: number, current: PathNode) {
  return (
    total > current.total ||
    (total === current.total && length > current.length)
  );
}

/** Find the longest weighted path over visible dependency edges. */
export function criticalPath(
  tasks: PathTask[],
  { requireDependency = false } = {},
): string[] {
  const nodes = new Map<string, PathNode>();
  for (const task of tasks) {
    const duration = Number.isFinite(task.execution_time)
      ? Math.max(0, task.execution_time)
      : 0;
    nodes.set(task.task_id, {
      id: task.task_id,
      duration,
      total: duration,
      length: 1,
      incoming: 0,
      dependents: [],
    });
  }
  for (const task of tasks) {
    const node = nodes.get(task.task_id)!;
    for (const id of task.depends_on) {
      const dependency = nodes.get(id);
      if (!dependency) continue;
      node.incoming++;
      dependency.dependents.push(node);
    }
  }
  const queue = [...nodes.values()].filter((node) => !node.incoming);
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    for (const next of node.dependents) {
      const total = node.total + next.duration;
      const length = node.length + 1;
      if (better(total, length, next)) {
        next.total = total;
        next.length = length;
        next.previous = node;
      }
      if (--next.incoming === 0) queue.push(next);
    }
  }
  if (queue.length !== nodes.size) return [];

  let end: PathNode | undefined;
  for (const node of nodes.values()) {
    if (requireDependency && node.length < 2) continue;
    if (!end || better(node.total, node.length, end)) end = node;
  }
  const path: string[] = [];
  for (let node = end; node; node = node.previous) path.push(node.id);
  return path.reverse();
}

import type {Task} from "./types.ts"

// Longest-weight path over real depends_on edges (Kahn's, iterative).
// execution_time is nonnegative, so a topological DP yields the true longest path.
export function criticalPath(tasks: Task[]): string[] {
  const time = new Map<string, number>()
  for (const t of tasks) if (!time.has(t.task_id)) time.set(t.task_id, Math.max(0, t.execution_time))
  const indeg = new Map<string, number>()
  const dependents = new Map<string, string[]>()
  for (const t of tasks) {
    if (!indeg.has(t.task_id)) indeg.set(t.task_id, 0)
    for (const d of t.depends_on) {
      if (!time.has(d)) continue // ignore missing IDs
      indeg.set(t.task_id, (indeg.get(t.task_id) ?? 0) + 1)
      const list = dependents.get(d)
      if (list) list.push(t.task_id)
      else dependents.set(d, [t.task_id])
    }
  }
  const total = new Map<string, number>()
  const prev = new Map<string, string>()
  const queue: string[] = []
  for (const t of tasks) {
    if ((indeg.get(t.task_id) ?? 0) === 0 && !total.has(t.task_id)) {
      total.set(t.task_id, time.get(t.task_id) ?? 0)
      queue.push(t.task_id)
    }
  }
  let seen = 0
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]
    seen++
    const base = total.get(id) ?? 0
    for (const next of dependents.get(id) ?? []) {
      const cand = base + (time.get(next) ?? 0)
      if (cand > (total.get(next) ?? -1)) {
        total.set(next, cand)
        prev.set(next, id)
      }
      indeg.set(next, (indeg.get(next) ?? 0) - 1)
      if (indeg.get(next) === 0) queue.push(next)
    }
  }
  if (seen !== time.size) return [] // cycle among real edges
  let end: string | null = null
  for (const t of tasks) {
    const v = total.get(t.task_id)
    if (v !== undefined && (end === null || v > (total.get(end) ?? -1))) end = t.task_id
  }
  const path: string[] = []
  for (let id: string | null = end; id !== null; id = prev.get(id) ?? null) path.push(id)
  return path.reverse()
}

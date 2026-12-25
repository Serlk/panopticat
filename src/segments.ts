import type { Task } from './types.ts'

const TERMINAL = new Set(['COMPLETED','FAILED','APPLIED','CANCELLED','REJECTED'])

type Part = {start:number;end:number;state:string}

export function segments(task: Task, now: number): Part[] {
  const h = task.history
  const out: Part[] = []
  for (let i = 0; i < h.length; i++) {
    const [t, state] = h[i]
    const isLast = i === h.length - 1
    const end = isLast ? (TERMINAL.has(state) ? t : task.status==="STALE"?task.updated:now) : h[i + 1][0]
    if (end > t) out.push({start: t, end, state})
  }
  return out
}

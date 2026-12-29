import { dependencySatisfied } from "./dependencies.ts";
import { replayBlocked } from "./delivery.ts";
import type { Data } from "./api";
import type { Task } from "./types";
export type Observation = {
  kind: string;
  project: string;
  card?: string;
  related?: string;
  at: number;
  evidence: string;
  urgent: boolean;
};
export function archivedTurn(x: Task) {
  return x.source === "codex" && x.status === "COMPLETED";
}
export function observations(data: Data, project: string, now: number) {
  const out: Observation[] = [];
  const tasks = new Map(data.tasks.map((x) => [x.task_id, x]));
  const visible = new Set(
    data.projects
      .filter((p) => !p.archived && (!project || project === p.id))
      .map((p) => p.id),
  );
  const titles = new Map<string, string>();
  for (const x of data.tasks) {
    if (!visible.has(x.project)) continue;
    const add = (
      kind: string,
      evidence = x.status,
      urgent = false,
      related?: string,
    ) =>
      out.push({
        kind,
        project: x.project,
        card: x.task_id,
        at: x.updated,
        evidence,
        urgent,
        related,
      });
    if (x.status === "STALE") add("stale", x.status, true);
    if (x.status === "FAILED" && !x.retry)
      add("failed", x.reason || x.status, true);
    if (x.status === "WAITING_FOR_PROVIDER")
      add(
        replayBlocked(x) ? "uncertain" : "waiting",
        x.reason || x.status,
        true,
      );
    if (x.status === "REVIEW_PENDING")
      add("review", x.result_revision?.slice(0, 12) || x.status);
    if (x.status === "QUEUED")
      for (const dep of x.depends_on) {
        const y = tasks.get(dep);
        if (!y || y.project !== x.project)
          add("unknown", dep.slice(0, 12), true);
        else if (!dependencySatisfied(y))
          add("dependency", y.rollback ? "ROLLED_BACK" : y.status, true, dep);
      }
    if (
      x.source === "manual" &&
      !["COMPLETED", "CANCELLED"].includes(x.status)
    ) {
      if (x.status === "BLOCKED") add("blocked", x.status, true);
      if (project) continue;
      const title = x.title.trim().replace(/\s+/gu, " ");
      if (title !== x.title) add("title");
      const key = JSON.stringify([x.project, title.toLowerCase()]);
      if (titles.has(key)) add("duplicate", x.status, false, titles.get(key));
      else titles.set(key, x.task_id);
      if (!x.criteria?.trim()) add("criteria");
      if (x.status === "READY" && x.owner === "unassigned") add("owner");
    }
  }
  for (const p of data.projects)
    if (
      visible.has(p.id) &&
      ["INCOMPLETE_GIT", "HEAD_UNAVAILABLE"].includes(p.strata_reason || "")
    )
      out.push({
        kind: "git",
        project: p.id,
        at: 0,
        evidence: p.strata_reason!,
        urgent: true,
      });
  if (!project) {
    for (const [name, q] of [
      ["Kimi", data.kimi_snapshot],
      ["Codex", data.codex_limits],
    ] as const) {
      if (
        !q.at ||
        q.failed ||
        (data.quota_refresh_seconds &&
          now - q.at > data.quota_refresh_seconds * 2 + 60)
      )
        out.push({
          kind: "quota",
          project: "",
          at: q.at,
          evidence: name,
          urgent: !!q.failed,
        });
    }
  }
  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent) || b.at - a.at);
}

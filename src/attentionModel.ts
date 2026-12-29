import { replayBlocked } from "./delivery.ts";
import { dependencySatisfied } from "./dependencies.ts";
import type { Data, Project } from "./api";
import type { Task } from "./types";

export type AttentionKind =
  "plan" | "review" | "integration" | "blocked" | "failed";

export type AttentionTask = Pick<
  Task,
  | "task_id"
  | "project"
  | "title"
  | "updated"
  | "kind"
  | "phase"
  | "status"
  | "source"
  | "retry"
  | "delivery"
  | "replay_blocked"
  | "reason"
  | "depends_on"
  | "tests"
  | "partial_snapshot"
  | "omitted_links"
  | "omitted_sensitive"
> & {
  advisory?: boolean;
  operator_ack?: string | null;
  result_revision?: string | null;
  test_configured?: boolean;
};

type Detail =
  | "plan"
  | "review"
  | "integration"
  | "independent"
  | "partial"
  | "tests_missing"
  | "tests_failed"
  | "provider"
  | "uncertain"
  | "dependency"
  | "queue_paused"
  | "project_paused"
  | "blocked"
  | "changes_requested"
  | "stale"
  | "failed";

export type AttentionItem = {
  id: string;
  project: string;
  title: string;
  at: number;
  kind: AttentionKind;
  detail: Detail;
  reason?: string;
};

const priority: Record<AttentionKind, number> = {
  plan: 0,
  review: 1,
  integration: 2,
  failed: 3,
  blocked: 4,
};

export function attentionItems({
  tasks,
  projects,
  controls,
}: {
  tasks: AttentionTask[];
  projects: Pick<Project, "id" | "archived" | "stage">[];
  controls: Pick<Data["controls"], "paused">;
}): AttentionItem[] {
  const active = new Map(
    projects.filter((x) => !x.archived).map((x) => [x.id, x]),
  );
  const jobs = new Map(tasks.map((x) => [x.task_id, x]));
  const rows: AttentionItem[] = [];

  for (const task of tasks) {
    const project = active.get(task.project);
    if (!project || task.retry || task.advisory) continue;
    if (task.source === "codex" || task.source === "receipt") continue;

    const add = (kind: AttentionKind, detail: Detail, reason?: string) =>
      rows.push({
        id: task.task_id,
        project: task.project,
        title: task.title,
        at: task.updated,
        kind,
        detail,
        reason,
      });

    switch (task.status) {
      case "REVIEW_PENDING": {
        if (task.kind === "task" && task.phase === "plan") {
          add("plan", "plan");
          break;
        }
        const partial = !!(
          task.partial_snapshot ||
          task.omitted_links ||
          task.omitted_sensitive
        );
        const tested = task.tests.at(-1);
        const detail = partial
          ? "partial"
          : task.test_configured === false
            ? "tests_missing"
            : tested && tested.exit !== 0
              ? "tests_failed"
              : task.operator_ack && task.operator_ack === task.result_revision
                ? "independent"
                : "review";
        add("review", detail);
        break;
      }
      case "APPROVED":
        add("integration", "integration");
        break;
      case "FAILED":
        add("failed", "failed", task.reason ?? undefined);
        break;
      case "WAITING_FOR_PROVIDER":
        add(
          "blocked",
          replayBlocked(task) ? "uncertain" : "provider",
          task.reason ?? undefined,
        );
        break;
      case "BLOCKED":
        add("blocked", "blocked");
        break;
      case "CHANGES_REQUESTED":
        add("blocked", "changes_requested");
        break;
      case "STALE":
        add("blocked", "stale");
        break;
      case "QUEUED":
        if (project.stage === "PAUSED") add("blocked", "project_paused");
        else if (controls.paused) add("blocked", "queue_paused");
        else if (
          task.depends_on.some((id) => {
            const dep = jobs.get(id);
            if (!dep || dep.project !== task.project) return true;
            return (
              !dependencySatisfied(dep) &&
              [
                "PROPOSAL_ACCEPTED",
                "FAILED",
                "REJECTED",
                "CANCELLED",
                "BLOCKED",
                "STALE",
              ].includes(dep.status)
            );
          })
        )
          add("blocked", "dependency");
        break;
    }
  }

  return rows.sort(
    (a, b) => priority[a.kind] - priority[b.kind] || b.at - a.at,
  );
}

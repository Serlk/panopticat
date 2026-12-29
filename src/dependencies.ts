import type { Task } from "./types";

/** Match the orchestrator's readiness rule. Implementations unblock after integration. */
export function dependencySatisfied(
  dependency:
    Pick<Task, "kind" | "status" | "rollback" | "pending_rollback"> | undefined,
): boolean {
  if (!dependency || dependency.rollback || dependency.pending_rollback)
    return false;
  return (
    dependency.status === (dependency.kind === "task" ? "APPLIED" : "COMPLETED")
  );
}

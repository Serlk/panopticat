import type { Task } from "./types";

/** Match the orchestrator's readiness rule. Implementations unblock after integration. */
export function dependencySatisfied(
  dependency: Pick<Task, "kind" | "status"> | undefined,
): boolean {
  if (!dependency) return false;
  return (
    dependency.status === (dependency.kind === "task" ? "APPLIED" : "COMPLETED")
  );
}

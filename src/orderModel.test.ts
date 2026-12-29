import test from "node:test";
import assert from "node:assert/strict";
import { archivedTurn, observations } from "./orderModel.ts";
import type { Data } from "./api.ts";
import type { Task } from "./types.ts";

function row(id: string, project = "a", status = "READY", source = "manual") {
  return {
    task_id: id,
    project,
    status,
    owner: "auto",
    criteria: "ok",
    title: "One task",
    source,
    depends_on: [],
    updated: 1,
  } as unknown as Task;
}
function snapshot(...tasks: Task[]) {
  return {
    tasks,
    projects: [{ id: "a" }, { id: "b" }],
    codex_limits: { at: 50 },
    kimi_snapshot: { at: 50 },
    quota_refresh_seconds: 300,
  } as unknown as Data;
}
test("Duplicate candidates stay in one project and exclude receipts and turns", () => {
  const d = snapshot(
    row("first"),
    row("second", "b"),
    row("worker", "a", "READY", "worker"),
    row("turn", "a", "COMPLETED", "codex"),
  );
  assert.equal(observations(d, "", 100).length, 0);
  d.tasks.push({ ...row("match"), title: " ONE    task " });
  assert.deepEqual(
    observations(d, "", 100).map((x) => x.kind),
    ["title", "duplicate"],
  );
  assert.equal(observations(d, "b", 100).length, 0);
});
test("Only completed Codex activity is foldable, errors and stale runs remain visible", () => {
  const d = snapshot(
    row("1", "a", "FAILED", "codex"),
    row("2", "a", "STALE", "codex"),
    row("3", "a", "COMPLETED"),
    row("4", "a", "COMPLETED", "codex"),
  );
  assert.deepEqual(
    d.tasks.filter(archivedTurn).map((x) => x.task_id),
    ["4"],
  );
  assert.deepEqual(
    observations(d, "", 100).map((x) => x.kind),
    ["failed", "stale"],
  );
  assert.equal(
    observations(d, "", 800).filter((x) => x.kind === "quota").length,
    2,
  );
});
test("Missing and fulfilled dependencies have distinct evidence", () => {
  const d = snapshot(
    { ...row("1", "a", "APPLIED", "worker"), kind: "task" },
    {
      ...row("2", "a", "QUEUED", "worker"),
      depends_on: ["1", "missing"],
    },
  );
  assert.deepEqual(
    observations(d, "a", 100).map((x) => x.kind),
    ["unknown"],
  );
});

test("a reverted implementation still blocks the dependent work", () => {
  const d = snapshot(
    {
      ...row("1", "a", "APPLIED", "worker"),
      kind: "task",
      rollback: "a".repeat(40),
    },
    {
      ...row("2", "a", "QUEUED", "worker"),
      depends_on: ["1"],
    },
  );
  assert.deepEqual(
    observations(d, "a", 100).map((x) => [x.kind, x.evidence]),
    [["dependency", "ROLLED_BACK"]],
  );
});

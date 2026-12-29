import assert from "node:assert/strict";
import { test } from "node:test";
import { dependencySatisfied } from "./dependencies.ts";

test("queued tasks wait for an implementation to reach integration", () => {
  for (const status of ["COMPLETED", "REVIEW_PENDING", "APPROVED", "FAILED"]) {
    assert.equal(dependencySatisfied({ kind: "task", status }), false);
  }
  assert.equal(dependencySatisfied({ kind: "task", status: "APPLIED" }), true);
});

test("analysis dependencies require completion and missing tasks block", () => {
  assert.equal(dependencySatisfied(undefined), false);
  assert.equal(
    dependencySatisfied({ kind: "analyze", status: "COMPLETED" }),
    true,
  );
  assert.equal(
    dependencySatisfied({ kind: "research", status: "RUNNING" }),
    false,
  );
  assert.equal(
    dependencySatisfied({ kind: "research", status: "APPLIED" }),
    false,
  );
});

test("rollback does not satisfy a dependency even after APPLIED returns", () => {
  for (const extra of [
    { rollback: "a".repeat(40) },
    { pending_rollback: "b".repeat(40) },
  ])
    assert.equal(
      dependencySatisfied({ kind: "task", status: "APPLIED", ...extra }),
      false,
    );
});

import test from "node:test";
import assert from "node:assert/strict";
import { taskIssue } from "./taskIssues.ts";
test("Snapshot diagnostics stay distinct from empty responses and legacy failures", () => {
  const ru = (a: string) => a,
    en = (_: string, b: string) => b;
  assert.match(taskIssue("snapshot_path_blocked", ru)!, /исключённым/);
  assert.match(taskIssue("snapshot_sensitive", en)!, /secret/);
  assert.match(taskIssue("empty_result", ru)!, /отчёт/);
  assert.match(taskIssue("policy_or_empty_result", ru)!, /не записана/);
  assert.equal(taskIssue("quota", en), "quota");
});

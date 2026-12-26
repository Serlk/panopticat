import assert from "node:assert/strict";
import test from "node:test";
import { attentionItems, type AttentionTask } from "./attentionModel.ts";

const projects = [
  { id: "game", archived: false, stage: "ACTIVE_DEVELOPMENT" },
  { id: "archived", archived: true, stage: "ARCHIVED" },
  { id: "paused", archived: false, stage: "PAUSED" },
  { id: "app", archived: false, stage: "TESTING" },
];

function job(id: string, extra: Partial<AttentionTask>): AttentionTask {
  return {
    task_id: id,
    project: "game",
    title: id,
    updated: 1700000000,
    kind: "task",
    phase: "task",
    status: "REVIEW_PENDING",
    source: "worker",
    retry: null,
    reason: null,
    depends_on: [],
    tests: [],
    ...extra,
  };
}

test("the inbox distinguishes plans, implementation review and integration", () => {
  const tasks = [
    job("ordinary", {}),
    job("candidate", { status: "APPROVED" }),
    job("plan", { phase: "plan", kind: "task", omitted_links: 1 }),
    job("partial", { omitted_sensitive: 2 }),
    job("missing-test", { test_configured: false }),
    job("test-failed", { tests: [{ exit: 1, at: 1 }] }),
  ];
  assert.deepEqual(
    attentionItems({ tasks, projects, controls: { paused: false } }).map(
      ({ id, kind, detail }) => [id, kind, detail],
    ),
    [
      ["plan", "plan", "plan"],
      ["ordinary", "review", "review"],
      ["partial", "review", "partial"],
      ["missing-test", "review", "tests_missing"],
      ["test-failed", "review", "tests_failed"],
      ["candidate", "integration", "integration"],
    ],
  );
});

test("observation cards, discarded retries and archives stay out of the inbox", () => {
  const tasks = [
    job("original", { status: "FAILED", retry: "retry" }),
    job("retry", { status: "FAILED", reason: "no_changes" }),
    job("archived-task", { project: "archived", status: "FAILED" }),
    job("background-review", { advisory: true, status: "FAILED" }),
    job("chat-turn", { source: "codex", status: "STALE" }),
    job("cleanup-receipt", { source: "receipt", status: "FAILED" }),
    job("manual", { source: "manual", status: "BLOCKED" }),
    job("finished", { status: "APPLIED" }),
  ];
  assert.deepEqual(
    attentionItems({ tasks, projects, controls: { paused: false } }).map(
      ({ id, kind, reason }) => [id, kind, reason],
    ),
    [
      ["retry", "failed", "no_changes"],
      ["manual", "blocked", undefined],
    ],
  );
});

test("a queue entry calls for attention only when paused or dependencies cannot progress", () => {
  const tasks = [
    job("work", { status: "RUNNING" }),
    job("plain", { status: "QUEUED" }),
    job("next", { status: "QUEUED", depends_on: ["work"] }),
    job("paused-project", { project: "paused", status: "QUEUED" }),
    job("removed-parent", { status: "QUEUED", depends_on: ["absent"] }),
    job("parent-failed", { status: "FAILED" }),
    job("dependent", { status: "QUEUED", depends_on: ["parent-failed"] }),
    job("invalid-project", {
      project: "app",
      status: "QUEUED",
      depends_on: ["work"],
    }),
    job("provider", { status: "WAITING_FOR_PROVIDER", reason: "quota" }),
  ];
  assert.deepEqual(
    attentionItems({ tasks, projects, controls: { paused: false } }).map(
      ({ id, detail }) => [id, detail],
    ),
    [
      ["parent-failed", "failed"],
      ["paused-project", "project_paused"],
      ["removed-parent", "dependency"],
      ["dependent", "dependency"],
      ["invalid-project", "dependency"],
      ["provider", "provider"],
    ],
  );
  assert.equal(
    attentionItems({ tasks, projects, controls: { paused: true } }).find(
      (x) => x.id === "plain",
    )?.detail,
    "queue_paused",
  );
});

test("accepted proposals leave the review inbox without releasing dependent work", () => {
  const tasks = [
    job("accepted", { status: "PROPOSAL_ACCEPTED" }),
    job("dependent", { status: "QUEUED", depends_on: ["accepted"] }),
    job("current", { operator_ack: "abc", result_revision: "abc" }),
    job("stale", { operator_ack: "abc", result_revision: "def" }),
  ];
  assert.deepEqual(
    attentionItems({ tasks, projects, controls: { paused: false } }).map(
      (x) => [x.id, x.detail],
    ),
    [
      ["current", "independent"],
      ["stale", "review"],
      ["dependent", "dependency"],
    ],
  );
});

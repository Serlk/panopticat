import { test } from "node:test";
import assert from "node:assert/strict";
import {
  replayBlocked,
  awaitingDispatch,
  deliveryLabel,
  diagnosticLabel,
  deliverySummary,
  mergeCounts,
} from "./delivery.ts";
import { attentionItems, type AttentionTask } from "./attentionModel.ts";

const en = (_: string, text: string) => text;
test("normal waits, live invocations and unresolved attempts have distinct semantics", () => {
  assert.equal(
    replayBlocked({ status: "RUNNING", delivery: "MAY_HAVE_SENT" }),
    false,
  );
  assert.equal(
    replayBlocked({ status: "WAITING_FOR_PROVIDER", reason: "quota" }),
    false,
  );
  assert.equal(
    replayBlocked({ status: "WAITING_FOR_PROVIDER", reason: "uncertain" }),
    true,
  );
  assert.equal(
    replayBlocked({
      status: "WAITING_FOR_PROVIDER",
      reason: "quota",
      delivery: "UNKNOWN",
    }),
    true,
  );
  assert.equal(
    replayBlocked({ status: "CANCELLED", delivery: "MAY_HAVE_SENT" }),
    true,
  );
  assert.equal(
    replayBlocked({ status: "FAILED", delivery: "RECEIVED" }),
    false,
  );
  assert.equal(replayBlocked({ status: "FAILED", replay_blocked: true }), true);
  assert.equal(deliveryLabel("RETURNED", en), "Result saved");
});
test("unknown attempt does not look like ordinary waiting in attention center", () => {
  const task: AttentionTask = {
    project: "demo",
    task_id: "x",
    title: "read",
    kind: "analyze",
    phase: "analyze",
    status: "WAITING_FOR_PROVIDER",
    reason: "quota",
    delivery: "UNKNOWN",
    updated: 1,
    depends_on: [],
    tests: [],
    retry: null,
  };
  const items = attentionItems({
    tasks: [task],
    projects: [{ id: "demo", archived: false, stage: "TESTING" }],
    controls: { paused: false },
  });
  assert.equal(items[0].detail, "uncertain");
});
test("delivery groups retain all attempts without mutating per-project data", () => {
  const first = { RETURNED: 2, UNKNOWN: 1 };
  const rows = mergeCounts(first, { RETURNED: 1, UNRECORDED: 2 });
  assert.deepEqual(rows, { RETURNED: 3, UNKNOWN: 1, UNRECORDED: 2 });
  assert.deepEqual(first, { RETURNED: 2, UNKNOWN: 1 });
  assert.equal(mergeCounts(first, undefined), undefined);
  assert.match(deliverySummary(rows!, en), /Result saved · 3/);
});

test("a peer quota signal does not count blocked deliveries as queued", () => {
  const waiting = { status: "WAITING_FOR_PROVIDER", reason: "quota" };
  assert.equal(awaitingDispatch(waiting), true);
  assert.equal(awaitingDispatch({ ...waiting, delivery: "UNKNOWN" }), false);
  assert.equal(awaitingDispatch({ status: "QUEUED" }), true);
  assert.equal(awaitingDispatch({ status: "RUNNING" }), false);
});

import {
  attemptMeter,
  modelCoverage,
  modelSummary,
  type Attribution,
} from "./delivery.ts";
const pair: Attribution = {
  assigned: "fixture",
  observed: "test",
  evidence: "HOOK",
  comparison: "MISMATCH",
};
test("model labels distinguish requested, missing, mixed and partial spending", () => {
  assert.match(
    modelSummary(pair, en),
    /Assignment · fixture .*Requested model · test .*MISMATCH/,
  );
  const meter = {
    provider: "codex",
    at: 1,
    reason: null,
    attribution: pair,
    complete: false,
  };
  assert.match(attemptMeter(meter, en), /Tokens · —/);
  assert.match(
    attemptMeter({ ...meter, tokens: 17 }, en),
    /Tokens · 17 \(partial\)/,
  );
  assert.match(
    modelSummary({ ...pair, comparison: "MIXED", observed: "UNKNOWN" }, en),
    /multiple models/,
  );
  assert.match(
    modelSummary(
      { ...pair, comparison: "MATCH", evidence: "CLI", observed: "fixture" },
      en,
    ),
    /CLI selection · fixture/,
  );
});
test("model coverage does not count chat, missing or mixed as identified", () => {
  const worker = { source: "worker", attempts: 2, attribution: pair };
  assert.deepEqual(
    modelCoverage([
      worker,
      { ...worker, source: "chat" },
      { source: "worker", attempts: 1 },
      { ...worker, attribution: { ...pair, comparison: "MIXED" } },
    ]),
    { attempts: 5, identified: 2, mismatch: 2, mixed: 2, missing: 1 },
  );
});

test("diagnostics describe observed signals and reject unexpected content", () => {
  const d = {
    stage: "EXIT",
    code: 17,
    stdout: true,
    stderr: false,
    bridge: false,
    hint: "DNS",
  } as const;
  assert.match(
    diagnosticLabel(d, en),
    /Launcher exit code 17 .*Possible cause .*name resolution .*No workspace request observed .*stdout/,
  );
  assert.match(
    diagnosticLabel(
      { ...d, code: 0, stage: "PARSE", hint: "UNKNOWN" },
      (ru) => ru,
    ),
    /причина не установлена/,
  );
  assert.equal(diagnosticLabel(undefined, en), "");
  for (const bad of [
    { code: -1 },
    { hint: "constructor" },
    { hint: "<script>" },
    { code: "5" },
    { bridge: "true" },
    { stage: "PARSE" },
  ]) {
    assert.equal(diagnosticLabel({ ...d, ...bad } as typeof d, en), "");
  }
});

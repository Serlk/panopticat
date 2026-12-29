import { strict as assert } from "node:assert";
import test from "node:test";
import {
  asSnapshot,
  validPilotInputs,
  workloadBreakdown,
  type WorkloadCost,
  liveNodes,
  type NodeFeed,
  type LabNode,
  boundedInt,
  canTrain,
  cloudTokensPerAccepted,
  type Workflow,
  ragPerDelivery,
  type WorkflowComponent,
  perDelivery,
  comparisonMetricRows,
  inferenceFor,
  type LabModel,
  type InferenceMeasurement,
  datasetRef,
  eligibleActions,
  type LabCohort,
  type LabComparison,
  type LabDataset,
  type LabJob,
  type LabSnapshot,
} from "./labModel.ts";

test("lab snapshots never cross project or API version boundaries", () => {
  const snapshot: LabSnapshot = {
    version: 1,
    project: "demo",
    nodes: [],
    datasets: [],
    models: [],
    jobs: [],
    efficiency: [],
    experiments: [],
  };
  assert.equal(asSnapshot(snapshot, "demo"), snapshot);
  assert.equal(asSnapshot(snapshot, "other"), undefined);
  assert.equal(
    asSnapshot({ ...snapshot, models: null } as unknown as LabSnapshot, "demo"),
    undefined,
  );
});

test("training needs consent and both purpose grants", () => {
  const dataset = {
    id: "fixture",
    version: 2,
    digest: "a".repeat(64),
    status: "READY",
    method: "linear",
    train: true,
    evaluate: true,
    consent: true,
  } as LabDataset;
  assert.equal(canTrain(dataset), true);
  const tokens: LabDataset = {
    ...dataset,
    method: "lora",
    base: { id: "base", version: 1, digest: "b".repeat(64) },
  };
  assert.equal(canTrain(tokens), false);
  assert.equal(canTrain({ ...tokens, lora_ready: true }), true);
  assert.equal(
    canTrain({ ...tokens, lora_ready: true, base: undefined }),
    false,
  );
  assert.equal(canTrain({ ...tokens, lora_ready: true, train: false }), false);
  const preference: LabDataset = {
    ...tokens,
    method: "dpo",
    lora_ready: true,
    format: "token-preferences-jsonl-v1",
    preference_source: "independent_human",
    permits_preference_training: true,
  };
  assert.equal(canTrain(preference), true);
  assert.equal(
    canTrain({ ...preference, permits_preference_training: false }),
    false,
  );
  assert.equal(
    canTrain({ ...preference, preference_source: "unknown" }),
    false,
  );
  assert.equal(
    canTrain({ ...preference, format: "token-pairs-jsonl-v1" }),
    false,
  );
  const distill: LabDataset = {
    ...tokens,
    method: "distillation",
    format: "token-distillation-jsonl-v1",
    lora_ready: true,
    training_source: "local_teacher",
    permits_distillation: true,
    teacher: { id: "local", version: 2, digest: "c".repeat(64) },
    holdout: { id: "holdout", version: 1 },
    targets: "offline_logits",
  };
  assert(canTrain(distill));
  for (const patch of [
    { teacher: undefined },
    { holdout: undefined },
    { training_source: "cloud" },
    { permits_distillation: false },
    { lora_ready: false },
  ])
    assert(!canTrain({ ...distill, ...patch }));
  assert.equal(canTrain({ ...dataset, evaluate: false }), false);
  assert.equal(canTrain({ ...dataset, status: "REVOKED" }), false);
  assert.equal(canTrain({ ...dataset, consent: false }), false);
  assert.deepEqual(datasetRef(dataset), {
    dataset: dataset.id,
    version: dataset.version,
    digest: dataset.digest,
  });
  assert.equal(boundedInt("1", 1, 30), 1);
  assert.equal(boundedInt("1e1", 1, 30), null);
  assert.equal(boundedInt("31", 1, 30), null);
});

test("terminal or unknown job statuses have no controls", () => {
  const job = (status: string) => ({ status }) as LabJob;
  assert.deepEqual(eligibleActions(job("RUNNING")), ["pause", "cancel"]);
  assert.deepEqual(eligibleActions(job("PAUSED")), ["resume", "cancel"]);
  assert.deepEqual(eligibleActions(job("COMPLETED")), []);
  assert.deepEqual(eligibleActions(job("UNKNOWN")), []);
});

test("tokens per accepted task uses only fully measured accepted tasks from one cloud provider", () => {
  const cohort = {
    provider: "codex",
    accepted: 4,
    attempts: 5,
    measured_attempts: 5,
    known_tokens: 1100,
    accepted_measured: 2,
    accepted_measured_tokens: 500,
  } as LabCohort;
  assert.equal(cloudTokensPerAccepted(cohort), 250);
  assert.equal(
    cloudTokensPerAccepted({ ...cohort, measured_attempts: 4 }),
    250,
  );
  assert.equal(
    cloudTokensPerAccepted({ ...cohort, accepted_measured: 0 }),
    null,
  );
  assert.equal(cloudTokensPerAccepted({ ...cohort, provider: "strata" }), null);
});

const comparison: LabComparison = {
  id: "eval-1",
  model: "model-b",
  method: "linear",
  target: "testing",
  dataset: "holdout",
  version: 2,
  status: "NOT_IMPROVED",
  samples: 32,
  groups: 32,
  metric: "f1",
  baseline_name: "category_by_kind",
  baseline: { f1: 0.25, loss: NaN, recall: 0 },
  candidate: { f1: 0.5, loss: 0.375 },
  incumbent: { f1: 0.75 },
  active_id: "model-a",
  elapsed_ms: 2,
  created: 1,
  digest: "a".repeat(64),
  reason: "incumbent_not_beaten",
};

test("holdout metrics keep zeros and distinguish missing values from no change", () => {
  const [f1, recall, loss] = comparisonMetricRows(comparison);
  assert.deepEqual(f1, {
    metric: "f1",
    baseline: 0.25,
    candidate: 0.5,
    incumbent: 0.75,
    deltaBaseline: 0.25,
    deltaIncumbent: -0.25,
  });
  assert.equal(recall.baseline, 0);
  assert.equal(recall.candidate, null);
  assert.equal(recall.deltaBaseline, null);
  assert.equal(loss.baseline, null);
  assert.equal(loss.deltaBaseline, null);
  const [tied] = comparisonMetricRows({
    ...comparison,
    baseline: { f1: 0 },
    candidate: { f1: 0 },
    incumbent: null,
  });
  assert.equal(tied.deltaBaseline, 0);
  assert.equal(tied.deltaIncumbent, null);
});

test("rerank comparisons show ranking metrics in cutoff order", () => {
  const rows = comparisonMetricRows({
    ...comparison,
    method: "rerank",
    metric: "ndcg_at_5",
    baseline_name: "search_fusion",
    baseline: { mrr: 0.25, ndcg_at_5: 0.5 },
    candidate: { recall_at_5: 0.5, ndcg_at_5: 0.75 },
    incumbent: null,
  });
  assert.deepEqual(
    rows.map((row) => row.metric),
    ["ndcg_at_5", "recall_at_5", "mrr"],
  );
  assert.equal(rows[0].deltaBaseline, 0.25);
});

test("lab comparison collection is optional for older snapshots", () => {
  const snapshot: LabSnapshot = {
    version: 1,
    project: "demo",
    nodes: [],
    datasets: [],
    models: [],
    jobs: [],
    efficiency: [],
    experiments: [],
  };
  assert.equal(asSnapshot(snapshot, snapshot.project)?.comparisons, undefined);
  const updated = { ...snapshot, comparisons: [comparison] };
  assert.equal(
    asSnapshot(updated, snapshot.project)?.comparisons?.[0],
    comparison,
  );
  assert.equal(
    asSnapshot(
      { ...snapshot, comparisons: null } as unknown as LabSnapshot,
      snapshot.project,
    ),
    undefined,
  );
});

test("delivery spend includes lost attempts without pooling models or filling gaps", () => {
  const part = {
    attempts: 3,
    complete: 3,
    reported: 3,
    tokens: 130,
  } as WorkflowComponent;
  const other = {
    attempts: 1,
    complete: 1,
    reported: 1,
    tokens: 10,
  } as WorkflowComponent;
  const group = {
    covered: 3,
    closed: 3,
    accepted: 2,
    components: [part, other],
  } as Workflow;
  assert.equal(perDelivery(group, part), 65);
  assert.equal(perDelivery(group, other), 5);
  assert.equal(perDelivery({ ...group, unsettled: true }, part), null);
  assert.equal(perDelivery({ ...group, covered: 2 }, part), null);
  assert.equal(perDelivery({ ...group, accepted: 0 }, part), null);
  assert.equal(
    perDelivery(
      { ...group, components: [part, { ...other, complete: 0 }] },
      part,
    ),
    null,
  );
  assert.equal(perDelivery(group, { ...part }), null);
});

test("context extraction keeps byte counts, missing categories and zero recall distinct", () => {
  const values = comparisonMetricRows({
    ...comparison,
    target: "context_extract",
    metric: "context_bytes",
    baseline_name: "all_units",
    baseline: { context_bytes: 2048, incomplete_groups: 0, fact_recall: 1 },
    candidate: { context_bytes: 1536, incomplete_groups: 1, fact_recall: 0 },
    incumbent: null,
  });
  assert.deepEqual(
    values.map((row) => [row.metric, row.deltaBaseline]),
    [
      ["context_bytes", -512],
      ["incomplete_groups", 1],
      ["fact_recall", -1],
    ],
  );
});

test("diagnostic comparisons keep actual zeros without inventing calibration for a binary rule", () => {
  const values = comparisonMetricRows({
    ...comparison,
    baseline_name: "diagnostic_signal",
    target: "diag_memory",
    baseline: { fp: 0, fn: 30 },
    candidate: { ece: 0.125, fp: 0, fn: 0 },
    incumbent: null,
  });
  assert.deepEqual(
    values.map((r) => [r.metric, r.baseline, r.candidate, r.deltaBaseline]),
    [
      ["ece", null, 0.125, null],
      ["fp", 0, 0, 0],
      ["fn", 30, 0, -30],
    ],
  );
});

test("owner measurements require the live model and the precise assessed report", () => {
  const sample: InferenceMeasurement = {
    protocol: "cpu-batch-v1",
    model: comparison.model,
    model_version: 1,
    comparison: "b".repeat(64),
    report_digest: comparison.digest,
    digest: "c".repeat(64),
    environment: "d".repeat(64),
    measurement_digest: "e".repeat(64),
    version: 1,
    node: "local-cpu",
    arch: "x86_64",
    available_cpus: null,
    measured_at: 123,
    rows: 8,
    evaluations: 8,
    repetitions: 20,
    repeatable: true,
    batch_p50_ms: 1,
    batch_p95_ms: 2,
    batch_cpu_mean_ms: 0,
    process_peak_rss_bytes: null,
    target: "linear",
  };
  const card: LabComparison = {
    ...comparison,
    status: "PASSED",
    id: sample.comparison,
    inference: sample,
  };
  const model = {
    id: card.model,
    version: 1,
    architecture: sample.target,
    eligibility: "CHECK_ON_USE",
    status: "ACTIVE",
    digest: sample.digest,
    environment: sample.environment,
    evaluation: { comparison: card.id, report_digest: card.digest },
  } as LabModel;
  assert.equal(inferenceFor(card, [model]), sample);
  const request: InferenceMeasurement = {
    ...sample,
    protocol: "cpu-request-v1",
    rows: 1,
    evaluations: 1,
    mean_ms: 1.2,
    groups: 1,
    stages_ms: {
      prepare: 0.1,
      verify: 0.5,
      score: 0.2,
      output: 0.1,
      recheck: 0.3,
    },
  };
  assert.equal(inferenceFor({ ...card, inference: request }, [model]), request);
  for (const change of [
    { mean_ms: 1.5 },
    { groups: 0 },
    { groups: 2 },
    { mean_ms: NaN },
    { rows: 2, evaluations: 2 },
    { stages_ms: null },
    { stages_ms: { ...request.stages_ms, output: -1 } },
    { stages_ms: { ...request.stages_ms, recheck: NaN } },
    { stages_ms: { ...request.stages_ms, extra: 0 } },
  ]) {
    assert.equal(
      inferenceFor(
        {
          ...card,
          inference: { ...request, ...change } as InferenceMeasurement,
        },
        [model],
      ),
      undefined,
    );
  }
  assert.equal(inferenceFor(comparison, [model]), undefined);
  assert.equal(
    inferenceFor({ ...card, status: "BLOCKED" }, [model]),
    undefined,
  );
  assert.equal(inferenceFor(card, []), undefined);
  for (const change of [
    { status: "RETIRED" },
    { id: "other" },
    { version: 2 },
    { digest: card.digest },
    { eligibility: "BLOCKED" },
    { environment: "e".repeat(64) },
    { evaluation: undefined },
  ]) {
    assert.equal(
      inferenceFor(card, [{ ...model, ...change } as LabModel]),
      undefined,
    );
  }
  for (const change of [
    { version: 0 },
    { model_version: 2 },
    { target: "rerank" },
    { protocol: "next" },
    { model: "other" },
    { comparison: sample.digest },
    { report_digest: sample.digest },
    { rows: 0 },
    { batch_p95_ms: 0 },
    { batch_cpu_mean_ms: NaN },
    { process_peak_rss_bytes: -1 },
    { evaluations: 9 },
    { measurement_digest: "<img>" },
    { measured_at: Infinity },
  ]) {
    assert.equal(
      inferenceFor(
        {
          ...card,
          inference: { ...sample, ...change } as InferenceMeasurement,
        },
        [model],
      ),
      undefined,
    );
  }
});

test("RAG cost includes failed tasks, respects each denominator and never divides by missing acceptance", () => {
  const part = { provider: "codex", model: "m", enabled: 360, disabled: 400 };
  const pair = {
    kind: "analyze",
    complexity: "normal",
    category: "research",
    components: [part],
    enabled: { closed: 4, accepted: 3, with_hints: 2 },
    disabled: { closed: 4, accepted: 4, with_hints: 0 },
  };
  assert.deepEqual(ragPerDelivery(pair, part, 3), {
    enabled: 120,
    disabled: 100,
    change: 20,
  });
  assert.equal(ragPerDelivery(pair, part, 4), null);
  assert.equal(ragPerDelivery(pair, { ...part }, 3), null);
  part.disabled = 0;
  assert.equal(ragPerDelivery(pair, part, 3)?.disabled, 0);
  pair.enabled.accepted = 0;
  assert.equal(ragPerDelivery(pair, part, 3), null);
});

test("reservations bind the exact project, hide stale grants and cannot replace inventory", () => {
  const local = {
    mode: "DEVELOPMENT",
    reservation: "",
    npu_reservation: "",
    draining: false,
    training: true,
    lease: null,
    workloads: [],
  };
  const feed: NodeFeed = {
    version: 1,
    project: "one",
    observed_at: 20,
    local,
    remote: [],
  };
  const nodes = [
    { id: "local-cpu", observed_at: 5 },
    { id: "strata", admission: "busy", workloads: [{}] },
  ] as LabNode[];
  for (const invalid of [
    undefined,
    { ...feed, version: 2 },
    { ...feed, local: { ...local, training: "yes" } },
    { ...feed, remote: [null] },
    { ...feed, local: { ...local, workloads: null } },
  ])
    assert.deepEqual(liveNodes(nodes, invalid as NodeFeed, "one"), []);
  assert.deepEqual(liveNodes(nodes, feed, "two"), []);
  Object.assign(local, { id: "injected", observed_at: 22 });
  const result = liveNodes(nodes, feed, "one");
  assert.equal(result[0].training, true);
  assert.equal(result[0].id, "local-cpu");
  assert.equal(result[0].observed_at, 5);
  assert.equal(result[1].admission, "UNKNOWN");
  for (const extra of [
    { draining: true },
    { lease: "x" },
    { reservation: "busy" },
  ])
    assert.equal(
      liveNodes(nodes, { ...feed, local: { ...local, ...extra } }, "one")[0]
        .training,
      false,
    );
});

test("purpose rollups preserve null, observed zero, scope and model boundaries", () => {
  const cost: WorkloadCost = {
    attempts: 1,
    reported: 0,
    complete: 0,
    tokens: null,
    failed: 0,
    failed_reported: 0,
    failed_tokens: null,
    timed: 0,
    seconds: null,
  };
  const item = (
    provider: string,
    model: string,
    category: string,
    tokens: number | null,
  ) =>
    ({
      provider,
      model,
      category,
      cost_by_source: {
        PRIMARY: { ...cost, tokens, reported: Number(tokens != null) },
        REVIEW: cost,
      },
    }) as LabCohort;
  const rows = [
    item("kimi", "a", "testing", null),
    item("kimi", "a", "research", 0),
    item("kimi", "b", "testing", 7),
    item("other", "a", "testing", 12),
    {} as LabCohort,
  ];
  const parts = workloadBreakdown(rows, () => true);
  assert.deepEqual(
    parts.map((p) => p.total.tokens),
    [0, 7, 12, null, null, null],
  );
  assert.equal(parts[0].total.attempts, 2);
  assert.equal(parts[0].total.reported, 1);
  assert.equal(parts[0].total.seconds, null);
  assert.equal(parts[0].total.failed_tokens, null);
  const filtered = workloadBreakdown(
    rows,
    (r, s) => r.category === "testing" && s === "PRIMARY",
  );
  assert.deepEqual(
    filtered.map((p) => p.total.tokens),
    [null, 7, 12],
  );
  assert.equal(filtered[0].total.attempts, 1);
  assert.equal(rows[0].cost_by_source?.PRIMARY?.tokens, null);
});

test("pilot input summaries require three complete sets of nonnegative counts", () => {
  const row = {
    development: 1,
    control: 1,
    candidates: 0,
    pairs: 1,
    too_small: 0,
    overlap: 0,
    contracts: 1,
    runtime_missing: 0,
    excluded: 0,
    minimum: 30,
    active_mismatch: 0,
    registered: 0,
    recorded: 0,
    other_plans: 0,
  };
  const snapshot = {
    version: 1,
    partial: false,
    observed_at: 123,
    tracks: { A: row, B: row, C: row },
  };
  assert.ok(validPilotInputs(snapshot));
  const confirmation = {
    history: "CURRENT",
    reserved: 1,
    exposed: 0,
    unchecked: 0,
    clear: 0,
    exploratory_only: 0,
  };
  const check = (patch: Partial<typeof confirmation> | null) =>
    validPilotInputs({
      ...snapshot,
      tracks: {
        ...snapshot.tracks,
        A: { ...row, confirmation: patch && { ...confirmation, ...patch } },
      },
    });
  assert.ok(check({}));
  assert.ok(check({ history: "PENDING", reserved: 0, unchecked: 1 }));
  for (const patch of [
    null,
    { history: "ON_REGISTRATION" },
    { history: "other" },
    { exposed: 1 },
    { reserved: -1, exposed: 2 },
    { exploratory_only: 1 },
    { reserved: 0, unchecked: 1 },
    { history: "BLOCKED", reserved: 0, clear: 1 },
  ])
    assert.equal(check(patch), false);

  for (const value of [
    null,
    undefined,
    { ...snapshot, version: 2 },
    { ...snapshot, tracks: {} },
    ...[
      undefined,
      { ...row, registered: -1 },
      { ...row, minimum: 0 },
      { ...row, active_mismatch: 0.1 },
    ].map((C) => ({ ...snapshot, tracks: { ...snapshot.tracks, C } })),
  ])
    assert.equal(validPilotInputs(value), false);
});

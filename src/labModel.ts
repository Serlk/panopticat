export type LabNode = {
  id: string;
  mode: string;
  reservation?: string;
  health: string;
  cpu_percent: number | null;
  ram_free_mb: number | null;
  vram_used_mb: number | null;
  disk_free_mb?: number | null;
  temperature_c: number | null;
  npu: boolean | null;
  training: boolean;
  lease: string | null;
  logical_cpus?: number | null;
  ram_total_mb?: number;
  process_count?: number;
  observed_at?: number | null;
  npu_reservation?: string;
  draining?: boolean;
  admission?: string;
  recovery?: "GENERATION_REQUIRED" | "OPERATOR";
  project_read?: boolean | null;
  model?: string | null;
  access?: "LOOPBACK_TUNNEL";
  capabilities?: string[];
  game?: boolean | null;
  loaded?: boolean | null;
  inference_active?: number | null;
  inference_queued?: number | null;
  gpu_percent?: number | null;
  gpus?: {
    index: number;
    busy_percent: number | null;
    vram_used_mb: number | null;
    vram_total_mb: number | null;
  }[];
  workloads?: {
    device: string;
    kind: string;
    state: string;
    since: number;
    heartbeat: number | null;
    task_id?: string | null;
  }[];
};

type Reservations = NonNullable<LabNode["workloads"]>;
export type NodeFeed = {
  version: 1;
  project: string;
  observed_at: number;
  local: Required<
    Pick<
      LabNode,
      | "mode"
      | "reservation"
      | "npu_reservation"
      | "draining"
      | "training"
      | "lease"
      | "workloads"
    >
  >;
  remote: Reservations;
};

function validReservations(rows: Reservations, max: number) {
  return (
    Array.isArray(rows) &&
    rows.length <= max &&
    rows.every(
      (row) =>
        row &&
        typeof row.device === "string" &&
        typeof row.kind === "string" &&
        typeof row.state === "string" &&
        Number.isFinite(row.since) &&
        (row.task_id == null || typeof row.task_id === "string"),
    )
  );
}

// Only reservations are live. Do not refresh sensor timestamps or trust
// inventory fields from the faster endpoint.
export function liveNodes(
  nodes: LabNode[],
  feed: NodeFeed | undefined,
  project: string,
): LabNode[] {
  const local = feed?.local;
  if (
    !local ||
    feed.version !== 1 ||
    feed.project !== project ||
    !Number.isFinite(feed.observed_at) ||
    typeof local.training !== "boolean" ||
    typeof local.draining !== "boolean" ||
    typeof local.mode !== "string" ||
    typeof local.reservation !== "string" ||
    typeof local.npu_reservation !== "string" ||
    !(local.lease === null || typeof local.lease === "string") ||
    !validReservations(local.workloads, 65) ||
    !validReservations(feed.remote, 1)
  )
    return [];
  return nodes.map((node) => {
    if (node.id === "local-cpu") {
      const { mode, reservation, npu_reservation, draining, lease, workloads } =
        local;
      const training =
        local.training &&
        !draining &&
        !reservation &&
        !lease &&
        !workloads.length;
      return {
        ...node,
        mode,
        reservation,
        npu_reservation,
        draining,
        training,
        lease,
        workloads,
      };
    }
    if (node.id !== "strata") return node;
    const state = feed.remote[0]?.state;
    const admission = state
      ? state === "ACTIVE"
        ? "busy"
        : state
      : node.workloads?.length
        ? "UNKNOWN"
        : node.admission;
    return { ...node, workloads: feed.remote, admission };
  });
}

type BaseRef = { id: string; version: number; digest: string };
type Targets = "offline_logits" | "offline_response";
type Distillation = {
  teacher: BaseRef;
  targets: Targets;
  temperature?: number;
};
type Adapter = {
  distillation?: Distillation;
  beta?: number;
  base: BaseRef;
  rank: number;
  last_layers: number;
  learning_rate: number;
  accumulation: number;
  checkpointing: boolean;
};
export type LabDataset = {
  benchmark?: { target: string };
  base?: BaseRef;
  lora_ready?: boolean;
  teacher?: BaseRef;
  targets?: Targets;
  training_source?: string;
  permits_distillation?: boolean;
  holdout?: { id: string; version: number };
  preference_source?: string;
  permits_preference_training?: boolean;
  id: string;
  version: number;
  digest: string;
  origin: string;
  license: string;
  author: string;
  consent: boolean;
  train: boolean;
  evaluate: boolean;
  export: boolean;
  status: string;
  rows: number;
  splits?: Record<"train" | "validation" | "test", number>;
  format: string;
  method: LabMethod | "lora" | "dpo" | "distillation";
  reason: string;
};

export type LabModel = {
  diagnostic?: string;
  evaluation?: { comparison?: string; report_digest?: string };
  environment?: string;
  eligibility: "BLOCKED" | "CHECK_ON_USE";
  block_reason?:
    | "offline_extract"
    | "offline_adapter"
    | "active_changed"
    | "reassessment_required";
  id: string;
  version: number;
  format: string;
  architecture: string;
  digest: string;
  license: string;
  status: string;
  dataset: string | null;
  metrics: Record<string, number>;
};

export type Epoch = {
  epoch: number;
  loss: number;
  validation_loss: number;
  ram_mb: number;
};

export type LabJob = {
  adapter?: Adapter;
  id: string;
  dataset: string;
  version: number;
  method: string;
  status: string;
  epoch: number;
  epochs: number;
  seed: number;
  node: string;
  checkpoint: string | null;
  reason: string;
  created: number;
  metrics: Record<string, number>;
  history: Epoch[];
};

export type LabExperiment = {
  id: string;
  baseline: string;
  candidate: string;
  status: string;
  metrics: Record<string, number>;
};

export type LabComparisonStatus =
  "PASSED" | "NOT_IMPROVED" | "INCONCLUSIVE" | "BLOCKED";

export const requestStages = [
  "prepare",
  "verify",
  "score",
  "output",
  "recheck",
] as const;
export type InferenceMeasurement = (
  | { protocol: "cpu-batch-v1" }
  | {
      protocol: "cpu-request-v1";
      groups: number;
      mean_ms: number;
      stages_ms: Record<(typeof requestStages)[number], number>;
    }
) & {
  node: "local-cpu";
  arch: "x86_64" | "aarch64" | "other";
  available_cpus: number | null;
  model: string;
  model_version: number;
  digest: string;
  comparison: string;
  report_digest: string;
  environment: string;
  measurement_digest: string;
  target: string;
  version: number;
  measured_at: number;
  rows: number;
  evaluations: number;
  repetitions: 20;
  repeatable: true;
  batch_p50_ms: number;
  batch_p95_ms: number;
  batch_cpu_mean_ms: number;
  process_peak_rss_bytes: number | null;
};

export const comparisonMetricNames: Record<string, [string, string]> = {
  context_bytes: ["Объём фрагментов, байт", "Source bytes"],
  incomplete_groups: ["Группы с потерями", "Incomplete groups"],
  fact_recall: ["Сохранность фактов", "Fact recall"],
  identifier_recall: ["Сохранность идентификаторов", "Identifier recall"],
  reference_recall: ["Сохранность ссылок", "Reference recall"],
  constraint_recall: ["Сохранность ограничений", "Constraint recall"],
  ece: ["Ошибка калибровки (ECE)", "Calibration error (ECE)"],
  tp: ["Верные срабатывания (TP)", "True positives (TP)"],
  fp: ["Ложные срабатывания (FP)", "False positives (FP)"],
  tn: ["Верные отрицания (TN)", "True negatives (TN)"],
  fn: ["Пропуски (FN)", "False negatives (FN)"],
  f1: ["F1", "F1"],
  accuracy: ["Доля верных ответов", "Accuracy"],
  precision: ["Точность", "Precision"],
  recall: ["Полнота", "Recall"],
  brier: ["Оценка Брайера", "Brier score"],
  loss: ["Функция потерь", "Loss"],
  ndcg_at_5: ["nDCG@5", "nDCG@5"],
  precision_at_5: ["Точность@5", "Precision@5"],
  recall_at_5: ["Полнота@5", "Recall@5"],
  mrr: ["MRR@5", "MRR@5"],
};

type Arm = {
  weights: string;
  training: string;
  score: number;
  p50_ms: number;
  p95_ms: number;
  cpu_mean_ms: number;
};

export type PairedBenchmark = Pick<
  InferenceMeasurement,
  | "node"
  | "arch"
  | "available_cpus"
  | "environment"
  | "measured_at"
  | "rows"
  | "process_peak_rss_bytes"
> & {
  id: string;
  digest: string;
  protocol: "paired-cpu-v1";
  secondary_scores?: Record<string, { a: number; b: number }>;
  decision?: {
    plan: string;
    digest: string;
    declared_at: number;
    criteria: {
      hypothesis: "quality" | "latency";
      min_gain: number;
      min_saved_ms: number;
      max_p95_ms: number;
    };
    verdict: "MET" | "NOT_MET";
    primary_pass: boolean;
    rule_pass: boolean;
    preserved: boolean;
    latency_pass: boolean;
    regressions: string[];
  };
  request: {
    baseline: string;
    candidate: string;
    dataset: string;
    version: number;
  };
  benchmark: { target: string; revision: string };
  test_digest: string;
  algorithm: string;
  pairs: 20;
  groups: number;
  metric: "f1" | "ndcg_at_5";
  rule: number;
  a: Arm;
  b: Arm;
  median_delta_ms: number;
  ab_delta_ms: number;
  ba_delta_ms: number;
};

export type LabComparison = {
  inference?: InferenceMeasurement;
  inference_state?: "NOT_RECORDED" | "UNAVAILABLE";
  id: string;
  model: string;
  method: LabMethod;
  target: string;
  dataset: string;
  version: number;
  status: LabComparisonStatus;
  samples: number;
  groups: number;
  metric: "f1" | "ndcg_at_5" | "context_bytes";
  baseline_name:
    "diagnostic_signal" | "category_by_kind" | "search_fusion" | "all_units";
  baseline: Record<string, number>;
  candidate: Record<string, number>;
  incumbent: Record<string, number> | null;
  active_id: string | null;
  elapsed_ms: number;
  created: number;
  digest: string;
  reason: string;
};

// Keep legacy snapshots usable. Never attach a timing to a different
// deployment, even when two releases have identical weights.
export function inferenceFor(card: LabComparison, models: LabModel[]) {
  const s = card.inference;
  if (
    !s ||
    card.status !== "PASSED" ||
    card.inference_state ||
    (s.protocol !== "cpu-batch-v1" && s.protocol !== "cpu-request-v1") ||
    s.node !== "local-cpu"
  )
    return;
  const model = models.find((m) => m.id === card.model);
  const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
  const finite = (v: number) => Number.isFinite(v) && v >= 0;
  const digest = (v: string) =>
    typeof v === "string" && /^[0-9a-f]{64}$/.test(v);
  if (
    !model ||
    model.status !== "ACTIVE" ||
    model.eligibility !== "CHECK_ON_USE" ||
    s.model !== model.id ||
    s.model_version !== model.version ||
    model.evaluation?.comparison !== card.id ||
    model.evaluation.report_digest !== card.digest ||
    s.comparison !== card.id ||
    s.report_digest !== card.digest ||
    s.target !== (model.diagnostic ?? model.architecture) ||
    s.digest !== model.digest ||
    model.environment !== s.environment ||
    ![
      s.digest,
      s.comparison,
      s.report_digest,
      s.measurement_digest,
      s.environment,
    ].every(digest) ||
    !["x86_64", "aarch64", "other"].includes(s.arch) ||
    !(s.available_cpus === null || positive(s.available_cpus)) ||
    !positive(s.version) ||
    !positive(s.model_version) ||
    !Number.isFinite(s.measured_at) ||
    s.measured_at <= 0 ||
    !Number.isFinite(new Date(s.measured_at * 1000).getTime()) ||
    !positive(s.rows) ||
    s.rows > 32 ||
    !positive(s.evaluations) ||
    s.evaluations > 128 ||
    (s.target === "diag_known_issue"
      ? s.evaluations < s.rows || s.evaluations > 64 * s.rows
      : s.rows !== s.evaluations) ||
    s.repetitions !== 20 ||
    s.repeatable !== true ||
    ![s.batch_p50_ms, s.batch_p95_ms, s.batch_cpu_mean_ms].every(finite) ||
    s.batch_p50_ms > s.batch_p95_ms ||
    s.batch_p95_ms > 5000 ||
    !(s.process_peak_rss_bytes === null || positive(s.process_peak_rss_bytes))
  )
    return;
  if (s.protocol === "cpu-request-v1") {
    if (
      !finite(s.mean_ms) ||
      s.mean_ms > 5000 ||
      !s.stages_ms ||
      !positive(s.groups) ||
      s.groups > s.rows ||
      (s.target === "linear" && s.rows !== s.groups) ||
      (s.target.startsWith("diag_") && s.groups !== 1) ||
      Object.keys(s.stages_ms).length !== requestStages.length ||
      !requestStages.every((key) => finite(s.stages_ms[key])) ||
      Math.abs(
        requestStages.reduce((sum, key) => sum + s.stages_ms[key], 0) -
          s.mean_ms,
      ) > 1e-9
    )
      return;
  }
  return s;
}

const comparisonMetrics = {
  linear: ["f1", "accuracy", "precision", "recall", "brier", "loss"],
  rerank: ["ndcg_at_5", "recall_at_5", "mrr"],
} as const;

export function comparisonMetricRows(comparison: LabComparison) {
  function measured(metrics: Record<string, number> | null, metric: string) {
    const value = metrics?.[metric];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
  }

  const keys =
    comparison.baseline_name === "diagnostic_signal"
      ? [...comparisonMetrics.linear, "ece", "tp", "fp", "tn", "fn"]
      : comparison.target === "context_extract"
        ? [
            "context_bytes",
            "incomplete_groups",
            "fact_recall",
            "reference_recall",
            "identifier_recall",
            "constraint_recall",
          ]
        : (comparisonMetrics[comparison.method] ?? []);
  return keys.flatMap((metric) => {
    const baseline = measured(comparison.baseline, metric);
    const candidate = measured(comparison.candidate, metric);
    const incumbent = measured(comparison.incumbent, metric);
    if (baseline == null && candidate == null && incumbent == null) return [];
    return [
      {
        metric,
        baseline,
        candidate,
        incumbent,
        deltaBaseline:
          baseline != null && candidate != null ? candidate - baseline : null,
        deltaIncumbent:
          incumbent != null && candidate != null ? candidate - incumbent : null,
      },
    ];
  });
}

export type WorkflowComponent = {
  runtime_reports?: number;
  provider: string;
  model: string;
  attempts: number;
  complete: number;
  reported: number;
  tokens: number;
  failed: number;
  failed_reported: number;
  failed_tokens: number;
  reviews: number;
  review_reported: number;
  review_tokens: number;
};

type RagArm = { closed: number; accepted: number; with_hints: number };
export type ExecutionEnvironment = {
  group: number;
  access: "NONE" | "STATIC" | "FILES" | "SNAPSHOT" | "PROPOSAL" | "WORKSPACE";
  commands: number;
  pinned: boolean;
  timeout_seconds: number;
  memory_mb: number;
  cpu_percent: number;
};
export type RagCostPair = {
  environment?: ExecutionEnvironment | null;
  category: string;
  kind: string;
  complexity: string;
  disabled: RagArm;
  enabled: RagArm;
  components: {
    provider: string;
    model: string;
    disabled: number;
    enabled: number;
  }[];
};
export type RagCosts = {
  retries?: number;
  pending_retries?: number;
  retry_history_incomplete?: boolean;
  retry_limit_exceeded?: boolean;
  minimum: number;
  eligible: number;
  unassigned: number;
  incomplete: number;
  insufficient: number;
  omitted: number;
  gaps?: {
    unknown_model: number;
    environment?: number;
    missing_usage: number;
    unjudged: number;
    invalid: number;
  };
  pairs: RagCostPair[];
};
export function ragPerDelivery(
  pair: RagCostPair,
  part: RagCostPair["components"][number],
  minimum: number,
) {
  if (
    !Number.isSafeInteger(minimum) ||
    minimum < 3 ||
    !pair.components.includes(part)
  )
    return null;
  for (const key of ["enabled", "disabled"] as const) {
    const { accepted, closed } = pair[key];
    if (
      !Number.isSafeInteger(accepted) ||
      !Number.isSafeInteger(closed) ||
      accepted < minimum ||
      accepted > closed ||
      !Number.isSafeInteger(part[key]) ||
      part[key] < 0
    )
      return null;
  }
  const enabled = part.enabled / pair.enabled.accepted,
    disabled = part.disabled / pair.disabled.accepted;
  return { enabled, disabled, change: enabled - disabled };
}

export type Workflow = {
  retries?: number;
  unsettled?: boolean;
  category: string;
  complexity: string;
  kind: string;
  accepted: number;
  closed: number;
  covered: number;
  switched: number;
  components: WorkflowComponent[];
};

export function perDelivery(group: Workflow, part: WorkflowComponent) {
  if (
    group.unsettled ||
    group.closed <= 0 ||
    group.covered !== group.closed ||
    group.accepted <= 0 ||
    group.accepted > group.closed ||
    !group.components.includes(part) ||
    !Number.isSafeInteger(part.tokens) ||
    part.tokens < 0 ||
    group.components.some(
      (c) =>
        c.complete !== c.attempts || c.reported !== c.attempts || !c.attempts,
    )
  )
    return null;
  return part.tokens / group.accepted;
}

export const workloadSources = [
  "PRIMARY",
  "ANALYSIS_REVIEW",
  "CHANGE_REVIEW",
  "REVIEW",
  "SKILL_DUPLICATE_REVIEW",
  "RAG_ADVISOR",
  "ORDER_FALLBACK",
  "TRIAGE",
  "UNKNOWN",
] as const;
export type WorkloadSource = (typeof workloadSources)[number];
export type WorkloadCost = {
  attempts: number;
  complete: number;
  reported: number;
  tokens: number | null;
  failed: number;
  failed_reported: number;
  failed_tokens: number | null;
  timed: number;
  seconds: number | null;
};

export function workloadBreakdown(
  rows: LabCohort[],
  include: (row: LabCohort, source: WorkloadSource) => boolean,
) {
  type Part = {
    source: WorkloadSource;
    provider: string;
    model: string;
    total: WorkloadCost;
    entries: { row: LabCohort; cost: WorkloadCost }[];
  };
  const parts: Part[] = [];
  for (const source of workloadSources) {
    const groups = new Map<string, Part>();
    for (const row of rows) {
      const cost = row.cost_by_source?.[source];
      if (!cost || !include(row, source)) continue;
      const key = JSON.stringify([row.provider, row.model]);
      const current = groups.get(key);
      if (!current) {
        const part = {
          source,
          provider: row.provider,
          model: row.model,
          total: { ...cost },
          entries: [{ row, cost }],
        };
        groups.set(key, part);
        parts.push(part);
        continue;
      }
      current.entries.push({ row, cost });
      for (const field of [
        "attempts",
        "complete",
        "reported",
        "failed",
        "failed_reported",
        "timed",
      ] as const)
        current.total[field] += cost[field];
      for (const field of ["tokens", "failed_tokens", "seconds"] as const)
        if (cost[field] != null)
          current.total[field] = (current.total[field] ?? 0) + cost[field];
    }
  }
  return parts;
}

export type LabCohort = {
  cost_by_source?: Partial<Record<WorkloadSource, WorkloadCost>>;
  environment?: ExecutionEnvironment | null;
  provider: string;
  model: string;
  category: string;
  complexity: string;
  tasks: number;
  accepted: number;
  first_pass: number;
  reworked: number;
  failed: number;
  failovers: number;
  known_tokens: number;
  measured_attempts: number;
  fully_measured_attempts: number;
  outcome_samples: number;
  sufficient_evidence: boolean;
  first_pass_samples: number;
  accepted_measured: number;
  accepted_measured_tokens: number;
  acceptance_timed: number;
  acceptance_seconds: number;
  timed_attempts: number;
  review_attempts: number;
  review_known_tokens: number;
  model_pairs?: (import("./delivery").Attribution & { attempts: number })[];
  delivery_counts?: import("./delivery").DeliveryCounts;
  timeout_attempts: number;
  attempts: number;
  lower: number | null;
  upper: number | null;
  seconds: number;
  background: boolean;
};

export type Observation = {
  code: string;
  count: number;
  stage: string;
  risk: string;
  verification: string;
  rollback: string;
  unit: string;
};
export type NodeInventory = {
  id: string;
  mode: "LOCAL" | "SSH" | "UNKNOWN";
  observed_at: number | null;
  training: false;
  status: "CHECKING" | "OBSERVED" | "UNAVAILABLE" | "INVALID" | "STALE";
  fingerprint?: string;
  probe?: string;
  blockers: string[];
  inventory?: {
    os: string;
    release: string | null;
    kernel: string | null;
    python: string;
    cpu: number | null;
    ram_mib: number;
    free_mib: number;
    disk_mib: number;
    kfd_access: boolean;
    rocm: string | null;
    hip: string | null;
    backend: "HIP" | "CPU" | "CUDA" | "UNKNOWN";
    packages: Record<string, string | null>;
    gpus: {
      pci: string | null;
      gfx: string | null;
      driver: string;
      vram_mib: number | null;
      used_mib: number | null;
      render_access: boolean;
      busy_pct: number | null;
    }[];
  };
};

export type ClassifierTrial =
  | { id: string; status: "BLOCKED" }
  | {
      id: string;
      status: "READY" | "STARTED" | "INTERRUPTED" | "RECORDED" | "HISTORICAL";
      target: string;
      model: string;
      active_id: string | null;
      dataset: string;
      version: number;
      registered_at: number;
      digest: string;
      groups: number;
      samples: number;
      criteria: {
        minimum_groups: number;
        decision_threshold: number;
        rule: Record<string, string>;
      };
      verdict?: string;
      comparison?: string;
      cpu_ms?: number;
      process_peak_rss_bytes?: number | null;
    };
type AdapterArm = {
  nll: number;
  correct: number;
  greedy_correct: number;
  exact: number;
  greedy_ns: number;
};
export type AdapterTrial =
  | { id: string; status: "BLOCKED" }
  | {
      id: string;
      digest: string;
      status: "READY" | "STARTED" | "INTERRUPTED" | "RECORDED" | "HISTORICAL";
      samples: number;
      tokens: number;
      groups: number;
      criteria: { min_groups: number };
      registered_at: number;
      base: BaseRef;
      weights: string;
      model: string;
      dataset: string;
      version: number;
      test_digest: string;
      task_spec: string;
      algorithm: string;
      result?: {
        outcome: "MET" | "NOT_MET" | "INCONCLUSIVE";
        digest: string;
        created: number;
        sandbox_ns: number;
        measurements: {
          baseline: AdapterArm;
          candidate: AdapterArm;
          wins: number;
          regressions: number;
          repeat_exact: number;
          peak_bytes: number | null;
          elapsed_ns: number;
          cpu_ns: number;
        };
      };
    };
export type TrainingCost = {
  epochs: number;
  host_epochs: number;
  driver_epochs: number;
  peak_epochs: number;
  import_ms: number | null;
  prep_ms: number | null;
  call_ms: number | null;
  driver_ms: number | null;
  peak_mib: number | null;
  unresolved: number;
  reports: {
    id: string;
    status: string;
    metric: "exact" | "ndcg_at_5" | "context_bytes" | "f1";
    baseline: number | null;
    candidate: number | null;
    groups: number;
    samples?: number;
    elapsed_ms: number | null;
    cpu_ms: number | null;
    peak_bytes: number | null;
    sandbox_ms: number | null;
  }[];
};

export type SkillCounts = {
  assigned: number;
  prepared: number;
  read: number;
  integrated: number;
  positive: number;
  issues: number;
};
export type SkillReport = SkillCounts & {
  attempts: number;
  unknown: number;
  shadow: number;
  suggestions: number;
  multiple: number;
  review_checks?: number;
  limited: number;
  omitted: number;
  rows: (SkillCounts & {
    provider: "codex" | "kimi";
    name: string;
    version: string | null;
  })[];
};

type TokenObservation = { observed: number | null; reports: number };
type StrataModeCost = {
  attempts: number;
  corrections: number;
  pending: number;
  ms: number | null;
  posts: number;
  unknown_posts: number;
  replies: number;
  complete: number;
  input_tokens: TokenObservation;
  output_tokens: TokenObservation;
  cached_input_tokens: TokenObservation;
  reasoning_tokens: TokenObservation;
};
export type StrataPairCosts = {
  version: 1;
  limit: number;
  truncated: boolean;
  recorded: number;
  interrupted: number;
  started: number;
  historical: number;
  legacy: number;
  invalid: number;
  modes: Record<"none" | "high", StrataModeCost>;
};

export type RunReceipt = { id: string; created: number; status: string };
export function isRunReceipt(value: unknown): value is RunReceipt {
  if (!value || typeof value !== "object") return false;
  const row = value as RunReceipt;
  return (
    typeof row.id === "string" &&
    /^[0-9a-f]{32}$/.test(row.id) &&
    Number.isFinite(row.created) &&
    typeof row.status === "string" &&
    /^[A-Z_]{1,40}$/.test(row.status)
  );
}

const pilotCounts = [
  "development",
  "control",
  "candidates",
  "pairs",
  "too_small",
  "overlap",
  "contracts",
  "runtime_missing",
  "excluded",
  "minimum",
  "active_mismatch",
  "registered",
  "recorded",
  "other_plans",
] as const;
type PilotTrack = Record<(typeof pilotCounts)[number], number> & {
  confirmation?: {
    history: "BLOCKED" | "CURRENT" | "PENDING" | "ON_REGISTRATION";
    reserved: number;
    exposed: number;
    unchecked: number;
    clear: number;
    exploratory_only: number;
  };
};

function validConfirmation(row: PilotTrack, k: "A" | "B" | "C") {
  const c = row.confirmation;
  if (c === undefined) return true;
  if (
    !c ||
    ![c.reserved, c.exposed, c.unchecked, c.clear, c.exploratory_only].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return false;
  if (
    c.exploratory_only > (k === "B" ? row.pairs : 0) ||
    c.reserved + c.exposed + c.unchecked + c.clear !== row.pairs
  )
    return false;
  if (k === "C")
    return (
      row.pairs === 0 &&
      (c.history === "ON_REGISTRATION" || c.history === "BLOCKED")
    );
  return c.history === "CURRENT"
    ? c.unchecked === 0
    : (c.history === "PENDING" || c.history === "BLOCKED") && c.clear === 0;
}

export function validPilotInputs(
  value: unknown,
): value is NonNullable<LabSnapshot["pilot_inputs"]> {
  const report = value as LabSnapshot["pilot_inputs"];
  return (
    report?.version === 1 &&
    typeof report.partial === "boolean" &&
    Number.isFinite(report.observed_at) &&
    report.observed_at > 0 &&
    (["A", "B", "C"] as const).every((k) => {
      const row = report.tracks?.[k];
      return (
        !!row &&
        row.minimum > 0 &&
        validConfirmation(row, k) &&
        pilotCounts.every(
          (field) => Number.isSafeInteger(row[field]) && row[field] >= 0,
        )
      );
    })
  );
}

export type LabSnapshot = {
  pilot_inputs?: {
    version: 1;
    partial: boolean;
    observed_at: number;
    tracks: Record<"A" | "B" | "C", PilotTrack>;
  };
  start_receipts?: { version: 1; pending: RunReceipt[]; more: boolean };
  strata_costs?: StrataPairCosts;
  training_costs?: Record<string, TrainingCost>;
  adapter_trials?: AdapterTrial[];
  classifier_trials?: ClassifierTrial[];
  reservation_feed?: number;
  strata_pair?: number;
  strata_series?: { key: string; at: number }[];
  plugins?: {
    api_version: number;
    cards: {
      id: string;
      version: number;
      task: string;
      agent: string;
      category: string;
      permissions: string[];
      metrics: { key: string; source: string; value: number | null }[];
    }[];
    blocked: number;
    truncated: boolean;
    ports: { kind: string; permission: string; capabilities: string[] }[];
  };
  inventory?: NodeInventory[];
  risks?: {
    task_id: string;
    result_digest: string | null;
    signals: string[];
    checks: Record<string, string>;
    calls?: {
      files: number;
      callers: number;
      checked: number;
      conflicts: number;
      uncertain: number;
      partial: boolean;
    };
    python?: {
      files: number;
      visible: number;
      partial: boolean;
      added: number;
      modified: number;
      removed: number;
      public_changed: number;
      public_removed: number;
      imports_added: number;
      imports_removed: number;
    };
  }[];
  extension_generation?: string | null;
  extensions?: {
    digest?: string;
    kind: string;
    id: string;
    version: number;
    status: string;
    category: string;
    agent: string;
    task: string;
    calls: number;
    elapsed_ns: number;
    shadow_calls?: number;
    cases_scored?: number;
  }[];
  route_shadow?: {
    version: string;
    floor: number;
    window: number;
    days: number;
    tail: number;
    limit: number;
    assignments: number;
    overrides: number;
    differences: number;
    groups: {
      category: string;
      role: string;
      kind: string;
      baseline: string;
      actual: string;
      alternative: string;
      reason: "UNCHANGED" | "AVOID_FAILURE" | "SUPPORTED" | "LOW_EVIDENCE";
      good: number;
      total: number;
      lower: number | null;
      assignments: number;
      judged: number;
      accepted: number;
    }[];
  } | null;
  shadow?: {
    mode: string;
    findings: Observation[];
    optimization?: import("./IndexProposals").IndexOptimization | null;
  };

  version: 1;
  project: string;
  nodes: LabNode[];
  teachers?: (BaseRef & {
    status: string;
    expires: number;
    license: string;
    vocab: number;
    permitted_targets: Targets[];
  })[];
  datasets: LabDataset[];
  models: LabModel[];
  jobs: LabJob[];
  efficiency: LabCohort[];
  workflows?: Workflow[];
  skill_evidence?: SkillReport | null;
  rag_costs?: RagCosts;
  experiments: LabExperiment[];
  comparisons?: LabComparison[];
  paired?: PairedBenchmark[];
};

export type JobAction = "pause" | "resume" | "cancel";
export type LabMethod = "linear" | "rerank";
export type LabAction =
  | { action: JobAction; id: string }
  | {
      action: "activate" | "rollback" | "disable";
      id: string;
      digest: string;
      confirmed: true;
    }
  | ({ action: "revoke" } & DatasetRef)
  | ({
      action: "start";
      method: LabMethod | "lora" | "dpo" | "distillation";
      adapter?: Adapter;
      epochs: number;
      seed: number;
      confirmed: true;
      request_id: string;
    } & DatasetRef);

type DatasetRef = { dataset: string; version: number; digest: string };

export const datasetRef = (dataset: LabDataset): DatasetRef => ({
  dataset: dataset.id,
  version: dataset.version,
  digest: dataset.digest,
});

export const datasetKey = (dataset: LabDataset) =>
  [dataset.id, dataset.version, dataset.digest].join(":");

export const canTrain = (dataset: LabDataset) =>
  dataset.status === "READY" &&
  dataset.train &&
  dataset.evaluate &&
  dataset.consent &&
  (dataset.method === "linear" ||
    dataset.method === "rerank" ||
    ((dataset.method === "lora" ||
      (dataset.method === "distillation" &&
        dataset.format === "token-distillation-jsonl-v1" &&
        dataset.training_source === "local_teacher" &&
        dataset.permits_distillation === true &&
        !!dataset.teacher &&
        !!dataset.holdout &&
        (dataset.targets === "offline_logits" ||
          dataset.targets === "offline_response")) ||
      (dataset.method === "dpo" &&
        dataset.format === "token-preferences-jsonl-v1" &&
        dataset.preference_source === "independent_human" &&
        dataset.permits_preference_training === true)) &&
      dataset.lora_ready === true &&
      !!dataset.base)) &&
  (!dataset.splits || Object.values(dataset.splits).every((n) => n > 0));

export function eligibleActions(job: LabJob): JobAction[] {
  switch (job.status) {
    case "RUNNING":
    case "WAITING_FOR_RESOURCES":
    case "QUEUED":
      return ["pause", "cancel"];
    case "PAUSED":
      return ["resume", "cancel"];
    default:
      return [];
  }
}

export function asSnapshot(data: LabSnapshot | undefined, project: string) {
  return data?.version === 1 &&
    data.project === project &&
    (data.start_receipts === undefined ||
      (data.start_receipts?.version === 1 &&
        Array.isArray(data.start_receipts.pending) &&
        data.start_receipts.pending.length <= 10 &&
        data.start_receipts.pending.every(isRunReceipt) &&
        typeof data.start_receipts.more === "boolean")) &&
    [
      data.nodes,
      data.datasets,
      data.models,
      data.jobs,
      data.efficiency,
      data.experiments,
    ].every(Array.isArray) &&
    (data.rag_costs === undefined || Array.isArray(data.rag_costs?.pairs)) &&
    (data.skill_evidence == null || Array.isArray(data.skill_evidence.rows)) &&
    (data.workflows === undefined || Array.isArray(data.workflows)) &&
    (data.adapter_trials === undefined || Array.isArray(data.adapter_trials)) &&
    (data.classifier_trials === undefined ||
      Array.isArray(data.classifier_trials)) &&
    (data.paired === undefined || Array.isArray(data.paired)) &&
    (data.comparisons === undefined || Array.isArray(data.comparisons))
    ? data
    : undefined;
}

export function boundedInt(text: string, min: number, max: number) {
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function cloudTokensPerAccepted(cohort: LabCohort) {
  if (
    !["codex", "kimi"].includes(cohort.provider) ||
    !cohort.accepted_measured ||
    !Number.isFinite(cohort.accepted_measured_tokens)
  )
    return null;
  return cohort.accepted_measured_tokens / cohort.accepted_measured;
}

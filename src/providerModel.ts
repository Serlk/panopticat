import type { ProviderAttempt, ProviderMetrics } from "./types";

export type Provider = {
  delivery_counts?: import("./delivery").DeliveryCounts;
  id: string;
  name: string;
  adapter: string;
  enabled: boolean;
  paused: boolean;
  draining: boolean;
  priority: number;
  limit: number;
  active: number;
  queued?: number;
  metrics?: ProviderMetrics;
  active_sessions?: number;
  windows?: {
    window?: string;
    period?: string;
    remaining?: number;
    usedPercent?: number;
    resetsAt?: number;
  }[];
  pool: string;
  breaker: string;
  reason: string;
  next_probe: number | null;
  auth: string;
  health: string;
  auto_diagnostics?: boolean;
  models: string[];
  capabilities: string[];
  roles: string[];
  billing: string;
  quota: string;
  last_success: number | null;
  last_failure: number | null;
  completed: number;
  failed: number;
};
export type ProviderJob = import("./delivery").DeliveryStatus & {
  task_id: string;
  project: string;
  owner: string | null;
  status: string;
  phase: string;
  updated: number;
  script_name?: string | null;
  strata_route?: string | null;
  operator_ack?: string | null;
  test_configured?: boolean;
  partial_snapshot?: boolean;
  folder_scope?: string[] | null;
  omitted_links?: number;
  omitted_sensitive?: number;
  advisory?: boolean;
  tested?: string | null;
  reviewed?: string | null;
  role: string;
  task: string;
  criteria: string[];
  summary: string | null;
  plan: string | null;
  reason: string | null;
  revision: string | null;
  base_revision: string;
  rollback?: string | null;
  pending_rollback?: string | null;
  changed: string[];
  attempts: ProviderAttempt[];
  reviewer: string | null;
  tests: { exit: number }[];
  approval: string | null;
  requires_confirmation: boolean;
};
export type ProvidersSnapshot = {
  lead: string | null;
  preferred_lead: string;
  providers: Provider[];
  roles: string[];
  chains: Record<string, string[]>;
  jobs: ProviderJob[];
};
export type ProviderResult = { ok: boolean; message: string; task_id?: string };

export const providerEvents = [
  "PROVIDER_CHANGED",
  "PROVIDER_UNAVAILABLE",
  "LEAD_CHANGED",
  "PROVIDER_ASSIGNED",
  "WAITING_FOR_PROVIDER",
];

export const gitEvents = [
  "ROLLBACK_STARTED",
  "INTEGRATION_ROLLED_BACK",
  "INTEGRATION_COMPLETED",
  "TASK_FAILED",
  "REPOSITORY_DISCOVERED",
  "REPOSITORY_REGISTERED",
  "REPOSITORY_STATUS_CHANGED",
  "HEAD_CHANGED",
  "BRANCH_CHANGED",
  "BRANCH_CREATED",
  "BRANCH_DELETED",
  "WORKTREE_CREATED",
  "WORKTREE_REMOVED",
  "FILE_STAGED",
  "COMMIT_CREATED",
  "FETCH_COMPLETED",
  "FETCH_FAILED",
  "REMOTE_DIVERGENCE_DETECTED",
  "MERGE_CONFLICT_DETECTED",
  "REVIEW_INVALIDATED",
  "SUBMODULE_CHANGED",
  "LFS_OBJECT_MISSING",
  "CI_STATUS_CHANGED",
  "RELEASE_CREATED",
];

export type StrataMode = "ai" | "gaming" | "standby" | "auto";
export type ModeOperation = {
  operation_id: string;
  mode: StrataMode;
  state: string;
  reason: string;
  updated: number;
};
export type StrataNode = {
  expected_model?: string;
  expected_profile?: string;
  host: string;
  last: number;
  reason: string;
  interlock: boolean;
  operation: ModeOperation | null;
  receipt_pending?: boolean;
  status: Partial<{
    mode: string;
    profile: string;
    service: string;
    context: number;
    model: string;
    auto: boolean;
    game: boolean;
    manual: boolean;
    loaded: boolean;
    vram_mib: number;
    ram_available_mib: number;
    watts: number;
    hotspot_c: number;
    busy_pct: number;
    active: number | null;
    queued: number | null;
  }>;
};

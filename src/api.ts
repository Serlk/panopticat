import type { ProviderMetrics, Task } from "./types";
export type EventRow = {
  event_id: number;
  timestamp: number;
  event_type: string;
  severity: string;
  agent_id: string;
  task_id: string;
  session_id: string;
  project_id: string;
  source: string;
  sanitized_payload: Record<string, string | number>;
};
export type Project = {
  test_configured?: boolean;
  cloud_default?: boolean;
  cloud_reason?: string;
  evidence?: import("./views").Evidence;
  vehicledemo?: boolean;
  map_status?: string;
  project_type?: string;
  profile_version?: number;
  group?: string | null;
  component?: string | null;
  technology_stack?: string[];
  priority?: number;
  last_activity?: number;
  kimi_enabled?: boolean;
  providers?: string[];
  strata_allowed?: boolean;
  strata_reason?: string;
  id: string;
  name: string;
  description: string;
  goals: string;
  stage: string;
  milestones: string[];
  root: string;
  branch: string;
  revision: string;
  archived: boolean;
  allowed: boolean;
  memory_allowed?: boolean;
  folder_index?: boolean;
  folder_candidate?: boolean;
  safe: boolean;
};
export type CodexUsage = {
  partial_attempts?: number;
  turns: number;
  completed: number;
  tools: number;
  measured: number;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  output_tokens: number | null;
};
export type Data = {
  draft_counts?: Record<string, number>;
  supervision?: import("./Supervisor").Supervision;
  worker_comparison?: import("./ModelUsage").Comparison[];
  model_usage?: import("./ModelUsage").ModelUsageRow[];
  rag_advisor?: import("./RagAdvisor").Advisor;
  rag_usage?: import("./RagUsage").RagRow[];
  mcp_repeats?: import("./RagUsage").RepeatWindow;
  codex_usage?: CodexUsage;
  strata?: {
    node?: import("./providerModel").StrataNode | null;
    health: string;
    active: number;
    queued: number;
    metrics: ProviderMetrics;
  };
  quota_refresh_seconds?: number;
  kimi_snapshot: {
    source?: string;
    failed?: boolean;
    attempt?: number;
    at: number;
    windows: {
      period: "five_hours" | "week" | "month";
      remaining: number;
      resetsAt?: number | null;
    }[];
  };
  worker_limits?: Data["codex_limits"] | null;
  codex_limits: {
    tokens?: { lifetimeTokens?: number; peakDailyTokens?: number };
    attempt?: number;
    allowed?: boolean;
    failed?: boolean;
    at: number;
    windows: {
      window: string;
      group?: string;
      usedPercent: number;
      resetsAt?: number;
      windowDurationMins?: number;
    }[];
  };
  projects: Project[];
  tasks: Task[];
  events: EventRow[];
  breaker: {
    state: string;
    reason: string;
    next: number;
    downtime: number;
    since: number;
  };
  controls: {
    paused: boolean;
    pause_kimi: boolean;
    force_codex: boolean;
    parallel: number;
    mode: string;
  };
  max: number;
  mode: string;
  heart: number;
  cpu: number;
  ram: number;
  mem_total: number;
  calls: number;
  units: { task: string; started: number; cpu?: number; ram?: number }[];
  request_events: Record<string, number>;
};
export type Session = { role: string; code: string; csrf: string };
export type Control = (
  action: string,
  value?: unknown,
  id?: string,
  extra?: object,
) => Promise<boolean>;
export type T = (ru: string, en: string) => string;
export class HttpError extends Error {
  readonly trainingRefused: boolean;
  readonly trainingStale: boolean;
  constructor(response: Response) {
    super(String(response.status));
    this.trainingStale =
      response.status === 409 &&
      response.headers.get("X-Training-Admission") === "stale";
    this.trainingRefused =
      [401, 403, 413].includes(response.status) ||
      ([409, 503].includes(response.status) &&
        response.headers.get("X-Training-Admission") === "refused");
  }
}

export async function api<T = any>(
  endpoint: string,
  body?: object,
  csrf = "",
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<T> {
  const r = await fetch(
    "/api/" + endpoint,
    body
      ? {
          method: "POST",
          signal,
          headers: {
            ...headers,
            "Content-Type": "application/json",
            "X-CSRF": csrf,
          },
          body: JSON.stringify(body),
        }
      : { signal, headers },
  );
  if (!r.ok) throw new HttpError(r);
  return r.json();
}
export const clock = (n: number) =>
  n ? new Date(n * 1000).toLocaleTimeString("en-GB") : "—";
export const duration = (n: number) =>
  n >= 3600
    ? (n / 3600).toFixed(1) + "h"
    : n >= 60
      ? Math.floor(n / 60) + "m " + Math.floor(n % 60) + "s"
      : Math.max(n, 0).toFixed(1) + "s";
export const color = (state: string) =>
  [
    "PROPOSAL_ACCEPTED",
    "APPROVED",
    "COMPLETED",
    "APPLIED",
    "CLOSED",
    "TOOL_COMPLETED",
    "TEST_COMPLETED",
  ].includes(state)
    ? "green"
    : [
          "REJECTED",
          "FAILED",
          "CANCELLED",
          "OPEN",
          "TASK_FAILED",
          "FALLBACK_ACTIVATED",
        ].includes(state)
      ? "red"
      : [
            "REVIEW_PENDING",
            "CHANGES_REQUESTED",
            "WAITING_FOR_PROVIDER",
            "HALF_OPEN",
            "REVIEW_REQUESTED",
          ].includes(state)
        ? "gold"
        : state === "RUNNING"
          ? "blue"
          : "dim";
export const finished = (x: Task) =>
  [
    "COMPLETED",
    "PROPOSAL_ACCEPTED",
    "APPLIED",
    "REJECTED",
    "FAILED",
    "CANCELLED",
  ].includes(x.status);

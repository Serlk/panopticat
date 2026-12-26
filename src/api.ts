import type { Task } from "./types";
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
  locomote?: boolean;
  map_status?: string;
  project_type?: string;
  profile_version?: number;
  group?: string | null;
  component?: string | null;
  technology_stack?: string[];
  priority?: number;
  last_activity?: number;
  kimi_enabled?: boolean;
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
  safe: boolean;
};
export type CodexUsage = {
  turns: number;
  completed: number;
  tools: number;
  measured: number;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  output_tokens: number | null;
};
export type Data = {
  codex_usage?: CodexUsage;
  kimi_snapshot: {
    at: number;
    windows: {
      period: "five_hours" | "week" | "month";
      remaining: number;
      resetsAt?: number | null;
    }[];
  };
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
export async function api(endpoint: string, body?: object, csrf = "") {
  const r = await fetch(
    "/api/" + endpoint,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CSRF": csrf },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (!r.ok) throw Error(String(r.status));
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
            "HALF_OPEN",
            "REVIEW_REQUESTED",
          ].includes(state)
        ? "gold"
        : state === "RUNNING"
          ? "blue"
          : "dim";
export const finished = (x: Task) =>
  ["COMPLETED", "APPLIED", "REJECTED", "FAILED", "CANCELLED"].includes(
    x.status,
  );

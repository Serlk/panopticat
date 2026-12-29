export type Metrics = {
  pss: number | null;
  anon: number | null;
  file: number | null;
  swap: number | null;
  dirty: number | null;
};

export type MemoryRow = {
  id: string;
  pid: number;
  process_id: string;
  tty: string | null;
  project: string | null;
  session: string | null;
  task: string | null;
  uptime: number | null;
  activity: "unknown" | "active" | "idle";
  client: Metrics;
  children: Metrics;
  tree: Metrics;
  top: { pid: number; name: string; pss: number | null }[];
  trend_ram: number | null;
  trend_total: number | null;
  alerts: string[];
  error: string | null;
  last_ok: number | null;
  ended: number | null;
};

export type Settings = {
  enabled: boolean;
  notify: boolean;
  guard: boolean;
  warn_mib: number;
  critical_mib: number;
  growth_mib_h: number;
  low_mib: number;
  severe_mib: number;
  release_mib: number;
  recover_mib: number;
  enter_s: number;
  exit_s: number;
};

export type MemorySnapshot = {
  version: 1;
  at: number | null;
  stale: boolean;
  error: string | null;
  system: {
    available: number | null;
    swap_total: number | null;
    swap_free: number | null;
    zram_capacity: number | null;
    zram_used: number | null;
    psi_some: number | null;
    psi_full: number | null;
    oom_delta: number | null;
    oom_scope: string | null;
  };
  total_pss: number | null;
  partial: boolean;
  rows: MemoryRow[];
  settings: Settings;
  policy: {
    level: 0 | 1 | 2;
    applied: boolean;
    waiting: number;
    paused: boolean;
    blocked: {
      project: string;
      task: string;
      reason: "heavy" | "one_at_a_time";
    }[];
    recover_since: number | null;
  };
};

export type Range = "hour" | "day" | "week";
export type HistoryPoint = {
  at: number;
  pss: number | null;
  swap: number | null;
  total: number | null;
  gap: boolean;
  alerts: string[];
  ended: boolean;
};

export const series = ["pss", "swap", "total"] as const;

export function visibleMemoryRows(rows: MemoryRow[], project?: string) {
  return rows
    .filter((row) => project === undefined || row.project === project)
    .sort(
      (a, b) =>
        Number(a.ended !== null) - Number(b.ended !== null) ||
        (b.tree.pss ?? -1) - (a.tree.pss ?? -1),
    );
}

export function historySegments(
  points: HistoryPoint[],
  metric: (typeof series)[number],
) {
  const segments: { at: number; value: number }[][] = [];
  let segment: (typeof segments)[number] = [];
  for (const point of points) {
    const value = point[metric];
    if (point.gap) segment = [];
    if (value === null) {
      segment = [];
      continue;
    }
    if (!segment.length) segments.push(segment);
    segment.push({ at: point.at, value });
    if (point.ended) segment = [];
  }
  return segments;
}

export function settingsIssue(settings: Settings) {
  const values = Object.values(settings).filter(
    (value): value is number => typeof value === "number",
  );
  if (values.some((value) => !Number.isSafeInteger(value) || value <= 0))
    return "positive";
  if (settings.warn_mib >= settings.critical_mib) return "alerts";
  const { severe_mib, release_mib, low_mib, recover_mib } = settings;
  if (!(
    severe_mib < release_mib &&
    release_mib < low_mib &&
    low_mib < recover_mib
  ))
    return "guard";
  return null;
}

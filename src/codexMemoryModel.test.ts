import { strict as assert } from "node:assert";
import test from "node:test";
import {
  historySegments,
  settingsIssue,
  visibleMemoryRows,
  type HistoryPoint,
  type MemoryRow,
  type Metrics,
  type Settings,
} from "./codexMemoryModel.ts";

const metrics = (pss: number | null): Metrics => ({
  pss,
  anon: null,
  file: null,
  swap: null,
  dirty: null,
});
const row = (
  id: string,
  project: string | null,
  pss: number | null,
): MemoryRow => ({
  id,
  pid: 42,
  process_id: id,
  tty: null,
  project,
  session: null,
  task: null,
  uptime: 0,
  activity: "unknown",
  client: metrics(null),
  children: metrics(null),
  tree: metrics(pss),
  top: [],
  trend_ram: null,
  trend_total: null,
  alerts: [],
  error: null,
  last_ok: null,
  ended: null,
});
const point = (
  at: number,
  pss: number | null,
  extra: Partial<HistoryPoint> = {},
): HistoryPoint => ({
  at,
  pss,
  swap: 0,
  total: pss,
  gap: false,
  alerts: [],
  ended: false,
  ...extra,
});
const settings: Settings = {
  enabled: true,
  notify: true,
  guard: false,
  warn_mib: 2048,
  critical_mib: 4096,
  growth_mib_h: 256,
  low_mib: 5120,
  severe_mib: 3072,
  release_mib: 4096,
  recover_mib: 6144,
  enter_s: 60,
  exit_s: 120,
};

test("tree PSS orders rows, keeps measured zero and filters on exact project", () => {
  const unknown = row("unknown", "alpha", null);
  const local = row("local", null, 0);
  const old = row("old", "alpha", 1_048_576);
  const current = row("new", "alpha", 6_291_456);
  const rows = [unknown, local, old, current, row("other", "beta", 7_000_000)];

  assert.deepEqual(
    visibleMemoryRows(rows).map(({ id }) => id),
    ["other", "new", "old", "local", "unknown"],
  );
  assert.deepEqual(visibleMemoryRows(rows, "alpha"), [current, old, unknown]);
  assert.equal(rows[0], unknown);
  assert.equal(old.pid, current.pid);
});

test("series retain zero and split at explicit gaps, missing values and end markers", () => {
  const points = [
    point(0, 0),
    point(30, 2048),
    point(60, 3000, { gap: true }),
    point(90, 1024),
    point(120, null),
    point(150, 1024, { ended: true }),
    point(180, 3072),
  ];
  assert.deepEqual(historySegments(points, "pss"), [
    [
      { at: 0, value: 0 },
      { at: 30, value: 2048 },
    ],
    [
      { at: 60, value: 3000 },
      { at: 90, value: 1024 },
    ],
    [{ at: 150, value: 1024 }],
    [{ at: 180, value: 3072 }],
  ]);
  assert.deepEqual(
    historySegments(points, "swap").map((segment) => segment.length),
    [2, 4, 1],
  );
});

test("swap movement leaves the combined series unchanged using backend totals", () => {
  const points = [
    point(0, 1024, { total: 1024 }),
    point(30, 512, { swap: 512, total: 1024 }),
  ];
  assert.deepEqual(historySegments(points, "total"), [
    [
      { at: 0, value: 1024 },
      { at: 30, value: 1024 },
    ],
  ]);
  assert.deepEqual(historySegments(points, "swap"), [
    [
      { at: 0, value: 0 },
      { at: 30, value: 512 },
    ],
  ]);
});

test("settings require whole, positive values and strict warning and queue order", () => {
  assert.equal(settingsIssue(settings), null);
  assert.equal(settingsIssue({ ...settings, enter_s: 0 }), "positive");
  assert.equal(settingsIssue({ ...settings, exit_s: 30.5 }), "positive");
  assert.equal(settingsIssue({ ...settings, exit_s: NaN }), "positive");
  assert.equal(
    settingsIssue({ ...settings, warn_mib: settings.critical_mib }),
    "alerts",
  );
  assert.equal(
    settingsIssue({ ...settings, severe_mib: settings.release_mib }),
    "guard",
  );
  assert.equal(
    settingsIssue({ ...settings, low_mib: settings.recover_mib }),
    "guard",
  );
});

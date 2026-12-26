import { test } from "node:test";
import assert from "node:assert/strict";
import type { Task } from "./types.ts";
import { criticalPath } from "./path.ts";

const make = (
  task_id: string,
  depends_on: string[] = [],
  execution_time = 0,
): Task => ({ task_id, depends_on, execution_time }) as unknown as Task;

test("empty input", () => assert.deepEqual(criticalPath([]), []));

test("sample chain beats isolated node", () =>
  assert.deepEqual(
    criticalPath([make("B", ["A"], 4), make("C", [], 6), make("A", [], 3)]),
    ["A", "B"],
  ));

test("ignores missing dependency ids", () =>
  assert.deepEqual(
    criticalPath([make("A", ["ghost"], 5), make("B", ["A"], 1)]),
    ["A", "B"],
  ));

test("dependency chain remains visible alongside a longer standalone task", () =>
  assert.deepEqual(
    criticalPath([make("X", [], 90), make("B", ["A"], 4), make("A", [], 3)], {
      requireDependency: true,
    }),
    ["A", "B"],
  ));

test("zero-duration chains prefer more dependencies", () =>
  assert.deepEqual(
    criticalPath([
      make("D", ["A", "C"]),
      make("B", ["A"]),
      make("A"),
      make("C", ["B"]),
    ]),
    ["A", "B", "C", "D"],
  ));

test("path stays on visible dependencies after nodes are hidden", () => {
  const options = { requireDependency: true };
  assert.deepEqual(
    criticalPath([make("A", ["hidden"]), make("B", ["A"])], options),
    ["A", "B"],
  );
  assert.deepEqual(
    criticalPath([make("A", ["hidden"]), make("C")], options),
    [],
  );
});

test("returns [] on cycle", () =>
  assert.deepEqual(
    criticalPath([make("A", ["B"], 1), make("B", ["A"], 1)]),
    [],
  ));

test("diamond returns dependency order", () =>
  assert.deepEqual(
    criticalPath([
      make("D", ["B", "C"], 1),
      make("B", ["A"], 2),
      make("C", ["A"], 5),
      make("A", [], 1),
    ]),
    ["A", "C", "D"],
  ));

test("tie break is deterministic (input order wins)", () =>
  assert.deepEqual(criticalPath([make("X", [], 5), make("Y", [], 5)]), ["X"]));

test("does not mutate input", () => {
  const tasks = [make("A", [], 1), make("B", ["A"], 2)];
  const snapshot = JSON.parse(JSON.stringify(tasks));
  criticalPath(tasks);
  assert.deepEqual(tasks, snapshot);
});

test("long chain stays linear", () => {
  const n = 20000;
  const tasks = Array.from({ length: n }, (_, i) =>
    make(`t${i}`, i ? [`t${i - 1}`] : [], 1),
  );
  const path = criticalPath(tasks);
  assert.equal(path.length, n);
  assert.deepEqual([path[0], path[n - 1]], ["t0", `t${n - 1}`]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { filterData } from "./filter.ts";
const input = {
  projects: [
    {
      id: "a",
      name: "Репозиторий",
      project_type: "custom_game_engine",
      group: "simulation",
      technology_stack: ["C++"],
      root: "~/dev/Sample",
      milestones: ["Проверка"],
    },
    { id: "b", name: "Другой", root: "~/Documents/Empty", milestones: [] },
  ],
  tasks: [
    {
      project: "a",
      task_id: "x",
      status: "RUNNING",
      owner: "codex",
      title: "Отчёт",
      module: "physics",
      category: "optimization",
      changed: ["src/foo.ts"],
    },
  ],
  events: [
    {
      event_type: "TURN_STARTED",
      agent_id: "codex-123",
      project_id: "a",
      task_id: "x",
    },
  ],
} as unknown as Parameters<typeof filterData>[0];
const filter = (q: string, project = "") =>
  filterData(input, q, project, "", "", 0, 100);
test("empty project, name, path and multiword milestone", () => {
  assert.deepEqual(
    filter("  EMPTY ").list.map((x) => x.id),
    ["b"],
  );
  assert.equal(filter("реПо ПРОВЕРКА").list.length, 1);
  assert.equal(filter("dev/sam").tasks.length, 1);
  assert.equal(filter("empty", "a").list.length, 0);
});
test("task title, file, event and clearing", () => {
  assert.equal(filter("отчет").events.length, 1);
  assert.equal(filter("FOO.ts").list.length, 1);
  assert.equal(filter("turn_started").events.length, 1);
  assert.equal(
    filterData(input, "TURN_STARTED", "", "", "RUNNING", 0, 100).events.length,
    1,
  );
  assert.equal(filter("no-match").events.length, 0);
  assert.equal(filter(" ").list.length, 2);
});
test("template, component group, stack, module and task category stay project scoped", () => {
  const q = "custom_game_engine simulation c++ physics optimization";
  assert.deepEqual(
    filter(q).tasks.map((t) => t.task_id),
    ["x"],
  );
  assert.deepEqual(filter(q, "b").tasks, []);
  assert.equal(filter("simulation", "b").list.length, 0);
});

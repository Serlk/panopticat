import { test } from "node:test";
import assert from "node:assert/strict";
import { filterData, searchMatcher } from "./filter.ts";

const digest = "d".repeat(64);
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
    {
      id: "b",
      name: "Другой",
      root: "~/Documents/Empty",
      milestones: [],
      archived: true,
    },
  ],
  tasks: [
    {
      project: "a",
      task_id: "x",
      source: "worker",
      kind: "task",
      status: "REVIEW_PENDING",
      owner: "codex",
      title: "Отчёт",
      module: "physics",
      category: "optimization",
      changed: ["src/foo.ts"],
      updated: 96,
      result_revision: digest,
      history: [
        [80, "RUNNING"],
        [90, "CHANGES_REQUESTED"],
        [96, "REVIEW_PENDING"],
      ],
    },
  ],
  events: [
    {
      event_type: "TURN_STARTED",
      agent_id: "codex-123",
      project_id: "a",
      task_id: "x",
      source: "codex",
      timestamp: 90,
      sanitized_payload: { tool: "Grep" },
    },
  ],
} as unknown as Parameters<typeof filterData>[0];

const filter = (
  q: string,
  scope: Parameters<typeof filterData>[1]["scope"],
  options: Partial<Parameters<typeof filterData>[1]> = {},
) =>
  filterData(input, {
    q,
    scope,
    project: "",
    owner: "",
    status: "",
    hours: 0,
    now: 100,
    ...options,
  });

test("Projects searches registry metadata, including archived WATCH projects without tasks", () => {
  assert.deepEqual(
    filter("  EMPTY архив WATCH ", "projects", {
      project: "a",
      owner: "codex",
      status: "RUNNING",
      hours: 1,
    }).list.map((x) => x.id),
    ["b"],
  );
  assert.equal(filter("реПо ПРОВЕРКА", "projects").list.length, 1);
  assert.equal(filter("  C++ SIMULATION ", "projects").list.length, 1);
  assert.equal(filter("отчет", "projects").list.length, 0);
  assert.equal(filter("FOO.ts", "projects").list.length, 0);
  assert.equal(filter(" ", "projects").list.length, 2);
});

test("Board, timeline, reviews and graph expose their own searchable records", () => {
  const ids = (q: string, scope: Parameters<typeof filter>[1]) =>
    filter(q, scope).tasks.map((task) => task.task_id);
  assert.deepEqual(ids("отчет physics optimization", "board"), ["x"]);
  assert.deepEqual(ids("CHANGES_REQUESTED", "timeline"), ["x"]);
  assert.deepEqual(ids(digest, "reviews"), ["x"]);
  assert.deepEqual(ids("dev/sam", "graph"), ["x"]);
  assert.equal(filter("foo.ts", "graph").list[0].id, "a");
  assert.deepEqual(filter("отчет", "board", { project: "b" }).tasks, []);
});

test("Events matches event fields, not the linked task name", () => {
  assert.equal(filter("отчет", "events").events.length, 0);
  assert.equal(
    filter("turn started codex-123 Grep", "events").events.length,
    1,
  );
  assert.equal(
    filter("turn_started", "events", { owner: "kimi" }).events.length,
    0,
  );
  assert.equal(filter("no-match", "events").events.length, 0);
});

test("Agents matches session activity and worker tool calls", () => {
  assert.equal(filter("codex-123 Grep", "agents").events.length, 1);
  assert.equal(filter("codex-123 Grep", "agents").tasks.length, 1);
  assert.equal(filter("wrong-agent", "agents").events.length, 0);
});

test("picker matches multiple words across label, project ID and directory", () => {
  const match = searchMatcher("  ОТчЕт   42   api ");
  assert(match("Отчёт", "watch-42", "src/API"));
  assert(!match("Отчёт", "watch-43", "src/API"));
  assert(searchMatcher("   ")("Любой"));
  assert(searchMatcher("web_app")("Веб-приложение", "web_application"));
});

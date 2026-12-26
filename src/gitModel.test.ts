import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commitLanes,
  gitEndpoint,
  gitPathOverlap,
  type Commit,
  type GitTask,
} from "./gitModel.ts";

test("merge history uses separate lanes and handles a parent beyond the loaded page", () => {
  const commits: Commit[] = [
    {
      hash: "merge",
      parents: ["left", "right"],
      timestamp: 20,
      message: "merge",
    },
    { hash: "left", parents: ["base"], timestamp: 16, message: "left" },
    { hash: "right", parents: ["base"], timestamp: 13, message: "right" },
    { hash: "base", parents: ["prior"], timestamp: 10, message: "base" },
  ];
  assert.deepEqual(
    commitLanes(commits).map(({ lane }) => lane),
    [0, 0, 1, 0],
  );
  assert.deepEqual(
    commitLanes(commits.slice(0, 1)).map(({ lane }) => lane),
    [0],
  );
});

test("repository requests remain scoped and encode opaque references", () => {
  assert.equal(
    gitEndpoint("repo", "diff", 30, "abc&x=1", "def", "app/client"),
    "git/repo?action=diff&offset=30&ref=abc%26x%3D1&other=def&project_id=app%2Fclient",
  );
});

test("file overlaps show observed changes of active tasks without treating redacted paths as equal", () => {
  const task = {
    owner: "kimi",
    status: "RUNNING",
    branch: "main",
    base_revision: "a",
    result_revision: "b",
    commit: null,
    tests: [],
    approval: null,
  };
  const make = (
    task_id: string,
    changed: string[] | null,
    status = "RUNNING",
  ): GitTask => ({ ...task, task_id, changed, status });
  assert.deepEqual(
    gitPathOverlap([
      make("one", ["shared", "[redacted]"]),
      make("two", ["shared", "[redacted]"], "WAITING_FOR_PROVIDER"),
      make("three", ["shared"], "APPLIED"),
      make("four", null),
      make("five", ["different"]),
    ]),
    [{ path: "shared", tasks: ["one", "two"] }],
  );
});

test("links to Git endpoints retain project scope when IDs are shared", () => {
  const first = gitEndpoint("identity", "history", 0, "sha", "", "a");
  const second = gitEndpoint("identity", "history", 0, "sha", "", "b");
  assert.notEqual(first, second);
});

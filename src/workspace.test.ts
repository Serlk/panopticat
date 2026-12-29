import test from "node:test";
import assert from "node:assert/strict";
import {
  current,
  initial,
  reduceSpace,
  encodeSpace,
  decodeSpace,
  maxTabs,
} from "./workspace.ts";
const a = "a".repeat(32),
  b = "b".repeat(32);
test("tabs isolate filters, history and project navigation", () => {
  let s = reduceSpace(initial(), {
    type: "open",
    key: a,
    project: "game",
    page: 3,
  });
  s = reduceSpace(s, {
    type: "patch",
    patch: { owner: "kimi", queries: { 3: "private text" } },
  });
  s = reduceSpace(s, { type: "open", key: b, project: "infra", page: 4 });
  assert.equal(current(s).view.owner, "");
  s = reduceSpace(s, { type: "patch", patch: { page: 5 }, navigate: true });
  s = reduceSpace(s, { type: "history", delta: -1 });
  assert.equal(current(s).view.page, 4);
  s = reduceSpace(s, { type: "history", delta: 1 });
  assert.equal(current(s).view.page, 5);
  s = reduceSpace(s, { type: "activate", key: a });
  assert.equal(current(s).view.queries[3], "private text");
  assert(!encodeSpace(s).includes("private text"));
  assert.equal(current(decodeSpace(encodeSpace(s))).view.project, "game");
  s = reduceSpace(s, { type: "validate", projects: new Set(["infra"]) });
  assert.equal(s.active, "home");
  assert.equal(s.tabs.length, 2);
});
test("pin, reorder, undo and storage limits", () => {
  let s = initial();
  for (const key of [a, b])
    s = reduceSpace(s, { type: "open", key, project: key, page: 2 });
  s = reduceSpace(s, { type: "reorder", from: b, to: a });
  assert.equal(s.tabs[1].key, b);
  s = reduceSpace(s, { type: "pin", key: a });
  assert.equal(s.tabs[1].key, a);
  assert.equal(reduceSpace(s, { type: "close", key: a }), s);
  s = reduceSpace(s, { type: "close", key: b });
  assert.equal(reduceSpace(s, { type: "restore" }).active, b);
  for (let i = 0; i < 30; i++)
    s = reduceSpace(s, {
      type: "open",
      key: String(i),
      project: "demo",
      page: 1,
    });
  assert.equal(s.tabs.length, maxTabs);
  for (const x of [
    "{",
    '{"v":1,"tabs":[{"key":"home","page":90}]}',
    encodeSpace(s),
  ])
    assert.equal(decodeSpace(x).tabs[0].key, "home");
});

test("project search and map survive tab restore without storing queries", () => {
  let s = reduceSpace(initial(), {
    type: "open",
    key: a,
    project: "demo",
    page: 14,
  });
  s = reduceSpace(s, {
    type: "patch",
    patch: { page: 15, queries: { 14: "private query" } },
    navigate: true,
  });
  const encoded = encodeSpace(s);
  assert(!encoded.includes("private query"));
  assert.equal(current(decodeSpace(encoded)).view.page, 15);
  s = reduceSpace(s, { type: "history", delta: -1 });
  assert.equal(current(decodeSpace(encodeSpace(s))).view.page, 14);
});

test("lab and efficiency pages retain their navigation identifiers", () => {
  let s = initial();
  s = reduceSpace(s, {
    type: "patch",
    patch: { page: 17 },
    navigate: true,
  });
  assert.equal(current(decodeSpace(encodeSpace(s))).view.page, 17);
});

test("memory page survives workspace restoration", () => {
  const space = reduceSpace(initial(), { type: "patch", patch: { page: 18 } });
  assert.equal(current(decodeSpace(encodeSpace(space))).view.page, 18);
});

test("skills page survives workspace restoration in the project tab", () => {
  const space = reduceSpace(initial(), {
    type: "open",
    key: a,
    project: "example",
    page: 19,
  });
  const restored = current(decodeSpace(encodeSpace(space)));
  assert.equal(restored.view.page, 19);
  assert.equal(restored.view.project, "example");
});

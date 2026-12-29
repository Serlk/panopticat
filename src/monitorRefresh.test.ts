import { strict as assert } from "node:assert";
import test from "node:test";
import { eventBatch, monitorReader, monitorRefresh } from "./monitorRefresh.ts";

test("a burst coalesces behind a slow read with one fresh result", async () => {
  const steps: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const queue = monitorRefresh(
    async () => {
      const id = ++calls;
      if (id === 1) await gate;
      return id;
    },
    (v) => steps.push(v),
    (err) => assert.fail(String(err)),
  );
  const first = queue.refresh();
  await Promise.resolve();
  const afterChange = queue.refresh();
  for (let i = 0; i < 100; i++) assert.equal(queue.refresh(), afterChange);
  assert.equal(calls, 1);
  release();
  await first;
  await afterChange;
  assert.deepEqual(steps, [1, 2]);
  await queue.refresh();
  assert.deepEqual(steps, [1, 2, 3]);
});

test("logout aborts inflight work, discards late results and queued reads", async () => {
  let finish!: (value: string) => void;
  let reads = 0;
  let signal: AbortSignal | undefined;
  const results: string[] = [];
  const queue = monitorRefresh<string>(
    (s) => {
      signal = s;
      reads++;
      return new Promise<string>((resolve) => {
        finish = resolve;
      });
    },
    (v) => results.push(v),
    (err) => assert.fail(String(err)),
  );
  const first = queue.refresh();
  await Promise.resolve();
  const next = queue.refresh();
  queue.close();
  assert.ok(signal?.aborted);
  finish("old session");
  await Promise.all([first, next, queue.refresh()]);
  assert.equal(reads, 1);
  assert.deepEqual(results, []);
});

test("a transient error permits the following refresh", async () => {
  let reads = 0;
  const steps: string[] = [];
  const queue = monitorRefresh(
    async () => {
      if (++reads === 1) throw Error("409");
      return "fresh";
    },
    (v) => steps.push(v),
    (err) => steps.push(String(err)),
  );
  await Promise.all([queue.refresh(), queue.refresh()]);
  assert.deepEqual(steps, ["Error: 409", "fresh"]);
});

test("SSE batches have bounded delay, a final read and a cancellable timer", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const batch = eventBatch(() => calls++);
  const tick = (ms: number) => t.mock.timers.tick(ms);
  batch.notify();
  tick(199);
  assert.equal(calls, 0);
  tick(1);
  assert.equal(calls, 1);
  for (let i = 0; i < 100; i++) {
    batch.notify();
    tick(50);
  }
  assert.equal(calls, 8);
  tick(200);
  assert.equal(calls, 9);
  batch.notify();
  batch.cancel();
  tick(2000);
  assert.equal(calls, 9);
});

test("conditional reads keep only matching workers, never stale cards or live fields", async () => {
  const versions: string[] = [];
  const base = { worker_snapshot: "a".repeat(64), worker_count: 1 };
  const worker = { task_id: "x", source: "worker" };
  const replies: unknown[] = [
    { ...base, tasks: [worker, { task_id: "old" }], cpu: 30 },
    { ...base, cards: [{ task_id: "new" }], cpu: 60 },
    { ...base, cards: [], worker_count: 2 },
    { ...base, tasks: [worker] },
    { ...base, cards: [], worker_snapshot: "b".repeat(64) },
    { tasks: [] },
    { tasks: [worker] },
  ];
  const read = monitorReader(async (_, version) => {
    versions.push(version);
    return replies.shift() as Awaited<
      ReturnType<Parameters<typeof monitorReader>[0]>
    >;
  });
  const signal = new AbortController().signal;
  assert.equal((await read(signal)).tasks.length, 2);
  assert.deepEqual(await read(signal), {
    cpu: 60,
    tasks: [worker, { task_id: "new" }],
  });
  await assert.rejects(read(signal), /409/);
  assert.equal((await read(signal)).tasks.length, 1);
  await assert.rejects(read(signal), /409/);
  assert.deepEqual(await read(signal), { tasks: [] });
  assert.deepEqual(await read(signal), { tasks: [worker] });
  const v = base.worker_snapshot;
  assert.deepEqual(versions, ["b1", v, v, "b1", v, "b1", "b1"]);
});

const block = (letter: string, id?: string) => ({
  version: letter.repeat(32),
  count: 1,
  ...(id ? { tasks: [{ task_id: id, source: "worker" }] } : {}),
});
const packet = (parts: unknown[]) => ({
  worker_blocks: parts,
  worker_count: parts.length,
  cards: [],
});

function readerFixture(...replies: unknown[]) {
  const versions: string[] = [];
  const request = monitorReader(async (_, version) => {
    versions.push(version);
    return replies.shift() as Awaited<
      ReturnType<Parameters<typeof monitorReader>[0]>
    >;
  });
  const signal = new AbortController().signal;
  return {
    versions,
    read: async () => (await request(signal)).tasks.map((x) => x.task_id),
  };
}

test("worker blocks track replacement order, new cards, removed blocks and a daemon downgrade", async () => {
  const { read, versions } = readerFixture(
    packet([block("a", "first"), block("b", "second")]),
    {
      ...packet([block("c", "new"), block("a")]),
      cards: [{ task_id: "chat" }],
    },
    packet([block("a"), block("c")]),
    packet([]),
    { tasks: [{ task_id: "legacy" }] },
  );
  assert.deepEqual(await read(), ["first", "second"]);
  assert.deepEqual(await read(), ["new", "first", "chat"]);
  assert.deepEqual(await read(), ["first", "new"]);
  assert.deepEqual(await read(), []);
  assert.deepEqual(await read(), ["legacy"]);
  assert.deepEqual(versions, [
    "b1",
    ...["ab", "ca", "ac"].map((x) =>
      ["b1", ...x.split("").map((c) => c.repeat(32))].join(","),
    ),
    "b1",
  ]);
});

test("incomplete or inconsistent patches are dropped and reset the next read", async () => {
  for (const bad of [
    packet([block("f")]),
    packet([block("a"), block("a")]),
    packet([block("a"), block("b", "first")]),
    packet([block("z", "test")]),
    packet([{ ...block("a"), count: 2 }]),
    packet([{ ...block("a"), tasks: [] }]),
    { ...packet([block("a")]), worker_count: 0 },
    { ...packet([block("a")]), cards: undefined },
    { ...packet([block("a")]), tasks: [] },
    packet(Array(65).fill(block("a"))),
  ]) {
    const { read, versions } = readerFixture(
      packet([block("a", "first")]),
      bad,
      packet([]),
    );
    await read();
    await assert.rejects(read(), /409/);
    assert.deepEqual(await read(), []);
    assert.equal(versions[2], "b1");
  }
});

test("SSE reads reset the quiet deadline, including after a long burst", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  let wakeups = 0;
  let fallback: Promise<void> | undefined;
  const queue = monitorRefresh(
    async () => ++calls,
    () => {},
    (err) => assert.fail(String(err)),
    () => {
      wakeups++;
      fallback = queue.refresh();
    },
  );
  await queue.refresh();
  for (let i = 0; i < 180; i++) {
    t.mock.timers.tick(1000);
    await queue.refresh();
  }
  assert.equal(calls, 181);
  assert.equal(wakeups, 0);
  t.mock.timers.tick(5999);
  assert.equal(wakeups, 0);
  t.mock.timers.tick(1);
  await fallback;
  assert.equal(calls, 182);
  t.mock.timers.tick(6000);
  await fallback;
  assert.equal(calls, 183);
  queue.close();
  t.mock.timers.tick(60000);
  assert.equal(wakeups, 2);
});

test("quiet refresh retries errors and defers one read behind a stalled request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let release!: () => void;
  const stalled = new Promise<void>((done) => {
    release = done;
  });
  let calls = 0;
  const messages: string[] = [];
  let fallback: Promise<void> | undefined;
  const queue = monitorRefresh(
    async () => {
      if (++calls === 1) throw Error("offline");
      if (calls === 2) await stalled;
      return "back";
    },
    (v) => messages.push(v),
    (err) => messages.push(String(err)),
    () => {
      fallback = queue.refresh();
    },
  );
  await queue.refresh();
  t.mock.timers.tick(6000);
  await Promise.resolve();
  assert.equal(calls, 2);
  t.mock.timers.tick(12000);
  assert.equal(calls, 2);
  assert.equal(fallback, queue.refresh());
  release();
  await fallback;
  assert.deepEqual(messages, ["Error: offline", "back", "back"]);
  queue.close();
});

test("a hidden view can suspend and resume the quiet check without polling", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let visible = false;
  let calls = 0;
  let deadlines = 0;
  const queue = monitorRefresh(
    async () => ++calls,
    () => {},
    (err) => assert.fail(String(err)),
    () => {
      deadlines++;
      if (visible) void queue.refresh();
    },
  );
  await queue.refresh();
  t.mock.timers.tick(60000);
  assert.equal(calls, 1);
  assert.equal(deadlines, 1);
  visible = true;
  await queue.refresh();
  t.mock.timers.tick(6000);
  await Promise.resolve();
  assert.equal(calls, 3);
  queue.close();
});

test("an incomplete snapshot is aborted without cancelling its successor", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals: AbortSignal[] = [];
  const results: string[] = [];
  let queued: Promise<void> | undefined;
  const queue = monitorRefresh(
    async (signal) => {
      signals.push(signal);
      if (signals.length === 1)
        await new Promise<void>((_, reject) => {
          signal.addEventListener("abort", () => reject(Error("aborted")), {
            once: true,
          });
        });
      return "recovered";
    },
    (value) => results.push(value),
    (err) => results.push(String(err)),
    () => {
      queued = queue.refresh();
    },
  );
  const first = queue.refresh();
  await Promise.resolve();
  t.mock.timers.tick(14999);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);
  t.mock.timers.tick(1);
  await first;
  await queued;
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, false);
  assert.deepEqual(results, ["Error: aborted", "recovered"]);
  queue.close();
});

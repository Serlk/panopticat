import { HttpError } from "./api.ts";
import { strict as assert } from "node:assert";
import test from "node:test";
import { TrainingStarts, type StartIntent } from "./trainingStarts.ts";

function later() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((r) => {
    resolve = r;
  });
  return { resolve, promise };
}

const lab = "lab/demo";
const intent: StartIntent = {
  action: "start",
  confirmed: true,
  method: "linear",
  dataset: "sample",
  version: 1,
  digest: "a".repeat(64),
  seed: 42,
  epochs: 2,
};
const receipt = { id: "b".repeat(32) };
const interrupted = async () => {
  throw Error("offline");
};

test("a second tab sees the pending start and cannot duplicate it", async () => {
  const starts = new TrainingStarts();
  const deferred = later();
  const states: string[] = [];
  const stop = starts.subscribe(() =>
    states.push(starts.lookup(lab, intent)!.state),
  );
  let sent = 0;
  const post = () => {
    sent++;
    return deferred.promise;
  };
  const first = starts.send(lab, intent, post);
  await assert.rejects(starts.send(lab, { ...intent }, post), /START_PENDING/);
  assert.equal(sent, 1);
  deferred.resolve(receipt);
  await first;
  stop();
  starts.clear();
  assert.deepEqual(states, ["sending", "accepted"]);
});

test("only explicit resubmission repeats an ambiguous start, even after other plans", async () => {
  const starts = new TrainingStarts();
  await assert.rejects(starts.send(lab, intent, interrupted), /offline/);
  const old = starts.lookup(lab, intent)!.id;
  for (const change of [
    { seed: 50 },
    { epochs: 1 },
    { version: 2 },
    { digest: "c".repeat(64) },
    { dataset: "other" },
    { method: "rerank" as const },
  ]) {
    const next = { ...intent, ...change };
    assert.equal(starts.lookup(lab, next), undefined);
    await starts.send(lab, next, async (body) => {
      assert.notEqual(body.request_id, old);
      return receipt;
    });
  }
  assert.equal(starts.lookup("lab/other", intent), undefined);
  await starts.send("lab/other", intent, async (body) => {
    assert.notEqual(body.request_id, old);
    return receipt;
  });
  await starts.send(lab, { ...intent }, async (body) => {
    assert.equal(body.request_id, old);
    return receipt;
  });
  await starts.send(lab, intent, async (body) => {
    assert.notEqual(body.request_id, old);
    return receipt;
  });
});

test("lost, malformed and empty receipts keep the original ID", async () => {
  const starts = new TrainingStarts();
  const ids = new Set<string>();
  for (const value of [
    null,
    {},
    { id: "partial" },
    { id: 42 },
    { id: "z".repeat(32) },
  ]) {
    await assert.rejects(
      starts.send(lab, intent, async (body) => {
        ids.add(body.request_id);
        return value;
      }),
      /INVALID_RECEIPT/,
    );
    assert.equal(starts.lookup(lab, intent)?.state, "uncertain");
  }
  assert.equal(ids.size, 1);
});

test("late result after sign out cannot acknowledge the next operator's request", async () => {
  const starts = new TrainingStarts();
  const deferred = later();
  const first = starts.send(lab, intent, () => deferred.promise);
  const old = starts.lookup(lab, intent)!.id;
  starts.clear();
  assert.equal(starts.lookup(lab, intent), undefined);
  await assert.rejects(starts.send(lab, intent, interrupted), /offline/);
  const version = starts.snapshot();
  deferred.resolve(receipt);
  await first;
  assert.equal(starts.snapshot(), version);
  assert.notEqual(starts.lookup(lab, intent)!.id, old);
  assert.equal(starts.lookup(lab, intent)!.state, "uncertain");
});

test("bounded memory never silently forgets unknown or in-flight starts", async () => {
  const starts = new TrainingStarts();
  const deferred = later();
  const first = starts.send(lab, intent, () => deferred.promise);
  for (let n = 0; n < 31; n++)
    await assert.rejects(
      starts.send(lab, { ...intent, seed: n }, interrupted),
      /offline/,
    );
  const next = { ...intent, seed: 100 };
  await assert.rejects(
    starts.send(lab, next, async () => assert.fail()),
    /START_LIMIT/,
  );
  const other = { ...intent, seed: 1 };
  const old = starts.lookup(lab, other)!.id;
  await starts.send(lab, other, async (body) => {
    assert.equal(body.request_id, old);
    return receipt;
  });
  await starts.send(lab, next, async () => receipt);
  assert.equal(starts.lookup(lab, other), undefined);
  assert.equal(starts.lookup(lab, intent)!.state, "sending");
  deferred.resolve(receipt);
  await first;
});

test("denied fresh admissions do not fill the book, a refused retry keeps its ID", async () => {
  const starts = new TrainingStarts();
  const refused = async () => {
    throw new HttpError(
      new Response(null, {
        status: 409,
        headers: { "X-Training-Admission": "refused" },
      }),
    );
  };
  for (let seed = 0; seed < 40; seed++) {
    await assert.rejects(starts.send(lab, { ...intent, seed }, refused), /409/);
    assert.equal(starts.lookup(lab, { ...intent, seed }), undefined);
  }
  await starts.send("lab/other", intent, async () => receipt);
  for (const status of [401, 403, 413, 503]) {
    await assert.rejects(
      starts.send(lab, intent, async () => {
        throw new HttpError(
          new Response(null, {
            status,
            headers: { "X-Training-Admission": "refused" },
          }),
        );
      }),
    );
    assert.equal(starts.lookup(lab, intent), undefined);
  }
  for (const status of [409, 503, 502]) {
    const next = { ...intent, seed: status };
    await assert.rejects(
      starts.send(lab, next, async () => {
        throw new HttpError(new Response(null, { status }));
      }),
    );
    const original = starts.lookup(lab, next)!.id;
    await assert.rejects(starts.send(lab, next, refused), /409/);
    assert.equal(starts.lookup(lab, next)!.id, original);
  }
});

test("equivalent adapter metadata retains the ID, distinct configurations do not", async () => {
  const starts = new TrainingStarts();
  const base = { id: "base", version: 1, digest: "f".repeat(64) };
  const adapter = {
    base,
    rank: 4,
    last_layers: 1,
    learning_rate: 0.01,
    accumulation: 4,
    checkpointing: true,
  };
  const a: StartIntent = { ...intent, method: "lora", adapter };
  await assert.rejects(starts.send(lab, a, interrupted), /offline/);
  const old = starts.lookup(lab, a)!.id;
  assert.equal(
    starts.lookup(lab, { ...a, adapter: { ...adapter, rank: 2 } }),
    undefined,
  );
  assert.equal(
    starts.lookup(lab, {
      ...a,
      adapter: { ...adapter, base: { ...base, digest: "4".repeat(64) } },
    }),
    undefined,
  );
  await starts.send(
    lab,
    {
      ...a,
      adapter: {
        ...adapter,
        base: { digest: base.digest, version: 1, id: "base" },
      },
    },
    async (body) => {
      assert.equal(body.request_id, old);
      return receipt;
    },
  );
});

test("guarded confirmation uses the service key and only an atomic stale response releases an uncertain one", async () => {
  const starts = new TrainingStarts();
  const first = "1".repeat(32),
    second = "2".repeat(32);
  await assert.rejects(
    starts.send(
      lab,
      intent,
      async (action) => {
        assert.equal(action.request_id, first);
        throw Error("offline");
      },
      first,
    ),
    /offline/,
  );
  const stale = (status: number) =>
    new HttpError(
      new Response(null, {
        status,
        headers: { "X-Training-Admission": "stale" },
      }),
    );
  for (const status of [503, 409]) {
    await assert.rejects(
      starts.send(
        lab,
        intent,
        async (action) => {
          assert.equal(action.request_id, first);
          throw stale(status);
        },
        second,
      ),
      new RegExp(String(status)),
    );
    assert.equal(
      starts.lookup(lab, intent)?.id,
      status === 409 ? undefined : first,
    );
  }
  await starts.send(
    lab,
    intent,
    async (action) => {
      assert.equal(action.request_id, second);
      return receipt;
    },
    second,
  );
});

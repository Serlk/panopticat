import type { Data } from "./api";

// Keep one active fetch and one pending refresh. An operation that changes a
// task must wait for a fetch started after its own invalidation.
export function monitorRefresh<T>(
  read: (signal: AbortSignal) => Promise<T>,
  publish: (value: T) => void,
  failure: (error: unknown) => void,
  onQuiet?: () => void,
) {
  let closed = false;
  let request: AbortController | undefined;
  let active: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const stopped = () => closed;

  function start(): Promise<void> {
    if (stopped()) return Promise.resolve();
    active = Promise.resolve()
      .then(async () => {
        if (stopped()) return;
        // Every actual snapshot read covers the next reconciliation interval.
        // Merely receiving events must never postpone a read. Arm on start so
        // a slow or failed request retains the normal retry deadline.
        if (onQuiet) {
          clearTimeout(watchdog);
          watchdog = setTimeout(onQuiet, 6000);
        }
        // The watchdog cannot start a second request behind a stalled body.
        // Abort only this read, then let the queued reconciliation proceed.
        const attempt = new AbortController();
        request = attempt;
        const deadline = setTimeout(() => attempt.abort(), 15000);
        try {
          const value = await read(attempt.signal);
          if (attempt.signal.aborted) throw Error("monitor timeout");
          if (!stopped()) publish(value);
        } catch (error) {
          if (!stopped()) failure(error);
        } finally {
          clearTimeout(deadline);
          request = undefined;
        }
      })
      .finally(() => {
        active = undefined;
      });
    return active;
  }
  function refresh(): Promise<void> {
    if (stopped()) return Promise.resolve();
    if (next) return next;
    if (!active) return start();
    next = active.then(() => {
      next = undefined;
      return start();
    });
    return next;
  }
  function close() {
    clearTimeout(watchdog);
    closed = true;
    request?.abort();
  }
  return { refresh, close };
}

type Workers = Data["tasks"];
type WorkerBlock = { version: string; count: number; tasks?: Workers };
type Groups = Map<string, Workers>;
type WireSnapshot = Omit<Data, "tasks"> & {
  worker_snapshot?: string;
  worker_blocks?: WorkerBlock[];
  worker_count?: number;
  tasks?: Workers;
  cards?: Workers;
};

// A block is reusable only in the immediately preceding local snapshot.
// The wire order is authoritative, including moves, removals and empty sets.
function decodeBlocks(
  parts: WorkerBlock[],
  count: number | undefined,
  known: Groups,
) {
  if (!Array.isArray(parts) || parts.length > 64) return;
  const groups: Groups = new Map();
  const ids = new Set<string>();
  const workers: Workers = [];
  for (const part of parts) {
    if (
      !part ||
      typeof part.version !== "string" ||
      !/^[a-f0-9]{32}$/.test(part.version) ||
      groups.has(part.version)
    )
      return;
    const rows =
      part.tasks === undefined ? known.get(part.version) : part.tasks;
    if (!Array.isArray(rows) || !rows.length || rows.length !== part.count)
      return;
    for (const row of rows) {
      if (row?.source !== "worker" || !row.task_id || ids.has(row.task_id))
        return;
      ids.add(row.task_id);
      workers.push(row);
    }
    groups.set(part.version, rows);
  }
  if (workers.length === count) return { groups, workers };
}

// Local to one authenticated refresh queue. The server still checks the full
// ledger and grants on every read. A legacy daemon always returns tasks.
export function monitorReader(
  request: (signal: AbortSignal, version: string) => Promise<WireSnapshot>,
) {
  let previous: { version: string; workers: Workers } | undefined;
  let groups: Groups = new Map();
  return async (signal: AbortSignal): Promise<Data> => {
    const {
      worker_snapshot: version,
      worker_count: count,
      worker_blocks: parts,
      cards,
      tasks,
      ...live
    } = await request(
      signal,
      previous?.version ?? ["b1", ...groups.keys()].join(","),
    );
    if (parts !== undefined) {
      const decoded = decodeBlocks(parts, count, groups);
      previous = undefined;
      if (
        !decoded ||
        !Array.isArray(cards) ||
        tasks !== undefined ||
        version !== undefined
      ) {
        groups.clear();
        throw Error("409");
      }
      groups = decoded.groups;
      return { ...live, tasks: decoded.workers.concat(cards) };
    }
    groups.clear();
    if (tasks) {
      previous = undefined;
      if (
        version &&
        /^[a-f0-9]{64}$/.test(version) &&
        count !== undefined &&
        Number.isSafeInteger(count) &&
        count >= 0 &&
        count <= tasks.length
      ) {
        previous = { version, workers: tasks.slice(0, count) };
      }
      return { ...live, tasks };
    }
    if (
      previous &&
      version === previous.version &&
      count === previous.workers.length &&
      Array.isArray(cards)
    ) {
      return { ...live, tasks: previous.workers.concat(cards) };
    }
    // Never combine unrelated snapshots. The next refresh asks for a full one.
    previous = undefined;
    throw Error("409");
  };
}

// A quiet notification gets a short delay. A continuous stream should not
// cause a full ledger scan every 200ms. Keep a trailing refresh even if the
// stream stops between reads. Explicit refreshes never wait for this timer.
export function eventBatch(refresh: () => void) {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let ceiling: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    clearTimeout(quiet);
    clearTimeout(ceiling);
    quiet = ceiling = undefined;
  }
  function flush() {
    cancel();
    refresh();
  }
  function notify() {
    if (ceiling === undefined) ceiling = setTimeout(flush, 650);
    clearTimeout(quiet);
    quiet = setTimeout(flush, 200);
  }
  return { notify, cancel };
}

import { HttpError } from "./api.ts";
import type { LabAction } from "./labModel";

type Start = Extract<LabAction, { action: "start" }>;
export type StartIntent = Omit<Start, "request_id">;
type Entry = {
  id: string;
  state: "sending" | "uncertain" | "accepted";
  job?: string;
};

// A refreshed dataset may list base or teacher fields in a different
// order. Compare all values using the same stable ordering on every tab.
export function trainingKey(intent: StartIntent) {
  return JSON.stringify(intent, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  );
}

function entryKey(endpoint: string, intent: StartIntent) {
  return JSON.stringify([endpoint, trainingKey(intent)]);
}

// Owned by the signed-in window, outside the tab's React subtree. Only
// confirmed local training starts enter this book. Never persist its keys.
export class TrainingStarts {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private version = 0;

  snapshot = () => this.version;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private changed() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  clear() {
    this.entries.clear();
    this.changed();
  }

  lookup(endpoint: string, intent: StartIntent) {
    return this.entries.get(entryKey(endpoint, intent));
  }

  async send(
    endpoint: string,
    intent: StartIntent,
    post: (body: Start) => Promise<unknown>,
    checkedId?: string,
  ) {
    const key = entryKey(endpoint, intent);
    const prior = this.entries.get(key);
    if (prior?.state === "sending") throw Error("START_PENDING");
    // Discard only acknowledged receipts. Losing an unresolved ID can
    // cause a second training run after an ambiguous transport failure.
    if (!prior && this.entries.size >= 32) {
      const oldest = [...this.entries].find(([, v]) => v.state === "accepted");
      if (!oldest) throw Error("START_LIMIT");
      this.entries.delete(oldest[0]);
    }
    const current: Entry = {
      id:
        prior?.state === "uncertain"
          ? prior.id
          : (checkedId ?? crypto.randomUUID().replaceAll("-", "")),
      state: "sending",
    };
    this.entries.delete(key);
    this.entries.set(key, current);
    this.changed();
    try {
      const result = await post({ ...intent, request_id: current.id });
      if (
        !result ||
        typeof result !== "object" ||
        !("id" in result) ||
        typeof result.id !== "string" ||
        !/^[a-f0-9]{32}$/.test(result.id)
      )
        throw Error("INVALID_RECEIPT");
      current.job = result.id;
      current.state = "accepted";
      return result.id;
    } catch (error) {
      // Only a stale guard proves the previous ID is absent as well:
      // the writer checked for a committed replay before testing the guard.
      if (
        error instanceof HttpError &&
        (error.trainingStale ||
          (error.trainingRefused && prior?.state !== "uncertain")) &&
        this.entries.get(key) === current
      ) {
        this.entries.delete(key);
        this.changed();
      }
      throw error;
    } finally {
      if (current.state === "sending") current.state = "uncertain";
      if (this.entries.get(key) === current) this.changed();
    }
  }
}

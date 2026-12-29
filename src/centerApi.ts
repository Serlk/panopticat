import { useEffect, useState } from "react";
import { api } from "./api";

type Result<T> = { endpoint: string; data?: T; error?: string };

// Keep the last snapshot on intermittent failures, and discard it when the
// endpoint changes. Requests on unmounted tabs must not replace another view.
export function useSnapshot<T>(
  endpoint: string,
  version: string | number = 0,
  interval = 0,
  timeoutMs = 0,
) {
  const [result, setResult] = useState<Result<T>>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    if (!endpoint) {
      setResult(undefined);
      return;
    }
    let active = true;
    let pending: AbortController | undefined;
    async function read() {
      if (pending || document.hidden) return;
      const controller = new AbortController();
      pending = controller;
      const deadline =
        timeoutMs > 0
          ? window.setTimeout(() => controller.abort(), timeoutMs)
          : undefined;
      try {
        const data = await api<T>(endpoint, undefined, "", controller.signal);
        if (
          endpoint.startsWith("git/") &&
          data &&
          typeof data === "object" &&
          "status" in data &&
          (Object.keys(data).length === 1 || data.status === "REDACTED")
        ) {
          throw new Error(String(data.status));
        }
        if (active && pending === controller) setResult({ endpoint, data });
      } catch (error) {
        if (active && pending === controller) {
          const message = error instanceof Error ? error.message : "OFFLINE";
          setResult((old) => ({
            endpoint,
            data:
              old?.endpoint === endpoint &&
              ["OFFLINE", "Failed to fetch"].includes(message)
                ? old.data
                : undefined,
            error: message,
          }));
        }
      } finally {
        window.clearTimeout(deadline);
        if (pending === controller) pending = undefined;
      }
    }
    function visibility() {
      if (timeoutMs > 0 && document.hidden) {
        pending?.abort();
        pending = undefined;
        setResult(undefined);
        return;
      }
      void read();
    }
    void read();
    document.addEventListener("visibilitychange", visibility);
    const timer = interval > 0 ? window.setInterval(read, interval) : undefined;
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", visibility);
      pending?.abort();
      window.clearInterval(timer);
    };
  }, [endpoint, version, reload, interval, timeoutMs]);
  const current = result?.endpoint === endpoint ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    refresh: () => setReload((n) => n + 1),
  };
}

export const requestId = () => window.crypto.randomUUID().replaceAll("-", "");

export function setStrataMode(
  mode: import("./providerModel").StrataMode,
  operation_id: string,
  csrf: string,
) {
  return api<import("./providerModel").ModeOperation>(
    "providers/strata/mode",
    { mode, operation_id },
    csrf,
  );
}

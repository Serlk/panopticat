import { lazy, Suspense, useEffect, useState } from "react";
import type { Data, Project, T } from "./api";
import type { Snapshot } from "./Locomote";

const Game = lazy(() => import("./Locomote"));

export default function GameEntry({
  project,
  data,
  t,
}: {
  project: Project;
  data: Data;
  t: T;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState("");
  const event = data.events.find((x) => x.project_id === project.id)?.event_id;
  useEffect(() => {
    if (project.id !== "locomote" || !project.locomote) return;
    const controller = new AbortController();
    fetch("/api/locomote", {
      signal: controller.signal,
      mode: "same-origin",
      redirect: "error",
    })
      .then(async (response) => {
        const value = await response.json();
        if (controller.signal.aborted) return;
        if (
          !response.ok ||
          value.status !== "ok" ||
          value.map?.project !== project.id ||
          value.map?.schema !== 1
        )
          throw Error(value.detail || value.status || "invalid");
        setSnapshot(value);
        setError("");
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setSnapshot(undefined);
          setError(
            ["missing", "revision_mismatch", "invalid"].includes(err.message)
              ? err.message
              : "unavailable",
          );
        }
      });
    return () => controller.abort();
  }, [project.id, project.locomote, project.revision, event]);
  if (error)
    return (
      <p role="alert">
        {t(
          "Карта недоступна · проверьте снимок",
          "Map unavailable · check snapshot",
        )}{" "}
        · {error}
      </p>
    );
  return snapshot ? (
    <Suspense fallback={<p>…</p>}>
      <Game key={snapshot.revision} s={snapshot} t={t} />
    </Suspense>
  ) : (
    <p>…</p>
  );
}

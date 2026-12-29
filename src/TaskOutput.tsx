import { useState, useEffect } from "react";
import { api, clock, type T } from "./api";
import type { Task } from "./types";
import { Picker } from "./Picker";
import { searchMatcher } from "./filter";

type Page = {
  ref?: string;
  status?: "VERIFIED" | "LEGACY_UNVERIFIED" | "EXPIRED" | "INVALID" | "MISSING";
  output: string;
  next_offset?: number | null;
  artifact?: {
    sha256: string;
    event_id?: number;
    source: string;
    number: number;
    attempt: number | null;
    exit: number;
    bytes: number;
    at: number;
    base_revision: string;
    revision: string | null;
  } | null;
};

type Publication = { event: number; ref: string };
async function readOutput(
  endpoint: string,
  signal: AbortSignal,
  publication?: Publication,
) {
  async function fetchPage(offset: number) {
    const url =
      endpoint + (endpoint.includes("?") ? "&" : "?") + "offset=" + offset;
    const page = await api<Page>(
      url,
      undefined,
      "",
      signal,
      publication ? { "X-Output-Reference": publication.ref } : undefined,
    );
    if (
      publication &&
      (page.ref !== publication.ref ||
        page.artifact?.event_id !== publication.event ||
        !page.status ||
        page.status === "LEGACY_UNVERIFIED")
    )
      throw Error();
    return page;
  }
  const page = await fetchPage(0);
  // Python offsets count Unicode code points, not UTF-16 code units.
  let points = Array.from(page.output).length;
  while (page.status === "VERIFIED" && page.next_offset != null) {
    if (
      !page.artifact ||
      page.next_offset !== points ||
      !points ||
      points >= 65536
    )
      throw Error();
    const next = await fetchPage(points);
    if (
      next.status !== "VERIFIED" ||
      next.artifact?.sha256 !== page.artifact.sha256 ||
      next.artifact.at !== page.artifact.at ||
      next.artifact.event_id !== page.artifact.event_id ||
      !next.output ||
      page.output.length + next.output.length > 65536
    )
      throw Error();
    points += Array.from(next.output).length;
    page.output += next.output;
    page.next_offset = next.next_offset;
  }
  return page;
}

type Props = { job: Task; t: T; filter?: string };
export function TaskOutput({ job, t, filter }: Props) {
  const [picked, select] = useState("");
  const options = [
    ...job.tests
      .map((test, i) => ({
        label: t("Проверка ", "Check ") + (i + 1),
        value: "check=" + (i + 1),
        detail: clock(test.at) + " · exit " + test.exit,
      }))
      .reverse(),
    ...Array.from({ length: job.artifacts }, (_, i) => ({
      label: t("Команда ", "Command ") + (i + 1),
      value: "index=" + i,
    })),
  ];
  const chosen = options.find((o) => o.value === picked) ?? options[0];
  if (!chosen) return null;
  return (
    <>
      <Picker
        t={t}
        label={t("Вывод", "Output")}
        value={chosen.value}
        onChange={select}
        options={options}
      />
      <LogPage
        key={[job.project, job.task_id, job.updated, chosen.value].join("/")}
        job={job}
        t={t}
        filter={filter}
        endpoint={"output/" + job.task_id + "?" + chosen.value}
      />
    </>
  );
}

export function LogPage({
  job,
  t,
  filter,
  endpoint,
  publication,
}: {
  job?: Task;
  t: T;
  filter?: string;
  endpoint: string;
  publication?: Publication;
}) {
  const [page, show] = useState<Page | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readOutput(endpoint, controller.signal, publication)
      .then((p) => {
        if (!controller.signal.aborted) show(p);
      })
      .catch(() => {
        if (!controller.signal.aborted) show({ status: "MISSING", output: "" });
      });
    return () => controller.abort();
  }, [endpoint, publication?.event, publication?.ref]);
  if (!page) return <small role="status">…</small>;
  // Older daemons ignore the check parameter and always return the last log.
  if (!page.status && endpoint.includes("?check=")) {
    return (
      <small role="status">
        {t(
          "Для истории проверок обновите службу",
          "Update the service to view check history",
        )}
      </small>
    );
  }
  const a = page.artifact;
  const verified = page.status === "VERIFIED" && a;
  const legacy = !page.status || page.status === "LEGACY_UNVERIFIED";
  const label = verified
    ? t("SHA-256 совпадает", "SHA-256 matches")
    : legacy
      ? t("Старый журнал без контрольной суммы", "Legacy log without checksum")
      : page.status === "EXPIRED"
        ? t("Истёк срок хранения", "Retention expired")
        : page.status === "INVALID"
          ? t("Проверка файла не пройдена", "File verification failed")
          : t("Журнал недоступен", "Log unavailable");
  const stale =
    a &&
    job &&
    (a.revision !== job.result_revision ||
      a.base_revision !== job.base_revision);
  const match = searchMatcher(filter || "");
  return (
    <section className="task-output">
      <div role="status">
        <strong>{label}</strong>
        {stale && <strong>{t("Другая ревизия", "Different revision")}</strong>}
        {a && (
          <>
            <span>
              {a.attempt == null
                ? t("Независимая проверка", "Independent check")
                : a.source + " · " + t("попытка ", "attempt ") + a.attempt}
            </span>
            <span>
              exit {a.exit} · {a.bytes} B ·{" "}
              {new Date(a.at * 1000).toLocaleString()}
            </span>
            {a.revision && (
              <code title={a.revision}>
                {t("Результат ", "Result ")}
                {a.revision.slice(0, 10)}
              </code>
            )}
            <code title={a.sha256}>SHA-256 {a.sha256.slice(0, 12)}</code>
          </>
        )}
      </div>
      {legacy && page.next_offset != null && (
        <small>{t("Показано начало журнала", "Showing first page only")}</small>
      )}
      {(verified || legacy) && (
        <pre>
          {(filter
            ? page.output
                .split("\n")
                .filter((line) => match(line))
                .join("\n")
            : page.output) || "—"}
        </pre>
      )}
    </section>
  );
}

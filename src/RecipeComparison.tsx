import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";
import type { LabSnapshot } from "./labModel";

type Extension = NonNullable<LabSnapshot["extensions"]>[number];
type Reference = Pick<Extension, "version" | "digest">;
type Comparison = {
  protocol: string;
  fingerprint: string;
  project: string;
  kind: string;
  pair: {
    generation: string;
    name: string;
    baseline: Reference;
    candidate: Reference;
  };
  report: {
    verdict: "REGRESSION" | "REVIEW_ADDITIONS" | "EQUIVALENT_CONTRACT";
    baseline: string[];
    candidate: string[];
    added: string[];
    removed: string[];
    reordered: boolean;
    output_bytes: [number, number];
    cases?: number;
    fixed_cases?: number;
    changed_outputs?: number;
    failures?: [number, number];
  };
};

type FailedCheck = Pick<Comparison, "protocol" | "project" | "pair"> & {
  status: "SELF_TEST_FAILED";
  versions: number[];
};

export function RecipeComparison({
  data,
  candidate,
  csrf,
  t,
}: {
  data: LabSnapshot;
  candidate: Extension;
  csrf: string;
  t: T;
}) {
  const generation = data.extension_generation;
  if (
    !generation ||
    !candidate.digest ||
    candidate.status !== "SHADOW" ||
    !["skill", "tool"].includes(candidate.kind)
  )
    return null;
  const baseline = data.extensions?.find(
    (row) =>
      row.id === candidate.id &&
      row.status === "ACTIVE" &&
      row.kind === candidate.kind &&
      row.category === candidate.category &&
      row.agent === candidate.agent &&
      row.version < candidate.version,
  );
  if (!baseline?.digest) return null;
  return (
    <Trial
      key={[data.project, generation, baseline.digest, candidate.digest].join(
        "/",
      )}
      project={data.project}
      baseline={baseline}
      candidate={candidate}
      generation={generation}
      csrf={csrf}
      t={t}
    />
  );
}

function Trial({
  project,
  baseline,
  candidate,
  generation,
  csrf,
  t,
}: {
  project: string;
  baseline: Extension;
  candidate: Extension;
  generation: string;
  csrf: string;
  t: T;
}) {
  const [result, setResult] = useState<Comparison>();
  const [failedVersions, setFailedVersions] = useState<number[]>([]);
  const [state, setState] = useState<"idle" | "pending" | "failed">("idle");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const ref = (row: Extension) => ({
    version: row.version,
    digest: row.digest,
  });
  const skill = candidate.kind === "skill";
  async function compare() {
    if (controller.current) return;
    const c = new AbortController();
    controller.current = c;
    setState("pending");
    setResult(undefined);
    setFailedVersions([]);
    try {
      const next = await api<Comparison | FailedCheck>(
        "lab/" + encodeURIComponent(project),
        {
          action: "compare_extensions",
          generation,
          name: candidate.id,
          baseline: ref(baseline),
          candidate: ref(candidate),
        },
        csrf,
        c.signal,
      );
      if (c.signal.aborted) return;
      const matches = (a: Reference, b: Reference) =>
        a.digest === b.digest && a.version === b.version;
      if (
        next.protocol !== "recipe-contract-v1" ||
        next.project !== project ||
        next.pair.generation !== generation ||
        next.pair.name !== candidate.id ||
        !matches(next.pair.baseline, baseline) ||
        !matches(next.pair.candidate, candidate)
      )
        throw Error();
      if ("status" in next) {
        if (
          next.status !== "SELF_TEST_FAILED" ||
          !next.versions.length ||
          !next.versions.every(
            (version) =>
              version === baseline.version || version === candidate.version,
          )
        )
          throw Error();
        setFailedVersions(next.versions);
      } else {
        if (next.kind !== candidate.kind) throw Error();
        setResult(next);
      }
      setState("idle");
    } catch {
      if (!c.signal.aborted) setState("failed");
    } finally {
      controller.current = null;
    }
  }
  const report = result?.report;
  const labels = {
    REGRESSION: t("Обнаружена регрессия", "Regression detected"),
    REVIEW_ADDITIONS: t("Проверьте дополнения", "Review additions"),
    EQUIVALENT_CONTRACT: t(
      "В проверенных условиях поведение совпало",
      "Equivalent in tested conditions",
    ),
  };
  return (
    <div className="lab-recipe">
      <button type="button" disabled={state === "pending"} onClick={compare}>
        {state === "pending"
          ? t("Сравнение…", "Comparing…")
          : t("Сравнить с рабочей версией", "Compare with active version") +
            " v" +
            baseline.version}
      </button>
      {failedVersions.length > 0 && (
        <p role="alert">
          {t(
            "Не прошли встроенные проверки. Сравнение остановлено",
            "Self-test failed. Comparison stopped",
          )}{" "}
          · {failedVersions.map((version) => "v" + version).join(", ")}
        </p>
      )}
      {state === "failed" && (
        <p role="alert">
          {t(
            "Сравнение недоступно. Обновите лабораторию и проверьте версии и допуски.",
            "Comparison unavailable. Refresh the lab and check versions and permissions.",
          )}
        </p>
      )}
      {report && result && (
        <div className="lab-recipe-result" aria-live="polite">
          <strong>{labels[report.verdict]}</strong>
          <div className="lab-cards">
            {[baseline, candidate].map((row, i) => (
              <div className="lab-recipe-arm" key={row.version}>
                <b>
                  {i ? t("Пробная", "Shadow") : t("Рабочая", "Active")} v
                  {row.version}
                </b>
                <code>
                  {(i ? report.candidate : report.baseline).join(" → ")}
                </code>
                <small>
                  {t("Объём JSON", "JSON size")} · {report.output_bytes[i]} B
                  {report.failures &&
                    " · " + t("Ошибок", "Failures") + " " + report.failures[i]}
                </small>
              </div>
            ))}
          </div>
          {report.removed.length > 0 && (
            <div>
              {t("Удалено", "Removed")} · {report.removed.join(", ")}
            </div>
          )}
          {report.added.length > 0 && (
            <div>
              {t("Добавлено", "Added")} · {report.added.join(", ")}
            </div>
          )}
          {report.reordered && (
            <div>
              {t("Изменён порядок общих проверок", "Shared checks reordered")}
            </div>
          )}
          {!skill && (
            <div>
              {t("Общих входов", "Paired inputs")} · {report.cases} ·{" "}
              {t("Независимых", "Independent")} · {report.fixed_cases} ·{" "}
              {t("Разных ответов", "Different outputs")} ·{" "}
              {report.changed_outputs}
            </div>
          )}
          <small className="lab-caption">
            {skill
              ? t(
                  "Сравниваем состав и порядок проверок. Качество работы агента оценивается отдельно.",
                  "Compares checklist contents and order. Agent quality requires separate evidence.",
                )
              : t(
                  "Проверены все поля ответов. Размер JSON суммируется по входам. Новые поля могут нарушить совместимость.",
                  "All output fields checked. JSON sizes are totals across inputs. New fields can break compatibility.",
                )}{" "}
            {t(
              "Сравнение не засчитывается как пробный запуск.",
              "Comparison does not count as a shadow run.",
            )}
          </small>
          <details>
            <summary>
              {t("Версии и отпечатки", "Versions and fingerprints")}
            </summary>
            <p>{result.protocol}</p>
            {[baseline, candidate].map((row) => (
              <p key={row.version}>
                v{row.version} · <code>{row.digest}</code>
              </p>
            ))}
            <p>
              {t("Результат", "Result")} · <code>{result.fingerprint}</code>
            </p>
          </details>
        </div>
      )}
    </div>
  );
}

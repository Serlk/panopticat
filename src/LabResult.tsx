import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";
import { comparisonMetricNames } from "./labModel";

type Result = {
  event: number;
  kind: string;
  samples: number;
  verdict: string;
  rows: { metric: string; baseline: number; candidate: number }[];
  report?: string;
  k?: number;
  strategy?: string;
};
const descriptions: Record<string, [string, string]> = {
  MET: ["Критерии выполнены", "Criteria met"],
  NOT_MET: ["Критерии не выполнены", "Criteria not met"],
  NOT_IMPROVED: ["Улучшение не подтверждено", "No confirmed improvement"],
  REVIEW_REQUIRED: ["Требуется ревью", "Review required"],
  PASSED: ["Проверка пройдена", "Evaluation passed"],
  INCONCLUSIVE: ["Недостаточно данных", "Insufficient evidence"],
  OBSERVED: ["Наблюдение", "Observation"],
  miss: [
    "Поиск не нашёл источник. Модель не вызывалась.",
    "Retrieval miss. No model call.",
  ],
  empty_control: [
    "Контроль без источника. Модель не вызывалась.",
    "Empty control. No model call.",
  ],
  ...comparisonMetricNames,
  p50_ms: ["p50, мс", "p50, ms"],
  p95_ms: ["p95, мс", "p95, ms"],
  nll: ["Отрицательное лог-правдоподобие", "Negative log likelihood"],
  exact: ["Точные совпадения", "Exact matches"],
  first: ["Верно с первой попытки", "Correct on first pass"],
  final: ["Верно в итоге", "Correct at end"],
  elapsed_ms: ["Время с повторами, мс", "Time with retries, ms"],
  irrelevant: ["Лишние навыки", "Irrelevant skills"],
  additional_bytes: ["Дополнительные байты", "Additional bytes"],
  bytes: ["Контекст, байт", "Context, bytes"],
  false_hits: ["Ложные срабатывания", "False hits"],
  lexical: ["По словам", "Lexical"],
  hybrid: ["Гибридный", "Hybrid"],
  guarded: ["Фильтр источников", "Evidence filter"],
  rerank: ["Переранжирование", "Reranker"],
  budget: ["Бюджет контекста", "Context budget"],
};
function label(key: string, t: T) {
  return descriptions[key] ? t(...descriptions[key]) : key;
}
function Display({ data, t }: { data: Result; t: T }) {
  const mode = data.kind === "strata_pair";
  const atlas = data.kind === "atlas_trial";
  const metric = (key: string) =>
    key === "ndcg_at_k"
      ? "nDCG@" + data.k
      : key === "recall_at_k"
        ? "Recall@" + data.k
        : label(key, t);
  const number = new Intl.NumberFormat(t("ru", "en"), {
    maximumFractionDigits: 5,
  });
  const value = (key: string, n: number) =>
    mode && key !== "elapsed_ms"
      ? n === 1
        ? t("Да", "Yes")
        : t("Нет", "No")
      : number.format(n);
  return (
    <>
      <strong>
        {label(data.verdict, t)} ·{" "}
        {atlas
          ? t("Вопросов с эталоном", "Answerable questions")
          : t("Примеров", "Samples")}{" "}
        {data.samples}
      </strong>
      {data.strategy && <span>{label(data.strategy, t)}</span>}
      {data.rows.length > 0 && (
        <div className="lab-table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Показатель", "Metric")}</th>
                <th scope="col">
                  {mode
                    ? "none"
                    : data.kind === "skill_trial"
                      ? t("Политика", "Policy")
                      : t("Базовый", "Baseline")}
                </th>
                <th scope="col">
                  {mode ? "high" : t("Кандидат", "Candidate")}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.metric}>
                  <th scope="row">{metric(r.metric)}</th>
                  <td>{value(r.metric, r.baseline)}</td>
                  <td>{value(r.metric, r.candidate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.report && (
        <code>
          {t("Отчёт", "Report")} · SHA-256 · {data.report}
        </code>
      )}
      <small>
        {t(
          "Показатели на момент записи. Ввод в работу требует отдельного решения.",
          "Recorded observations. Deployment requires a separate decision.",
        )}
      </small>
    </>
  );
}

export function LabResult({
  project,
  cursor,
  id,
  t,
}: {
  project: string;
  cursor: string;
  id: number;
  t: T;
}) {
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<Result>();
  const [state, setState] = useState<"closed" | "pending" | "failed" | "open">(
    "closed",
  );
  useEffect(() => () => active.current?.abort(), []);
  async function toggle() {
    active.current?.abort();
    setResult(undefined);
    if (state === "open" || state === "pending") {
      setState("closed");
      return;
    }
    const request = new AbortController();
    active.current = request;
    setState("pending");
    try {
      const data = await api<Result>(
        "lab/" + encodeURIComponent(project) + "/evaluation",
        undefined,
        "",
        request.signal,
        { "X-Evaluation-Reference": cursor },
      );
      if (request.signal.aborted) return;
      if (data.event !== id) throw Error();
      setResult(data);
      setState("open");
    } catch {
      if (!request.signal.aborted) setState("failed");
    }
  }
  return (
    <section
      className="lab-history-copy"
      aria-label={t("Результат эксперимента", "Experiment result")}
    >
      <div>
        <button aria-expanded={state === "open"} onClick={toggle}>
          {state === "pending"
            ? t("Отменить чтение", "Cancel loading")
            : state === "open"
              ? t("Скрыть показатели", "Hide metrics")
              : t("Показать показатели", "Show metrics")}
        </button>
      </div>
      {state === "failed" && (
        <small role="alert">
          {t(
            "Не удалось подтвердить отчёт или доступ к нему. Обновите историю.",
            "Could not verify the report or access. Refresh history.",
          )}
        </small>
      )}
      {result && <Display data={result} t={t} />}
    </section>
  );
}

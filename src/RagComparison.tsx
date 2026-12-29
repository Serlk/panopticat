import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";

import { Picker } from "./Picker";

export type Proposal = { task: string; digest: string; title: string };
type Trial = {
  historical?: boolean;
  status: "READY" | "RECORDED" | "CANCELLED" | "INTERRUPTED";
  receipt: string;
  created: number;
  candidate: "guarded" | "budget" | "rerank";
  model_digest?: string;
  model_version?: number;
  limit?: number;
  checks?: Record<
    "coverage" | "competition" | "gain" | "retention" | "regressions" | "cost",
    boolean
  >;
  revision: string;
  epoch: number;
  cases: number;
  controls: number;
  k: number;
  snapshot: string;
  methodology: string;
  linked: boolean;
  baseline_bytes: number | null;
  candidate_bytes: number | null;
  archive_version?: number;
  verdict?: "REVIEW_REQUIRED" | "NOT_MET";
  positive_before?: number;
  positive_saved?: number;
  prevented?: number;
  lost_relevant?: number;
};

function TrialCard({ trial: r, t }: { trial: Trial; t: T }) {
  const reasons = {
    coverage: t(
      "Неполный охват или достигнут лимит",
      "Incomplete coverage or result cap reached",
    ),
    competition: t(
      "Мало запросов с выбором файлов",
      "Too few competitive queries",
    ),
    gain: t("Недостаточный рост nDCG", "Insufficient nDCG gain"),
    retention: t("Выпали полезные файлы", "Relevant files displaced"),
    regressions: t("Есть ухудшение метрик", "Ranking regressions"),
    cost: t("Не подтверждён бюджет времени", "Time budget not met"),
  };
  const state = {
    READY: t("Условия зарегистрированы", "Plan registered"),
    CANCELLED: t("Опыт отменён", "Trial cancelled"),
    INTERRUPTED: t("Запуск прерван. Повтора не будет", "Interrupted. No retry"),
    RECORDED:
      r.verdict === "REVIEW_REQUIRED"
        ? t(
            "Критерии выполнены. Требуется независимое ревью",
            "Criteria met. Independent review required",
          )
        : r.verdict === "NOT_MET"
          ? t("Критерии не выполнены", "Criteria not met")
          : t("Результат уже сохранён", "Already recorded"),
  }[r.status];
  return (
    <section
      className="rag-outcome"
      aria-label={t("Протокол Atlas", "Atlas protocol")}
    >
      <strong>
        {r.historical ? t("Исторический опыт · ", "Historical trial · ") : ""}
        {state}
        {r.archive_version ? " · #" + r.archive_version : ""}
      </strong>
      <p>
        {r.candidate === "budget"
          ? t("Лимит контекста", "Context limit") +
            " · " +
            r.baseline_bytes +
            " → " +
            r.candidate_bytes +
            " B"
          : r.candidate === "rerank"
            ? t("Пилот B · до ", "Pilot B · up to ") +
              r.limit +
              t(" фрагментов · модель ", " excerpts · model ") +
              r.model_digest?.slice(0, 10) +
              " v" +
              r.model_version
            : t("Фильтр слабых совпадений", "Weak-match filter")}{" "}
        · K={r.k} · {r.cases} {t("вопросов", "queries")} · ∅ {r.controls}
      </p>
      {r.checks &&
        (Object.keys(reasons) as (keyof typeof reasons)[])
          .filter((key) => r.checks?.[key] === false)
          .map((key) => <p key={key}>{reasons[key]}</p>)}
      {r.positive_before != null && (
        <p>
          {t(
            "Сокращение на вопросах с ответом, байт",
            "Bytes saved on answerable queries",
          )}{" "}
          · {r.positive_saved} / {r.positive_before}
        </p>
      )}
      {r.prevented != null && (
        <p>
          {t("Убрано ложных выдач", "False hits prevented")} · {r.prevented} ·{" "}
          {t("Потери", "Losses")} · {r.lost_relevant}
        </p>
      )}
      <small>
        {new Date(r.created * 1000).toLocaleString(t("ru-RU", "en-GB"))} ·{" "}
        {t("Снимок", "Snapshot")} {r.snapshot.slice(0, 10)} ·{" "}
        {t("Методика", "Method")} {r.methodology.slice(0, 10)} ·{" "}
        {t("Квитанция", "Receipt")} {r.receipt.slice(0, 12)}
        {r.linked ? " · " + t("Связано с ТЗ", "Linked proposal") : ""}
      </small>
    </section>
  );
}

type Arm = {
  scores: {
    precision_at_k: number;
    recall_at_k: number;
    mrr: number;
    ndcg_at_k: number;
  };
  false_hits: number;
  missed_queries: number;
  map_at_k: number;
  measurements: {
    latency_ms: { p50: number | null };
    context_bytes: { mean: number };
  };
  delta?: { mrr: { win: number; tie: number; loss: number } };
  duplicate_positions: number;
  returned_positions: number;
  judged_positions: number;
};
const arms = [
  "current",
  "lexical",
  "vector",
  "hybrid",
  "rrf",
  "expand",
  "guarded",
  "calibrated",
  "budget",
] as const;
type Budget = {
  limit: number;
  outcome:
    "REGRESSION" | "INCONCLUSIVE" | "NO_POSITIVE_SAVING" | "REVIEW_SAMPLE";
  baseline_bytes: number;
  candidate_bytes: number;
  control_before: number;
  control_after: number;
  controls: number;
  lost_paths: number;
  gained_paths: number;
  lost_refs: number;
  worse_queries: number;
  larger: number;
  incomplete: number;
  new_false_hits: number;
  remaining_false_hits: number;
  pack_ms: { p50: number };
};
type Report = {
  trial?: Trial;
  bytes: number;
  budget?: Budget;
  archive?: { version: number; created: number };
  guard?: {
    prevented_false_hits: number;
    lost_relevant: number;
    baseline_answered: number;
    removed_wrong: number;
  };
  calibration: null | {
    controls: number;
    opportunities: number;
    recovered: number;
    added_false_hits: number;
    wrong_expansions: number;
    abstained: number;
    score_ms: number;
  };
  snapshot: string;
  revision: string;
  epoch: number;
  units: number;
  encoded: number;
  fts: boolean;
  cases: number;
  controls: number;
  positives: number;
  k: number;
  capped: number;
  batch_ms: number;
  total_ms: number;
  arms: Record<(typeof arms)[number], Arm>;
};

type Shadow = {
  trial?: Trial;
  archive?: Report["archive"];
  positives: number;
  coverage?: {
    competitive: number;
    complete: number;
    lost_refs: number;
    recovered_refs: number;
  };
  overhead_ms?: { p95: number | null; samples: number };
  prediction_thread_cpu_ms: { p50: number | null };
  protocol: "launcher-head-rerank-v1";
  model_digest: string;
  revision: string;
  epoch: number;
  k: number;
  cases: number;
  controls: number;
  false_hits: number;
  empty: number;
  capped: number;
  limited: number;
  multiple_files: number;
  changed: number;
  baseline: Pick<Arm, "scores" | "map_at_k">;
  candidate: Pick<Arm, "scores" | "map_at_k">;
  delta: { ndcg_at_k: { win: number; tie: number; loss: number } };
  search_ms: { p50: number };
  prediction_ms: { p50: number | null };
};

function ShadowResult({ data, t }: { data: Shadow; t: T }) {
  const d = data.delta.ndcg_at_k;
  return (
    <section
      className="rag-outcome"
      aria-label={t("Проверка ранжирования", "Reranking evaluation")}
    >
      <strong>
        {t("Сравнение порядка файлов", "File ranking comparison")} · K={data.k}
      </strong>
      {data.archive && (
        <p>
          {t("Архив", "Archive")} #{data.archive.version} ·{" "}
          {new Date(data.archive.created * 1000).toLocaleString(
            t("ru-RU", "en-GB"),
          )}
        </p>
      )}
      {data.trial && <TrialCard trial={data.trial} t={t} />}
      <p>
        {t("Ревизия", "Revision")} <code>{data.revision.slice(0, 9)}</code> ·{" "}
        {t("Модель", "Model")} <code>{data.model_digest.slice(0, 10)}</code>
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[t("Порядок", "Order"), "nDCG", "MRR", "P@K", "R@K", "MAP"].map(
                (x) => (
                  <th key={x}>{x}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {(["baseline", "candidate"] as const).map((key) => {
              const arm = data[key],
                s = arm.scores;
              return (
                <tr key={key}>
                  <td>
                    {key === "baseline"
                      ? t("Поиск по Git", "Git search")
                      : t("После модели", "Reranked")}
                  </td>
                  {[
                    s.ndcg_at_k,
                    s.mrr,
                    s.precision_at_k,
                    s.recall_at_k,
                    arm.map_at_k,
                  ].map((x, i) => (
                    <td key={i}>{x.toFixed(3)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        nDCG · {t("лучше / равно / хуже", "wins / ties / losses")} {d.win} /{" "}
        {d.tie} / {d.loss}
      </p>
      <p>
        {t("Запросов с несколькими файлами", "Queries with multiple files")}{" "}
        {data.multiple_files} / {data.cases} ·{" "}
        {t("Изменился порядок", "Order changed")} {data.changed} ·{" "}
        {t("Пустых выдач", "Empty results")} {data.empty}
      </p>
      {data.controls > 0 && (
        <p>
          {t("Ложные выдачи для обоих вариантов", "False hits in both arms")}{" "}
          {data.false_hits} / {data.controls}
        </p>
      )}
      <p>
        {t(
          "Поиск и пересортировка, медианы в мс",
          "Search and reranking medians in ms",
        )}{" "}
        · {data.search_ms.p50.toFixed(1)} /{" "}
        {data.prediction_ms.p50?.toFixed(1) ?? "—"}
      </p>
      {data.coverage && (
        <>
          <p>
            {t("Найдены все эталонные файлы", "Complete reference coverage")} ·{" "}
            {data.coverage.complete} / {data.positives} ·{" "}
            {t("Есть выбор файлов", "Competitive queries")} ·{" "}
            {data.coverage.competitive}
          </p>
          <p>
            {t(
              "Полезные файлы в первых K · добавлено / потеряно",
              "Relevant files in top K · gained / lost",
            )}{" "}
            · {data.coverage.recovered_refs} / {data.coverage.lost_refs}
          </p>
        </>
      )}
      {data.overhead_ms && (
        <p>
          {t("Дополнительное время, p95 (мс)", "Incremental time, p95 (ms)")} ·{" "}
          {data.overhead_ms.p95?.toFixed(1) ?? "—"} · n=
          {data.overhead_ms.samples} ·{" "}
          {t(
            "CPU потока прогноза, медиана (мс)",
            "Prediction thread CPU median (ms)",
          )}{" "}
          · {data.prediction_thread_cpu_ms.p50?.toFixed(1) ?? "—"}
        </p>
      )}
      {!!(data.capped || data.limited) && (
        <p>
          {t(
            "Достигнут лимит выдачи / ограничен охват файлов",
            "Result limit reached / limited file coverage",
          )}{" "}
          {data.capped} / {data.limited}
        </p>
      )}
      <small>
        {t(
          "Метрики используют только вопросы с ответом. Повторный путь занимает позицию без дополнительного балла. Модель меняет только порядок уже найденных результатов. Настройки поиска сохранены.",
          "Metrics use answerable queries only. Repeated paths occupy a slot with no extra credit. Only existing results were reordered. Live settings are unchanged.",
        )}
      </small>
      <details>
        <summary>
          {t("Отчёт без запросов и путей", "Report without queries or paths")}
        </summary>
        <textarea
          readOnly
          rows={8}
          value={JSON.stringify(data, null, 2)}
          aria-label={t("Отчёт ранжирования", "Reranking report")}
        />
      </details>
    </section>
  );
}

function BudgetResult({ b, base, t }: { b: Budget; base: number; t: T }) {
  const summary = {
    REGRESSION: t("Есть ухудшение", "Regression detected"),
    INCONCLUSIVE: t("Недостаточно подтверждений", "Inconclusive"),
    NO_POSITIVE_SAVING: t(
      "Размер ответов не сократился",
      "No reduction on answerable queries",
    ),
    REVIEW_SAMPLE: t(
      "Выборка прошла проверку. Требуется ревью",
      "Sample passed. Review required",
    ),
  };
  return (
    <section aria-label={t("Сравнение бюджетов", "Budget comparison")}>
      <strong>
        {t("Лимит", "Limit")} {base} → {b.limit} {t("байт", "bytes")} ·{" "}
        {summary[b.outcome]}
      </strong>
      <p>
        {t("Объём ссылок за весь опыт", "Total reference bytes")}{" "}
        {b.baseline_bytes} → {b.candidate_bytes} {t("байт", "B")} ·{" "}
        {t("из них на вопросы без ответа", "of which on controls")}{" "}
        {b.controls ? b.control_before + " → " + b.control_after : "—"}
      </p>
      <p>
        {t(
          "Потеряно / добавлено нужных файлов",
          "Relevant files lost / gained",
        )}{" "}
        {b.lost_paths} / {b.gained_paths} ·{" "}
        {t("Потеряно ссылок на эти файлы", "References lost on relevant files")}{" "}
        {b.lost_refs}
      </p>
      <p>
        {t("Вопросов с ухудшением оценок", "Queries with lower scores")}{" "}
        {b.worse_queries} · {t("с ростом объёма", "with larger results")}{" "}
        {b.larger} · {t("с неполным покрытием", "with incomplete coverage")}{" "}
        {b.incomplete}
      </p>
      <p>
        {t("Ложные выдачи, всего / новых", "False hits, total / new")}{" "}
        {b.controls
          ? b.remaining_false_hits + " / " + b.new_false_hits
          : t("добавьте вопрос с ∅", "add a ∅ control")}{" "}
        · {t("Только повторная упаковка", "Repacking alone")} p50{" "}
        {b.pack_ms.p50.toFixed(3)} {t("мс", "ms")}
      </p>
      <small>
        {t(
          "Измерены ссылки на файлы. Экономия токенов и полнота ответа не проверялись. Рабочий лимит не меняется.",
          "This measures file references only. Token savings and answer completeness were not tested. The live limit is unchanged.",
        )}
      </small>
    </section>
  );
}

export function RagComparison({
  proposals = [],
  project,
  revision,
  reranker,
  epoch,
  csrf,
  t,
}: {
  proposals?: Proposal[];
  project: string;
  revision: string;
  reranker?: string | null;
  epoch?: number;
  csrf: string;
  t: T;
}) {
  const [shadow, setShadow] = useState<Shadow>();
  const [testingRank, setTestingRank] = useState(false);
  const [rankPlan, setRankPlan] = useState(false);
  const [save, setSave] = useState(false);
  const [budget, setBudget] = useState("");
  const validBudget =
    budget === "" ||
    (/^[0-9]+$/.test(budget) &&
      Number(budget) >= 128 &&
      Number(budget) <= 2400);
  const [calibration, setCalibration] = useState("");
  const [versions, setVersions] = useState<number[]>();
  const [archiveError, setArchiveError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [independent, setIndependent] = useState(false);
  const [trial, setTrial] = useState<Trial>();
  const [proposal, setProposal] = useState("");
  const linked = proposals.find((p) => p.digest === proposal);
  const [values, setValues] = useState("");
  const [consent, setConsent] = useState(false);
  const [report, setReport] = useState<Report>();
  const [failed, setFailed] = useState(false);
  const [running, setBusy] = useState(false);
  const busy = running || loading;
  const locked = busy || trial?.status === "READY";
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const names = {
    budget: t("Atlas · другой лимит", "Atlas · test limit"),
    guarded: t("Atlas · фильтр слабых совпадений", "Atlas · weak-match filter"),
    calibrated: t("Atlas + проверка отрыва", "Atlas + margin test"),
    expand: t("Atlas + 1 при пустой выдаче", "Atlas + 1 if empty"),
    current: t("Atlas · базовый", "Atlas · baseline"),
    lexical: t("Лексический", "Lexical"),
    vector: t("Векторы", "Vectors"),
    hybrid: t("Гибридный без отбора", "Hybrid, unpacked"),
    rrf: t("RRF + отбор", "RRF + packing"),
  };
  const base = "index/" + encodeURIComponent(project);
  function reset() {
    setTrial(undefined);
    setIndependent(false);
    setProposal("");
    setConsent(false);
    setRankPlan(false);
    setSave(false);
    setFailed(false);
    setReport(undefined);
    setShadow(undefined);
  }
  async function history(version = 0) {
    if (locked) return;
    const c = new AbortController();
    controller.current = c;
    setLoading(true);
    reset();
    setArchiveError(false);
    try {
      const result = await api<{
        versions: number[];
        report: Report | Shadow | null;
      }>(base + "/reports?version=" + version, undefined, "", c.signal);
      if (!c.signal.aborted) {
        setVersions(result.versions);
        if (result.report && "model_digest" in result.report)
          setShadow(result.report);
        else setReport(result.report ?? undefined);
      }
    } catch {
      if (!c.signal.aborted) {
        setVersions(undefined);
        setArchiveError(true);
      }
    } finally {
      if (controller.current === c) setLoading(false);
    }
  }
  async function run(
    testRank = false,
    action?: "register" | "run" | "cancel" | "recover",
  ) {
    if (
      action &&
      (!independent ||
        !save ||
        (action !== "cancel" && proposal && !linked) ||
        calibration.trim() ||
        Number(budget) === 2400 ||
        (action !== "register" &&
          action !== "recover" &&
          trial?.status !== "READY"))
    )
      return;
    const model = action === "cancel" ? trial?.model_digest : reranker;
    if (
      testRank &&
      (!model || (save && !action) || budget || calibration.trim())
    )
      return;
    setTestingRank(testRank);
    if (!validBudget || !consent || busy || epoch === undefined) return;
    if (!action) setTrial(undefined);
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setArchiveError(false);
    setFailed(false);
    setReport(undefined);
    setShadow(undefined);
    try {
      const cases = values
        .trim()
        .split("\n")
        .map((line) => {
          const [query, ...paths] = line.split("|").map((x) => x.trim());
          if (
            !query ||
            !paths.length ||
            paths.some((p) => !p) ||
            new Set(paths).size !== paths.length
          )
            throw Error();
          if (paths.length === 1 && paths[0] === "∅")
            return { query, no_answer: true, relevance: {} };
          return {
            query,
            relevance: Object.fromEntries(paths.map((path) => [path, 1])),
          };
        });
      if (cases.filter((c) => !c.no_answer).length < 2 || cases.length > 8)
        throw Error();
      const controls = calibration
        .split("\n")
        .map((q) => q.trim())
        .filter(Boolean);
      if (
        controls.length &&
        (controls.length < 9 ||
          controls.length > 19 ||
          !cases.some((c) => c.no_answer))
      )
        throw Error();
      const result = await api<
        Report | Shadow | { trial: Trial; revision: string; epoch: number }
      >(
        base + "/compare",
        {
          cases,
          revision,
          epoch,
          k: 5,
          calibration: controls,
          ...(budget ? { context_budget: Number(budget) } : {}),
          ...(testRank ? { rerank_digest: model } : {}),
          ...(action
            ? {
                trial: {
                  action,
                  independent,
                  ...(linked
                    ? { proposal: { task: linked.task, digest: linked.digest } }
                    : {}),
                  ...(action === "run" || action === "cancel"
                    ? { receipt: trial?.receipt }
                    : {}),
                },
              }
            : {}),
          archive: save,
          confirmed: consent,
          owner_judgments: consent,
        },
        csrf,
        c.signal,
      );
      if (
        !c.signal.aborted &&
        result.revision === revision &&
        result.epoch === epoch
      ) {
        if (
          action &&
          !("protocol" in result) &&
          !("arms" in result) &&
          result.trial
        ) {
          setTrial(result.trial);
          setRankPlan(result.trial.candidate === "rerank");
          if (result.trial.status !== "READY") {
            setConsent(false);
            setIndependent(false);
            setRankPlan(false);
            setSave(false);
          }
          return;
        }
        if (
          "protocol" in result &&
          result.protocol === "launcher-head-rerank-v1"
        ) {
          if (!testRank || result.model_digest !== reranker) throw Error();
          setShadow(result);
        } else {
          if (testRank || !("arms" in result)) throw Error();
          setReport(result);
        }
        setTrial(undefined);
        setIndependent(false);
        setVersions(undefined);
        setRankPlan(false);
        setSave(false);
        setConsent(false);
      }
    } catch {
      if (!c.signal.aborted) setFailed(true);
    } finally {
      if (controller.current === c) setBusy(false);
    }
  }
  return (
    <details className="rag-compare">
      <summary>{t("Сравнение поиска", "Search comparison")} · Atlas</summary>
      <div className="row wrap">
        <button type="button" disabled={locked} onClick={() => void history()}>
          {t("История сравнений", "Comparison history")}
        </button>
        {versions?.length === 0 && (
          <small>{t("Сохранённых отчётов нет", "No saved reports")}</small>
        )}
        {versions && versions.length > 0 && (
          <label>
            {t("Последние версии", "Recent versions")}{" "}
            <select
              disabled={locked}
              value={report?.archive?.version ?? shadow?.archive?.version ?? ""}
              onChange={(ev) => void history(Number(ev.target.value))}
            >
              <option value="" disabled>
                —
              </option>
              {versions.map((v) => (
                <option key={v} value={v}>
                  #{v}
                </option>
              ))}
            </select>
          </label>
        )}
        {loading && (
          <small role="status">{t("Загружаю отчёт…", "Loading report…")}</small>
        )}
        {archiveError && (
          <small role="alert">
            {t(
              "Архив недоступен. Проверьте права и целостность отчёта.",
              "Archive unavailable. Check access and report integrity.",
            )}
          </small>
        )}
      </div>
      {epoch === undefined ? (
        <p>
          {t(
            "Для нового сравнения нужен готовый индекс в пределах лимита.",
            "A new comparison requires a ready index within the size limit.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "2–8 строк. Укажите вопрос и один или несколько подходящих файлов из Git через |. Минимум два вопроса с ответами. Для заведомо отсутствующего ответа укажите ∅ вместо пути. Стратегии Atlas используют один пакет NPU. Пилот B обрабатывает вопросы по очереди. Индекс и настройки не изменятся.",
              "2–8 lines. Separate each question and one or more relevant Git files with |. At least two questions need answers. Use ∅ instead of a path for known unanswerable controls. Atlas strategies share one NPU batch. Pilot B processes queries individually. No index or policy changes.",
            )}
          </p>
          <textarea
            aria-label={t(
              "Контрольные запросы Atlas",
              "Atlas evaluation queries",
            )}
            rows={4}
            disabled={locked}
            value={values}
            maxLength={4000}
            placeholder={t(
              "вопрос | путь | ещё один путь",
              "question | path | another path",
            )}
            onChange={(ev) => {
              setValues(ev.target.value);
              reset();
            }}
          />
          <details>
            <summary>
              {t(
                "Дополнительно · проверка пустой выдачи",
                "Optional · test empty results",
              )}
              {calibration.trim()
                ? " · " + calibration.split("\n").filter((x) => x.trim()).length
                : ""}
            </summary>
            <p>
              {t(
                "Для проверки пустой выдачи введите 9–19 других вопросов, на которые точно нет ответа. По одному на строку, без путей. В основной выборке оставьте хотя бы один отдельный вопрос с ∅.",
                "To test empty results add 9–19 other unanswerable questions, one per line without paths. Keep at least one separate ∅ question in the main sample.",
              )}
            </p>
            <textarea
              rows={3}
              disabled={locked}
              aria-label={t("Вопросы для калибровки", "Calibration questions")}
              value={calibration}
              maxLength={4560}
              onChange={(ev) => {
                setCalibration(ev.target.value);
                reset();
              }}
            />
          </details>
          <label className="row wrap">
            {t(
              "Второй лимит, байт (необязательно)",
              "Second limit, bytes (optional)",
            )}
            <input
              value={budget}
              inputMode="numeric"
              placeholder="128–2400"
              maxLength={4}
              size={8}
              aria-invalid={!validBudget}
              disabled={locked}
              onChange={(ev) => {
                setBudget(ev.target.value);
                reset();
              }}
            />
          </label>
          {budget && (
            <small role={validBudget ? undefined : "alert"}>
              {validBudget
                ? t(
                    "Сравним с 2400 байт на тех же результатах. Для контроля добавьте вопрос без ответа с ∅.",
                    "Repack the same results against 2400 bytes. Include a ∅ control.",
                  )
                : t(
                    "Укажите целое число от 128 до 2400 или очистите поле.",
                    "Enter 128 to 2400 whole bytes or clear the field.",
                  )}
            </small>
          )}
          <label className="row">
            <input
              type="checkbox"
              checked={save}
              disabled={locked}
              onChange={(ev) => {
                setRankPlan(false);
                setSave(ev.target.checked);
                setProposal("");
                setIndependent(false);
                setTrial(undefined);
              }}
            />
            {t(
              "Сохранить сводку в Lab без вопросов и путей (недоступно в связанных worktree)",
              "Save summary in Lab without questions or paths (unavailable in linked worktrees)",
            )}
          </label>
          <label className="row">
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(ev) => setConsent(ev.target.checked)}
            />
            {t(
              "Разметку сделал я. Подтверждаю право на локальную оценку без обучения.",
              "I labeled these examples and authorize local evaluation only, without training.",
            )}
          </label>
          {save && (
            <details className="rag-outcome">
              <summary>
                {t(
                  "Зарегистрировать условия до измерения",
                  "Register criteria before measurement",
                )}
              </summary>
              {(reranker || rankPlan) && (
                <label className="row">
                  <input
                    type="checkbox"
                    checked={rankPlan}
                    disabled={
                      busy ||
                      trial?.status === "READY" ||
                      !!budget ||
                      !!calibration.trim()
                    }
                    onChange={(ev) => {
                      setRankPlan(ev.target.checked);
                      setIndependent(false);
                      setTrial(undefined);
                    }}
                  />
                  {t(
                    "Пилот B · сравнить с поиском по Git",
                    "Pilot B · compare with Git search",
                  )}
                </label>
              )}
              <p>
                {rankPlan
                  ? t(
                      "Добавьте 5–7 вопросов с ответом и хотя бы один с ∅. На каждом вопросе сравним один набор до 20 фрагментов. В быстром поиске лимит 8. Для ревью нужны полный охват, выбор между файлами хотя бы дважды, рост среднего nDCG@5 на 0,05 или больше, минимум две победы и отсутствие потерь. Дополнительное время p95 до 100 мс. При таком объёме p95 равен максимуму.",
                      "Use 5–7 answerable queries and at least one ∅. Both orders share up to 20 excerpts per query. Quick search requests 8. Review requires full coverage, at least two competitive cases, mean nDCG@5 gain of 0.05 or more, at least two wins and no regressions. Incremental p95 must be at most 100 ms. At this sample size p95 is the maximum.",
                    )
                  : budget
                    ? t(
                        "Сравним с 2400 байт. Нужно сократить объём на вопросах с ответом минимум на 10% без потери ссылок, роста отдельных ответов или ухудшения ранжирования. Нужны полное покрытие и пустая выдача на контроле.",
                        "Compare with 2400 bytes. Require at least 10% less context on answerable queries, no lost references, larger responses or ranking regressions, full coverage and empty controls.",
                      )
                    : t(
                        "Проверим фильтр слабых совпадений. Он должен убрать хотя бы одну ложную выдачу, сохранить все полезные ответы и не ухудшить ранжирование. Нужен хотя бы один полезный ответ Atlas.",
                        "Check the weak-match filter. It must prevent a false hit without losing a relevant answer or degrading ranking. Atlas must have at least one relevant answer.",
                      )}
              </p>
              <p>
                {t(
                  "Добавьте вопрос с ∅. Калибровку оставьте пустой. Используйте свежие вопросы, включая все контрольные. Отзыв, завершение или сбой после старта исключают повторную регистрацию этих вопросов. Настройки поиска сохраняются.",
                  "Include an ∅ control and leave calibration empty. Each question, including controls, can be registered only once. Withdrawal, completion or interruption consumes the trial. Search settings stay unchanged.",
                )}
              </p>
              {(proposal || proposals.length > 0) && (
                <Picker
                  t={t}
                  label={t("Предложение советника", "Advisor proposal")}
                  disabled={busy || trial?.status === "READY"}
                  options={[
                    {
                      value: "",
                      label: t("Без привязки к ТЗ", "Standalone trial"),
                    },
                    ...proposals.map((p) => ({
                      value: p.digest,
                      label: p.title,
                      detail: p.task.slice(0, 10),
                    })),
                  ]}
                  value={proposal}
                  onChange={(v) => {
                    setProposal(v);
                    setIndependent(false);
                    setTrial(undefined);
                  }}
                />
              )}
              {proposal && !linked && (
                <p role="alert">
                  {t(
                    "ТЗ больше недоступно. Отзовите план или обновите выбор.",
                    "Proposal unavailable. Withdraw the plan or refresh the selection.",
                  )}
                </p>
              )}
              <label className="row">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={independent}
                  onChange={(ev) => setIndependent(ev.target.checked)}
                />
                {t(
                  "Разметка независима. Вопросы не использовались для подбора настроек. Согласен сохранить закрытые отпечатки вопросов и выборки.",
                  "Independent labels. Questions were not used for tuning. Store private keyed fingerprints of the questions and sample.",
                )}
              </label>
              {!trial && (
                <button
                  type="button"
                  disabled={
                    !validBudget ||
                    (rankPlan &&
                      (!reranker ||
                        !!budget ||
                        values
                          .trim()
                          .split("\n")
                          .filter(
                            (line) =>
                              line.includes("|") && !/\|\s*∅\s*$/.test(line),
                          ).length < 5)) ||
                    Number(budget) === 2400 ||
                    !!calibration.trim() ||
                    !consent ||
                    !independent ||
                    !values.trim() ||
                    !/\|\s*∅\s*$/m.test(values) ||
                    (!!proposal && !linked) ||
                    busy
                  }
                  onClick={() => void run(rankPlan, "register")}
                >
                  {t("Зафиксировать без запуска", "Register without running")}
                </button>
              )}
              {!trial && !budget && !calibration.trim() && (
                <button
                  type="button"
                  disabled={busy || !values.trim() || !consent || !independent}
                  onClick={() => void run(false, "recover")}
                >
                  {t(
                    "Восстановить квитанцию пилота B",
                    "Recover Pilot B receipt",
                  )}
                </button>
              )}
              {trial?.status === "READY" && (
                <p>
                  {t(
                    "Чтобы изменить условия, сначала отзовите план. После закрытия формы введите прежние строки в том же порядке и восстановите квитанцию.",
                    "Withdraw before editing. After closing the form, re-enter the original rows in order and recover the receipt.",
                  )}
                </p>
              )}
              {trial?.status === "READY" &&
                rankPlan &&
                trial.model_digest !== reranker && (
                  <p role="alert">
                    {t(
                      "Исходная модель недоступна. Можно отозвать план.",
                      "Original model unavailable. Withdrawal is still possible.",
                    )}
                  </p>
                )}
              {trial?.status === "READY" && (
                <div className="row wrap">
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !independent ||
                      !consent ||
                      (rankPlan &&
                        (trial.model_digest !== reranker ||
                          trial.linked !== !!linked)) ||
                      (!!proposal && !linked)
                    }
                    onClick={() => void run(rankPlan, "run")}
                  >
                    {t("Запустить по квитанции", "Run registered trial")}
                  </button>
                  <button
                    type="button"
                    disabled={busy || !independent || !consent}
                    onClick={() => void run(rankPlan, "cancel")}
                  >
                    {t("Отозвать план", "Withdraw plan")}
                  </button>
                </div>
              )}
            </details>
          )}
          {trial && <TrialCard trial={trial} t={t} />}
          <div className="row wrap">
            <button
              type="button"
              disabled={
                rankPlan ||
                independent ||
                trial?.status === "READY" ||
                !validBudget ||
                !consent ||
                !values.trim() ||
                busy
              }
              onClick={() => void run()}
            >
              {t("Сравнить стратегии", "Compare strategies")}
            </button>
            {running && (
              <>
                <small role="status">
                  {t(
                    "Проверяю снимок и выдачу…",
                    "Checking snapshot and rankings…",
                  )}
                </small>
                <button
                  type="button"
                  onClick={() => controller.current?.abort()}
                >
                  {t("Отмена", "Cancel")}
                </button>
              </>
            )}
          </div>
          <details>
            <summary>
              {t("Пилот B · ранжирование файлов", "Pilot B · file reranking")}
            </summary>
            {reranker ? (
              <>
                <p>
                  {t(
                    "Используем строки выше для локального поиска по Git. До 20 фрагментов на запрос, отдельная обработка каждого вопроса на NPU. Оставьте калибровку и второй лимит пустыми, для разовой проверки отключите архив. Для опыта с сохранением выберите пилот B в регистрации условий. Перечни и подсчёты не поддерживаются.",
                    "Use the lines above for local Git search. Up to 20 excerpts per query, one NPU run per question. Leave calibration and the second budget empty and turn off archiving for a single check. To save a trial select Pilot B in the registration form. Lists and counts are unsupported.",
                  )}
                </p>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !values.trim() ||
                    !consent ||
                    !!budget ||
                    !!calibration.trim() ||
                    save
                  }
                  onClick={() => void run(true)}
                >
                  {t("Проверить ранжирование", "Test reranking")} ·{" "}
                  {reranker.slice(0, 10)}
                </button>
              </>
            ) : (
              <p>
                {t(
                  "Нет совместимой активной модели для этой ревизии. Требуется подписанная модель из лаборатории с семью признаками поиска.",
                  "No matching active model for this revision. A signed seven-feature search model from the Lab is required.",
                )}
              </p>
            )}
          </details>
          {failed && testingRank && (
            <p role="alert">
              {t(
                "Опыт недоступен. Проверьте допуск модели, ревизию, запросы и доступность NPU и CPU. Обновите снимок.",
                "Evaluation unavailable. Check model eligibility, revision, queries and NPU/CPU availability. Refresh the snapshot.",
              )}
            </p>
          )}
          {failed && !testingRank && (
            <p role="alert">
              {t(
                "Проверьте вопросы, пути, версию индекса и доступность NPU. Для нового опыта нужны вопросы вне зарегистрированных выборок. Для восстановления квитанции повторите регистрацию с теми же данными.",
                "Check queries, paths, index version and NPU availability. Use fresh questions for new trials. To recover a receipt, register the original inputs again.",
              )}
            </p>
          )}
        </>
      )}
      {shadow && <ShadowResult data={shadow} t={t} />}
      {report && (
        <>
          <p>
            {report.archive && (
              <b>
                {t("Архив", "Archive")} #{report.archive.version} ·{" "}
                {new Date(report.archive.created * 1000).toLocaleString(
                  t("ru-RU", "en-GB"),
                )}{" "}
                ·{" "}
              </b>
            )}
            {(report.revision !== revision || report.epoch !== epoch) && (
              <strong>{t("Другой снимок", "Different snapshot")} · </strong>
            )}
            <code>
              {report.revision.slice(0, 9)} · {report.snapshot.slice(0, 10)}
            </code>{" "}
            · {report.fts ? "FTS5" : "JSON"} · {t("Векторы", "Vectors")}{" "}
            {report.encoded}/{report.units} · {t("Вопросов", "Queries")}{" "}
            {report.cases} · K={report.k}
          </p>
          {report.trial && <TrialCard trial={report.trial} t={t} />}
          {report.guard && (
            <div className="rag-outcome">
              <b>{t("Фильтр слабых совпадений", "Weak-match filter")}</b>
              <p>
                {t("Ложных выдач убрано", "False hits prevented")} ·{" "}
                {report.controls
                  ? report.guard.prevented_false_hits + " / " + report.controls
                  : "—"}{" "}
                · {t("Нужных выдач потеряно", "Relevant results lost")} ·{" "}
                {report.guard.baseline_answered
                  ? report.guard.lost_relevant +
                    " / " +
                    report.guard.baseline_answered
                  : "—"}{" "}
                · {t("Убрано неверных подсказок", "Wrong guesses removed")} ·{" "}
                {report.guard.removed_wrong}
              </p>
              <small>
                {t(
                  "Проверяем выдачу с единственным совпавшим словом, без опоры на имя или сильное векторное совпадение. Сравнение оценивает ссылки на файлы. Оно не проверяет текст ответов Strata.",
                  "Tests results supported by only one word without a name match or strong vector similarity. Compares file references only. It does not evaluate Strata answers.",
                )}
              </small>
            </div>
          )}
          {report.calibration && (
            <div className="rag-outcome">
              <b>
                {t("Пустых выдач", "Empty results")} ·{" "}
                {report.calibration.opportunities}
              </b>
              <p>
                {t("Найден нужный файл", "Recovered")} ·{" "}
                {report.calibration.recovered} ·{" "}
                {t("Лишние выдачи на ∅", "Added hits on ∅")} ·{" "}
                {report.calibration.added_false_hits} ·{" "}
                {t("Ошибочные ссылки", "Wrong files")} ·{" "}
                {report.calibration.wrong_expansions} ·{" "}
                {t("Без подсказки", "Abstained")} ·{" "}
                {report.calibration.abstained}
              </p>
              <small>
                {t("Калибровочных вопросов", "Calibration questions")} ·{" "}
                {report.calibration.controls} ·{" "}
                {t("Расчёт порога", "Threshold scoring")} ·{" "}
                {report.calibration.score_ms.toFixed(2)} {t("мс", "ms")}.{" "}
                {t(
                  "Порог по рангу применим лишь при сопоставимых отрицательных примерах. Он не оценивает вероятность верного ответа.",
                  "The rank bound requires exchangeable negative examples. It does not estimate answer correctness.",
                )}
              </small>
            </div>
          )}
          {report.budget && (
            <BudgetResult b={report.budget} base={report.bytes} t={t} />
          )}
          <div className="scroll">
            <table aria-label={t("Метрики Atlas", "Atlas metrics")}>
              <thead>
                <tr>
                  {[
                    t("Стратегия", "Strategy"),
                    "MRR",
                    t("Пропуски", "Misses"),
                    t("Ложные выдачи", "False hits"),
                    "P@K",
                    "R@K",
                    "nDCG",
                    "MAP",
                    t("Лучше / равно / хуже", "Wins / ties / losses"),
                    t("р50, мс", "p50, ms"),
                    t("Байты", "Bytes"),
                    t("Повторы", "Repeats"),
                    t("Размечено", "Judged"),
                  ].map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {arms.map((name) => {
                  if (!report.arms[name]) return null;
                  const a = report.arms[name],
                    d = a.delta?.mrr;
                  return (
                    <tr key={name}>
                      <td>{names[name]}</td>
                      <td>{a.scores.mrr.toFixed(3)}</td>
                      <td>
                        {a.missed_queries} / {report.positives}
                      </td>
                      <td>
                        {report.controls
                          ? a.false_hits + " / " + report.controls
                          : "—"}
                      </td>
                      <td>{a.scores.precision_at_k.toFixed(3)}</td>
                      <td>{a.scores.recall_at_k.toFixed(3)}</td>
                      <td>{a.scores.ndcg_at_k.toFixed(3)}</td>
                      <td>{a.map_at_k.toFixed(3)}</td>
                      <td>{d ? [d.win, d.tie, d.loss].join(" / ") : "—"}</td>
                      <td>
                        {a.measurements.latency_ms.p50?.toFixed(2) ?? "—"}
                      </td>
                      <td>{Math.round(a.measurements.context_bytes.mean)}</td>
                      <td>{a.duplicate_positions}</td>
                      <td>
                        {a.judged_positions} / {a.returned_positions}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            {t("Общий пакет с ожиданием", "Shared batch incl. queue")} ·{" "}
            {Math.round(report.batch_ms)} {t("мс", "ms")} ·{" "}
            {t("Весь опыт", "Total experiment")} · {Math.round(report.total_ms)}{" "}
            {t("мс", "ms")}
          </p>
          <small>
            {t(
              "Для вопросов без ответа отдельно считаются ложные выдачи. Остальные метрики относятся к вопросам с ответом. p50 учитывает только поиск и отбор. Победы считаются по первому релевантному файлу относительно Atlas. Повторный путь занимает место без дополнительного балла. Неразмеченные пути считаются нерелевантными.",
              "Negative controls only count toward false hits. Other metrics cover answerable queries. p50 covers retrieval and selection only. Wins compare reciprocal rank against Atlas. A repeated path costs a slot with no extra credit. Unjudged paths count as irrelevant.",
            )}
          </small>
          {!!report.capped && (
            <p>
              {t("Достигнут предел кандидатов", "Candidate cap reached")} ·{" "}
              {report.capped}
            </p>
          )}
          <details>
            <summary>
              {t(
                "Отчёт без запросов и путей",
                "Report without queries or paths",
              )}
            </summary>
            <textarea
              readOnly
              rows={8}
              value={JSON.stringify(report, null, 2)}
              aria-label={t("Отчёт Atlas", "Atlas report")}
            />
          </details>
        </>
      )}
    </details>
  );
}

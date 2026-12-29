import { useState } from "react";
import { type Data, type T } from "./api";
import { RagReference, ReferenceArchive } from "./RagReference";
import "./ragAdvisor.css";

type Sample = {
  surface: string;
  family: string;
  n: number;
  ms: number;
  empty: number;
  insufficient: number | null;
  repeats: number | null;
  peak: number | null;
  npu: number;
  busy: number;
  cached: number;
  limited: number | null;
};
type Spec = Record<
  | "title"
  | "hypothesis"
  | "process"
  | "implementation"
  | "acceptance"
  | "rollback",
  string
>;
type CacheReplay = {
  reference?: string;
  model: string;
  version: string;
  corpus: string;
  revision: string;
  runs: {
    backend: "CPU TEXT" | "NPU";
    timing_pairs: number;
    qualified_pairs: number;
    warm_hits: number;
    warm_requests: number;
    short_hits: number;
    peak_bound_bytes: number;
    decision: "KEEP_CAPACITY";
    sha256: string;
  }[];
};
export type Advisor = {
  reference_set?: string;
  cache_replay?: CacheReplay | null;
  until: number;
  state: string;
  minimum: number;
  used: number;
  max: number;
  meter_error: boolean;
  rows: (Sample & { project: string; local: number })[];
  reports: {
    project: string;
    sample: Sample;
    spec: Spec | null;
    proposal?: string | null;
    trial_proposal?: string | null;
    status: string;
    task: string;
    at: number;
    tokens: number | null;
    attempts?: number | null;
    complete_attempts?: number | null;
  }[];
};
const names: Record<string, [string, string]> = {
  count: ["Подсчёт", "Counts"],
  list: ["Перечни", "Lists"],
  dependencies: ["Зависимости", "Dependencies"],
  debug: ["Диагностика", "Debugging"],
  tests: ["Проверки", "Testing"],
  performance: ["Производительность", "Performance"],
  values: ["Значения", "Values"],
  architecture: ["Архитектура", "Architecture"],
  location: ["Где находится", "Location"],
  symbol: ["Символы", "Symbols"],
  impact: ["Обратные связи", "Impact"],
  skills: ["Навыки", "Skills"],
  decisions: ["Решения", "Decisions"],
  similar_tasks: ["Похожие задачи", "Similar tasks"],
  similar_issues: ["Похожие проблемы", "Similar issues"],
  related: ["Связанные записи", "Related"],
  anchors: ["Подсказки чата", "Chat hints"],
  context: ["Контекст", "Context"],
  lookup: ["Другие вопросы", "Other queries"],
  legacy: ["Исторические этапы MCP", "Historical MCP stages"],
  panel: ["Панель", "Panel"],
  launcher: ["Clipling", "Clipling"],
  chat: ["Чат", "Chat"],
  mcp: ["MCP", "MCP"],
  worker: ["Агенты", "Workers"],
  map: ["Карта · готовые результаты", "Map · completed results"],
  OBSERVING: ["Сбор статистики", "Observing"],
  OFF: ["Codex выключен", "Codex off"],
  RESTRICTED: ["Нет допустимого запуска", "Not eligible"],
  COOLDOWN: ["Пауза 24 ч", "24 h cooldown"],
  BUSY: ["Очередь занята", "Queue busy"],
  LIMIT: ["Лимит пилота", "Pilot limit"],
  PAUSED: ["Приостановлено", "Paused"],
  ERROR: ["Ошибка проверки", "Check failed"],
  QUEUED: ["В очереди", "Queued"],
  RUNNING: ["В работе", "Running"],
  FAILED: ["Ошибка", "Failed"],
  COMPLETED: ["Готово", "Ready"],
  CANCELLED: ["Отменено", "Cancelled"],
  hypothesis: ["Гипотеза", "Hypothesis"],
  process: ["Предлагаемый процесс", "Proposed workflow"],
  implementation: ["Что изменить", "Implementation"],
  acceptance: ["Как проверить", "Acceptance"],
  rollback: ["Откат", "Rollback"],
};
function CacheExperiment({ replay, t }: { replay: CacheReplay; t: T }) {
  const format = new Intl.NumberFormat(t("ru", "en"), {
    maximumFractionDigits: 1,
  });
  return (
    <details className="rag-spec rag-replay">
      <summary>
        {t(
          "Стенд MCP · ёмкость кэша оставили прежней",
          "MCP experiment · cache capacity unchanged",
        )}
      </summary>
      <p>
        {t(
          "Архивный опыт на синтетических данных. Пять пар по 60 заданий, включая 15 без ответа. До 10 одновременных вызовов. Связи с ТЗ операторы указывают отдельно.",
          "Archived synthetic replay. Five pairs of 60 cases including 15 without an answer. Up to 10 concurrent calls. Operators link proposals separately.",
        )}
      </p>
      <div className="replay-runs">
        {replay.runs.map((r) => (
          <div key={r.backend}>
            <strong>
              {r.backend === "NPU"
                ? "NPU"
                : t("CPU · текстовый поиск", "CPU · text search")}
            </strong>
            <dl>
              <dt>{t("Прошли по времени", "Met timing target")}</dt>
              <dd>{r.timing_pairs}/5</dd>
              {r.backend === "NPU" && (
                <>
                  <dt>{t("Попадания после прогрева", "Warm hits")}</dt>
                  <dd>
                    {r.warm_hits}/{r.warm_requests}
                  </dd>
                  <dt>{t("Короткий повтор", "Short repeat")}</dt>
                  <dd>{r.short_hits}/10</dd>
                  <dt>{t("Зачтено пар", "Qualified pairs")}</dt>
                  <dd>{r.qualified_pairs}/5</dd>
                </>
              )}
              <dt>{t("Верхняя граница ОЗУ", "Memory upper bound")}</dt>
              <dd>
                {format.format(Math.ceil(r.peak_bound_bytes / 100000) / 10)}{" "}
                {t("МБ", "MB")}
              </dd>
            </dl>
            <small title={r.sha256}>SHA-256 · {r.sha256.slice(0, 12)}</small>
          </div>
        ))}
      </div>
      <p>
        {t(
          "Цель — снизить медиану полного вызова минимум на 10% без роста p95. Для пересмотра ёмкости нужны попадания в кэш, свободное устройство и минимум четыре успешные пары в последовательном режиме. На CPU векторный кэш не используется.",
          "The target is at least 10% lower median call time with no p95 increase. Capacity review requires cache hits, no device contention and at least four qualifying serial pairs. CPU text search bypasses vector caching.",
        )}
      </p>
      <small>
        {replay.model} · {replay.version.slice(0, 8)} · {t("корпус", "corpus")}{" "}
        {replay.corpus.slice(0, 8)} · Git {replay.revision.slice(0, 8)}
      </small>
    </details>
  );
}

export function RagAdvisor({
  data,
  project,
  t,
  select,
  query,
  csrf,
}: {
  data: Data;
  project: string;
  t: T;
  select: (id: string) => void;
  query: string;
  csrf: string;
}) {
  const [cost, byCost] = useState(false);
  const [all, expand] = useState(false);
  const a = data.rag_advisor;
  if (!a) return null;
  const tr = (s: string) => (names[s] ? t(...names[s]) : s);
  const title = (pid: string) =>
    data.projects.find((p) => p.id === pid)?.name ?? pid;
  const matches = (pid: string, s: Sample, heading = "") =>
    (!project || pid === project) &&
    [pid, title(pid), tr(s.family), tr(s.surface), heading]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  const rows = a.rows
    .filter((r) => matches(r.project, r))
    .sort((x, y) => (cost ? y.ms - x.ms : y.n - x.n));
  const reports = a.reports.filter((r) =>
    matches(r.project, r.sample, r.spec?.title),
  );
  const replayTerms = [
    "стенд кэш кеш ёмкость эксперимент прогрев синтетические данные",
    "mcp npu cpu cache capacity experiment replay synthetic",
    a.cache_replay?.model,
    a.cache_replay?.version,
    a.cache_replay?.corpus,
    a.cache_replay?.revision,
  ]
    .join(" ")
    .toLowerCase();
  const matchesReplay = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((term) => replayTerms.includes(term));
  const stamp = (n: number) =>
    new Date(n * 1000).toLocaleString(t("ru", "en"), {
      dateStyle: "short",
      timeStyle: "short",
    });
  const seconds = (n: number) => (n / 1000).toFixed(2) + t(" с", " s");
  const evidence = (s: Sample) => (
    <small>
      {tr(s.surface)} · {tr(s.family)} · {s.n} × {Math.round(s.ms / s.n)}{" "}
      {t("мс", "ms")} ≈ {seconds(s.ms)} · {t("пусто", "empty")} {s.empty} ·{" "}
      {s.family !== "legacy" && (
        <>
          {t("недостаточно данных", "insufficient")} {s.insufficient} ·{" "}
        </>
      )}
      NPU {s.npu} · {t("занят", "busy")} {s.busy} · {t("кэш", "cache")}{" "}
      {s.cached}
      {s.family !== "legacy" && (
        <>
          {" "}
          · {t("ограничено", "limited")} {s.limited}
        </>
      )}
    </small>
  );
  return (
    <section
      className="card pad rag-advisor"
      aria-label={t("Оптимизация RAG", "RAG optimization")}
    >
      <div className="row wrap">
        <strong>{t("Оптимизация RAG", "RAG optimization")}</strong>
        <span>{tr(a.state)}</span>
        <span className="spacer" />
        <small>
          Codex · {a.used}/{a.max} {t("за 14 дней", "in 14 days")}{" "}
          {a.until > 0 && " · " + t("до ", "until ") + stamp(a.until)}
        </small>
      </div>
      {a.meter_error && (
        <p role="alert">
          {t("Часть измерений недоступна", "Some measurements unavailable")}
        </p>
      )}
      {matchesReplay &&
        (a.cache_replay ? (
          <CacheExperiment replay={a.cache_replay} t={t} />
        ) : (
          a.cache_replay === null && (
            <p>
              {t(
                "Проверенные отчёты стенда MCP недоступны.",
                "Verified MCP experiment reports unavailable.",
              )}
            </p>
          )
        ))}
      {a.reference_set && csrf && (
        <ReferenceArchive
          key={[project, a.reference_set].join("/")}
          project={project}
          csrf={csrf}
          t={t}
          reference={a.reference_set}
          revision={
            data.events.find(
              (row) =>
                [
                  "LAB_RAG_REFERENCE",
                  "LAB_MCP_TRIAL_CPU",
                  "LAB_MCP_TRIAL_NPU",
                ].includes(row.event_type) &&
                (!project || row.project_id === project),
            )?.event_id ?? 0
          }
          query={query}
        />
      )}
      {reports.map((r) => (
        <details key={r.task} className="rag-spec">
          <summary>
            {r.spec ? t("ТЗ · ", "Spec · ") + r.spec.title : tr(r.status)} ·{" "}
            {title(r.project)} · {stamp(r.at)}
          </summary>
          {evidence(r.sample)}
          {r.sample.family === "legacy" && (
            <p>
              {t(
                "Ранее регистрировались этапы поиска. Темы, точные повторы и полнота ответов неизвестны.",
                "Legacy search stages only. Topics, repeat counts and answer completeness unknown.",
              )}
            </p>
          )}
          {r.spec && (
            <>
              {(
                [
                  "hypothesis",
                  "process",
                  "implementation",
                  "acceptance",
                  "rollback",
                ] as const
              ).map((k) => (
                <p key={k}>
                  <b>{tr(k)}</b>
                  {r.spec![k]}
                </p>
              ))}
              <p>
                {t(
                  "Предложение Codex требует проверки. Изменения автоматически не применяются.",
                  "Codex proposal requires review. No automatic changes.",
                )}
              </p>
            </>
          )}
          {r.spec && r.proposal && a.reference_set && csrf && (
            <RagReference
              key={[r.project, r.task, r.proposal, a.reference_set].join("/")}
              project={r.project}
              task={r.task}
              proposal={r.proposal}
              reference={a.reference_set}
              csrf={csrf}
              t={t}
              revision={
                data.events.find(
                  (row) =>
                    [
                      "LAB_RAG_REFERENCE",
                      "LAB_MCP_TRIAL_CPU",
                      "LAB_MCP_TRIAL_NPU",
                    ].includes(row.event_type) && row.project_id === r.project,
                )?.event_id ?? 0
              }
            />
          )}
          <div className="row wrap">
            <button onClick={() => select(r.task)}>
              Codex · {r.task.slice(0, 8)}
            </button>
            <small>
              {t("Токены советника", "Advisor tokens")} ·{" "}
              {r.tokens ?? "UNKNOWN"}
              {r.attempts != null && r.complete_attempts != null && (
                <>
                  {" "}
                  ·{" "}
                  {t(
                    "Полные замеры в журнале попыток",
                    "Full reports in attempt ledger",
                  )}{" "}
                  {r.complete_attempts}/{r.attempts}
                </>
              )}
            </small>
          </div>
        </details>
      ))}
      <div className="row wrap">
        <strong>
          {t("Частые запросы · 7 дней", "Frequent requests · 7 days")}
        </strong>
        <div className="view-switch">
          <button aria-pressed={!cost} onClick={() => byCost(false)}>
            {t("По частоте", "Frequency")}
          </button>
          <button aria-pressed={cost} onClick={() => byCost(true)}>
            {t("По ожиданию", "Total wait")}
          </button>
        </div>
      </div>
      {!rows.length && (
        <p>
          {t(
            "Пока нет обращений для этой выборки.",
            "No observations in this selection yet.",
          )}
        </p>
      )}
      {rows.slice(0, all ? rows.length : 5).map((r) => (
        <details
          className="rag-pattern"
          key={[r.project, r.family, r.surface, r.local].join("/")}
        >
          <summary>
            <strong>{cost ? seconds(r.ms) : r.n + " ×"}</strong> {tr(r.family)}{" "}
            · {title(r.project)} · {tr(r.surface)}{" "}
            {r.local ? t("· локально", "· local") : ""}
          </summary>
          {evidence(r)}
          {r.peak !== null && (
            <p>
              {t("Точные повторы", "Exact repeats")} · {r.repeats} ·{" "}
              {t("Самая частая формулировка", "Most frequent wording")} ×{" "}
              {r.peak}
            </p>
          )}
        </details>
      ))}
      {rows.length > 5 && (
        <button onClick={() => expand(!all)}>
          {all
            ? t("Свернуть", "Collapse")
            : t("Показать все", "Show all") + " · " + rows.length}
        </button>
      )}
      <p>
        {t(
          "Подсчёт локальный, без текста запросов. Частота и суммарное время отражают нагрузку. Отсутствие совпадений не доказывает ошибку. Для ТЗ нужны от " +
            a.minimum +
            " наблюдений и повторы, задержка или пропуски. Только агрегаты разрешённых проектов, максимум один запуск в сутки.",
          "Counts are local. Query text is not stored. Total wait measures demand. Empty results do not prove failure. A specification needs at least " +
            a.minimum +
            " observations with repeats, delays or misses. Authorized aggregates only, up to one launch a day.",
        )}
      </p>
    </section>
  );
}

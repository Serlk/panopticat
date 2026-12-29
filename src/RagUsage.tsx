import { useState } from "react";
import { Database, ChevronDown, ScatterChart } from "lucide-react";
import type { Data, T } from "./api";
import "./rag.css";

const counters = [
  "files",
  "ready",
  "skipped",
  "pending",
  "units",
  "vectors",
  "requests",
  "npu",
  "cache",
  "milliseconds",
  "hits",
  "bytes",
  "worker",
  "chat",
  "mcp",
  "selected",
  "candidates",
  "attempts",
  "measured",
  "input",
  "output",
  "calls",
  "repeated",
  "with_context",
  "without_context",
  "unknown",
  "matched",
  "baseline",
  "actual",
  "verified",
  "rejected",
] as const;
type Counter = (typeof counters)[number];
export type RagRow = Record<Counter, number> & {
  project: string;
  partial?: number;
  shared?: number;
  source_kind?: "folder" | "git";
  revision: string | null;
  checked: number | null;
  kinds: Record<string, number>;
};

export type RepeatWindow = {
  policy: "measure" | "share";
  limit: number;
  remember: number;
  projects: {
    project: string;
    probes: number;
    hits: number;
    intervals: [number, number, number, number];
    misses_120: number;
  }[];
};

function McpWindow({
  stats,
  project,
  t,
}: {
  stats: RepeatWindow;
  project: string;
  t: T;
}) {
  const rows = stats.projects.filter((r) => !project || r.project === project);
  const sum = (field: "probes" | "hits" | "misses_120") =>
    rows.reduce((n, r) => n + r[field], 0);
  const intervals = [0, 1, 2, 3].map((i) =>
    rows.reduce((n, r) => n + r.intervals[i], 0),
  );
  const probes = sum("probes");
  return (
    <details data-mcp-window>
      <summary>
        {t("Повторы запросов MCP", "Repeated MCP queries")} ·{" "}
        {stats.policy === "measure"
          ? t("замер", "measure")
          : t("совместное вычисление", "shared computation")}
      </summary>
      {probes ? (
        <>
          <p>
            {t("Обращений к кэшу", "Cache probes")} <b>{probes}</b> ·{" "}
            {t("попаданий", "hits")} <b>{sum("hits")}</b> ·{" "}
            {t(
              "повторов до 120 с без готового вектора",
              "repeats within 120 s without a ready vector",
            )}{" "}
            <b>{sum("misses_120")}</b>
          </p>
          <div className="rag-summary">
            {[
              t("До 10 с", "Up to 10 s"),
              t("Свыше 10 до 30 с", "Over 10 to 30 s"),
              t("Свыше 30 до 120 с", "Over 30 to 120 s"),
              t("Свыше 2 до 10 мин", "Over 2 to 10 min"),
            ].map((label, i) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{intervals[i]}</strong>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p>{t("Пока нет обращений к кэшу MCP.", "No MCP cache probes yet.")}</p>
      )}
      <p>
        {t(
          `В памяти службы до ${stats.limit} проверок и ${stats.remember} последних разных ключей на проект. Считаем время между одинаковыми входами энкодера, включая незавершённые обращения. Повторы во время вычисления тоже могут дать промах. После перезапуска отсчёт начинается заново.`,
          `Up to ${stats.limit} probes and ${stats.remember} recent distinct keys per project in daemon memory. Intervals count exact encoder inputs, including unfinished requests. Repeats during computation can also miss. Reset on restart.`,
        )}
      </p>
    </details>
  );
}

export function RagUsage({
  data,
  project,
  t,
  openVectors,
}: {
  openVectors?: () => void;
  data: Data;
  project: string;
  t: T;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = (data.rag_usage ?? []).filter(
    (r) => !project || r.project === project,
  );
  const sum = (field: Counter) => rows.reduce((n, r) => n + r[field], 0);
  const n = (v: number) => v.toLocaleString(t("ru-RU", "en-GB"));
  const format = (v: number) => (v ? n(v) : "0");
  const runs = sum("requests"),
    units = sum("units"),
    difference = sum("baseline") - sum("actual"),
    matched = sum("matched");
  const projects = rows.filter((x) => x.revision);
  const names = new Map(data.projects.map((p) => [p.id, p.name]));
  const known = sum("measured");
  const partial = rows.reduce((n, r) => n + (r.partial ?? 0), 0);
  return (
    <section className="card pad rag-usage" aria-label="RAG">
      <header>
        <Database size={17} />
        <h3>{t("Память проектов и RAG", "Project memory and RAG")}</h3>
        {openVectors && (
          <button onClick={openVectors}>
            <ScatterChart size={15} />
            {t("Карта векторов", "Vector map")}
          </button>
        )}
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {t("Индекс проектов", "Project index")} · {projects.length}
          <ChevronDown size={14} />
        </button>
      </header>
      <div className="rag-summary">
        <div>
          <small>{t("Файлы в индексе", "Indexed files")}</small>
          <strong>
            {n(sum("ready"))} / {n(sum("files"))}
          </strong>
          <small>
            {t("В очереди", "Pending")} {n(sum("pending"))} ·{" "}
            {t("Пропущено", "Skipped")} {n(sum("skipped"))}
          </small>
        </div>
        <div>
          <small>{t("Векторы NPU", "NPU vectors")}</small>
          <strong>
            {n(sum("vectors"))} / {n(units)}
          </strong>
          <small>
            {t("Поисков на NPU", "NPU lookups")} {n(sum("npu"))} / {n(runs)}
          </small>
        </div>
        <div>
          <small>{t("Запросы с результатом", "Lookups with results")}</small>
          <strong>
            {n(sum("hits"))} / {n(runs)}
          </strong>
          <small>
            {t("В среднем", "Mean time")}{" "}
            {runs
              ? n(Math.round(sum("milliseconds") / runs)) + " " + t("мс", "ms")
              : "—"}
          </small>
        </div>
        <div>
          <small>
            {difference < 0
              ? t(
                  "Перерасход с RAG · оценка",
                  "Extra tokens with RAG · estimate",
                )
              : t("Экономия с RAG · оценка", "RAG token savings · estimate")}
          </small>
          <strong>
            {matched
              ? "≈ " + n(Math.abs(difference))
              : t("Мало данных", "Insufficient data")}
          </strong>
          <small>
            {t("Сопоставлено запусков", "Matched runs")} · {n(matched)}
          </small>
        </div>
      </div>
      {expanded && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  t("Проект", "Project"),
                  t("Снимок", "Snapshot"),
                  t("Файлы", "Files"),
                  t("Векторы", "Vectors"),
                  t("Проверено", "Checked"),
                  t("Структура", "Structure"),
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {projects.map((r) => (
                <tr key={r.project}>
                  <th scope="row">{names.get(r.project) ?? r.project}</th>
                  <td>
                    <code>
                      {r.source_kind === "folder"
                        ? t("Папка · ", "Folder · ")
                        : ""}
                      {r.revision?.slice(0, 9)}
                    </code>
                  </td>
                  <td>
                    {r.ready}/{r.files}
                  </td>
                  <td>
                    {r.vectors}/{r.units}
                  </td>
                  <td>
                    {r.checked
                      ? new Date(r.checked * 1000).toLocaleString(
                          t("ru-RU", "en-GB"),
                        )
                      : "—"}
                  </td>
                  <td>
                    {Object.entries(r.kinds)
                      .map(([k, v]) => k + " " + n(v))
                      .join(" · ") || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!projects.length && (
            <p>
              {t(
                "Нет проверенного снимка для этой выборки.",
                "No checked snapshot for this selection.",
              )}
            </p>
          )}
        </div>
      )}
      <div className="rag-sources">
        <span>
          {t("Повторно использовано из кэша NPU", "NPU cache hits")}{" "}
          <b>{format(sum("cache"))}</b>
        </span>
        {rows.some((r) => r.shared !== undefined) && (
          <span>
            {t("MCP · получено из общего вычисления", "MCP · shared results")}{" "}
            <b>{format(rows.reduce((n, r) => n + (r.shared ?? 0), 0))}</b>
          </span>
        )}
        <span>
          {t("Автоподбор для чата", "Chat hints")} <b>{format(sum("chat"))}</b>
        </span>
        <span>
          MCP <b>{format(sum("mcp"))}</b>
        </span>
        <span>
          {t("Воркеры", "Workers")} <b>{format(sum("worker"))}</b>
        </span>
        <span>
          {t("Отобрано ссылок", "References selected")}{" "}
          <b>
            {n(sum("selected"))} / {n(sum("candidates"))}
          </b>
        </span>
        <span>
          {t("Объём ссылок", "Reference payload")}{" "}
          <b>
            {n(sum("bytes"))} {t("Б", "B")}
          </b>
        </span>
      </div>
      {data.mcp_repeats && (
        <McpWindow stats={data.mcp_repeats} project={project} t={t} />
      )}
      <details>
        <summary>
          {t("Что дали подсказки агентам", "Effect on agent workload")}
        </summary>
        <p>
          {t("Запуски с подсказками", "Runs with hints")} {sum("with_context")}{" "}
          · {t("Без подсказок", "Without hints")} {sum("without_context")} ·{" "}
          {t("Без телеметрии RAG", "RAG unobserved")} {sum("unknown")}
        </p>
        <p>
          {t("Обращения к рабочей копии", "Workspace tool calls")}{" "}
          {n(sum("calls"))} ·{" "}
          {t(
            "Повторные чтения страниц в статическом режиме",
            "Repeated static page reads",
          )}{" "}
          {n(sum("repeated"))}
        </p>
        <p>
          {t("Измеренные токены воркеров", "Measured worker tokens")}{" "}
          {known || partial ? n(sum("input") + sum("output")) : "—"} ·{" "}
          {t("Полные замеры", "Complete measurements")} {known}/
          {sum("attempts")}
          {partial > 0 && (
            <>
              {" "}
              ·{" "}
              {t(
                "Неполные замеры включены в расход",
                "Partial measurements included in usage",
              )}{" "}
              {partial}
            </>
          )}
        </p>
        <p>
          {t(
            "Сравнение требует минимум трёх положительно оценённых запусков с подсказками и трёх с выключенным RAG. Учитываются регистрация проекта, ревизия, модель, категория, роль, сложность, риск, режим и число путей. Из медианы расхода без RAG вычитаем фактические токены сопоставленных запусков. Неполные замеры, повторы и автоматические ревью исключены. Это наблюдение по выборке, не итоговая экономия подписки.",
            "Each matched group requires three positively evaluated runs with context and three with RAG explicitly off. Matching includes project registration, revision, model, category, role, complexity, risk, mode and path count. We subtract observed tokens from the median baseline multiplied by matched runs. Partial samples, retries and automated reviews are excluded. This is a sample estimate, not subscription savings.",
          )}
        </p>
        <small>
          {t(
            "Счётчики относятся к подготовке контекста агентов. Доля отобранных ссылок не измеряет экономию токенов. Снимок отражает последний обход Git или папки, перед выдачей ревизия проверяется заново.",
            "Counters cover agent context selection. The fraction of references selected does not measure token savings. Snapshots show the last Git or folder scan. Each lookup checks the revision again.",
          )}
        </small>
      </details>
    </section>
  );
}

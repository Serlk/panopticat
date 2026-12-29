import { Cpu } from "lucide-react";
import type { T } from "./api";
import { dateTime } from "./centerParts";
import type { Task } from "./types";
import { searchMatcher } from "./filter";

export type LocalReport = {
  state:
    "STARTING" | "IDLE" | "OFF" | "RUNNING" | "UNAVAILABLE" | "PAUSED" | "BUSY";
  reason?: "socket" | "retry" | "monitor";
  retry_seconds?: number;
  partial?: boolean;
  invalid_result?: boolean;
  limit: number;
  source?: "codex" | "npu";
  fallback?: { task: string; status: string };
  last_peak?: number;
  latest?: number;
  peak?: number;
  at?: number;
  count?: number;
  groups?: { card: string; label: string }[];
  matches?: { card: string; related: string; score: number }[];
};
export default function LocalOrder({
  report,
  t,
  tasks,
  project,
  select,
  query,
}: {
  report: LocalReport;
  t: T;
  tasks: Map<string, Task>;
  project: string;
  select: (id: string) => void;
  query: string;
}) {
  const statuses = {
    OFF: t("Отключено", "Disabled"),
    BUSY: t(
      "Ресурс занят · анализ отложен",
      "Resource busy · analysis deferred",
    ),
    PAUSED: t("На паузе", "Paused"),
    STARTING: t("Подготовка", "Starting"),
    IDLE: t("Ожидание изменений", "Idle"),
    RUNNING: t("Анализ заголовков", "Analyzing titles"),
    UNAVAILABLE: t(
      "Модель недоступна · работают правила",
      "Model unavailable · rules active",
    ),
  };
  const reason = {
    socket: t(
      "Нет доступа к локальному сокету NPU · работают правила",
      "Local NPU socket unavailable · rules active",
    ),
    retry: t(
      "Сбой анализа этого проекта · работают правила",
      "Project analysis failed · rules active",
    ),
    monitor: t(
      "Ошибка фоновой проверки · работают правила",
      "Background check failed · rules active",
    ),
  };
  const categories: Record<string, string> = {
    tests: t("Тесты", "Tests"),
    docs: t("Документация", "Documentation"),
    bug: t("Исправление ошибок", "Bug fixes"),
    speed: t("Производительность", "Performance"),
    interface: t("Интерфейс", "Interface"),
    review: t("Ревью", "Review"),
  };
  const title = (id: string) =>
    tasks.get(id)?.project === project ? tasks.get(id)?.title : undefined;
  const match = searchMatcher(query);
  const matches =
    report.matches?.filter(
      (x) =>
        title(x.card) &&
        title(x.related) &&
        match(title(x.card), title(x.related)),
    ) || [];
  const groups =
    report.groups?.filter(
      (x) => title(x.card) && match(title(x.card), categories[x.label]),
    ) || [];
  const peak = project ? report.peak : report.last_peak;
  const when = project ? report.at : report.latest;
  const card = (id: string) => (
    <button type="button" className="order-link" onClick={() => select(id)}>
      {title(id)} ↗
    </button>
  );
  return (
    <section className="card pad local-order">
      <div className="row wrap">
        <Cpu size={17} />
        <strong>{t("Локальный анализ", "Local analysis")}</strong>
        <small>EmbeddingGemma · NPU</small>
        <span className="spacer" />
        <small role="status">
          {report.reason ? reason[report.reason] : statuses[report.state]}
        </small>
      </div>
      {report.reason === "retry" && report.retry_seconds !== undefined && (
        <p>
          {t("Повтор разрешён через", "Retry allowed in")}{" "}
          {Math.ceil(report.retry_seconds / 60)} {t("мин", "min")}
        </p>
      )}
      {report.partial && !project && (
        <p>
          {t(
            "Для части проектов отложена повторная попытка",
            "Some projects are waiting to retry",
          )}
        </p>
      )}
      {report.invalid_result && (
        <p>
          {t(
            "Сохранённый результат не прошёл проверку",
            "Saved result failed validation",
          )}
        </p>
      )}
      {report.fallback && project && (
        <div className="row wrap">
          <button
            type="button"
            className="order-link"
            onClick={() => select(report.fallback!.task)}
          >
            {t("Резервный анализ Codex", "Codex fallback")} ·{" "}
            {report.fallback.status} ↗
          </button>
          <small>
            {t(
              "Только заголовки · подписка Codex",
              "Titles only · Codex subscription",
            )}
          </small>
        </div>
      )}
      <div className="row wrap local-metrics">
        <span>
          {t("Лимит", "Limit")}{" "}
          {(report.limit / 1e9).toLocaleString(undefined, {
            maximumFractionDigits: 2,
          })}{" "}
          {t("ГБ", "GB")}
        </span>
        {peak !== undefined && (
          <span>
            {t("Пик за проход", "Run peak")} {Math.ceil(peak / 1e6)}{" "}
            {t("МБ", "MB")}
          </span>
        )}
        {when !== undefined && <span>{dateTime(when)}</span>}
        {report.count !== undefined && (
          <span>
            {t("Заголовков", "Titles")} · {report.count}
          </span>
        )}
        <span>
          {report.source === "codex"
            ? t("Источник подсказок · Codex", "Suggestions by Codex")
            : report.source === "npu"
              ? t("Источник подсказок · NPU", "Suggestions by NPU")
              : t("Режим NPU · без сети", "NPU mode · offline")}
        </span>
      </div>
      {project && report.count === 0 && (
        <small>
          {t(
            "Нет активных карточек с подходящими заголовками.",
            "No eligible active titles.",
          )}
        </small>
      )}
      {project &&
        !!report.count &&
        !report.at &&
        !report.invalid_result &&
        report.state === "IDLE" && (
          <small>
            {t(
              "Заголовки изменились. Следующий проход обновит подсказки.",
              "Titles changed. Suggestions will refresh on the next pass.",
            )}
          </small>
        )}
      {matches.length > 0 && (
        <div className="local-pairs">
          <strong>{t("Похожие задачи", "Similar tasks")}</strong>
          <small>
            {t(
              "Сходство заголовков не подтверждает дубликат или зависимость.",
              "Similar titles do not prove duplication or a dependency.",
            )}
          </small>
          {matches.map((x) => (
            <div key={x.card + "-" + x.related}>
              {card(x.card)}
              {card(x.related)}
              <small>
                {t("Сходство", "Similarity")} · {x.score}/100
              </small>
            </div>
          ))}
        </div>
      )}
      {groups.length > 0 && (
        <details>
          <summary>
            {t("Предполагаемые категории", "Suggested categories")} ·{" "}
            {groups.length}
          </summary>
          {Object.entries(categories).map(([label, name]) => {
            const entries = groups.filter((x) => x.label === label);
            return entries.length ? (
              <div key={label} className="local-category">
                <b>{name}</b>
                {entries.map((x) => (
                  <div key={x.card}>{card(x.card)}</div>
                ))}
              </div>
            ) : null;
          })}
        </details>
      )}
      {report.at && !matches.length && !groups.length && !query && (
        <small>
          {t(
            "Подходящих совпадений и категорий пока нет.",
            "No matching pairs or categories yet.",
          )}
        </small>
      )}
    </section>
  );
}

import type { T } from "./api";
import { searchMatcher } from "./filter";
import type { LabSnapshot } from "./labModel";

const labels: Record<string, [string, string]> = {
  attempts: ["Попытки", "Attempts"],
  measured_attempts: ["Попытки с замерами", "Measured attempts"],
  failed_attempts: ["Ошибки попыток", "Failed attempts"],
  failovers: ["Переключения", "Failovers"],
  known_tokens: ["Учтённые токены", "Observed tokens"],
  embedding_batch_limit: ["Лимит пакета эмбеддингов", "Embedding batch limit"],
  active_models: ["Модели в статусе ACTIVE", "Models marked active"],
  running_jobs: ["Обучения в статусе RUNNING", "Training runs marked running"],
  accepted: ["Принято", "Accepted"],
  outcome_samples: ["Оценённые результаты", "Assessed outcomes"],
  tests_passed: ["Успешные проверки", "Passed checks"],
  registered_datasets: ["Версии датасетов", "Dataset versions"],
  profile_version: ["Версия профиля", "Profile version"],
  review_checks: ["Критерии ревью", "Review criteria"],
  logical_cpus: ["Логические CPU", "Logical CPUs"],
  ram_free_mb: ["Доступно ОЗУ, МиБ", "Available RAM, MiB"],
  disk_free_mb: ["Свободно на диске, МиБ", "Free disk, MiB"],
  active_tool_versions: [
    "Версии инструментов в статусе ACTIVE",
    "Tools marked active",
  ],
  tasks: ["Задачи", "Tasks"],
  integrated: ["Интеграции", "Integrations"],
  rollbacks: ["Откаты", "Rollbacks"],
};
const portLabels: Record<string, [string, string]> = {
  provider_adapter: ["Исполнитель", "Provider"],
  rag_backend: ["Векторизация", "Embeddings"],
  model_runtime: ["Модели", "Models"],
  training_backend: ["Обучение", "Training"],
  evaluation_backend: ["Оценка", "Evaluation"],
  artifact_handler: ["Артефакты", "Artifacts"],
  project_profile: ["Профиль проекта", "Project profile"],
  hardware_monitor: ["Локальный узел", "Local machine"],
  developer_tool: ["Инструменты", "Tools"],
  dashboard_module: ["Итоги задач", "Task outcomes"],
};
export function ProjectCards({
  plugins,
  t,
  query,
}: {
  plugins: LabSnapshot["plugins"];
  t: T;
  query: string;
}) {
  if (plugins?.api_version !== 1) return null;
  const matches = searchMatcher(query);
  function label(key: string) {
    return labels[key] ? t(...labels[key]) : key;
  }
  const cards = plugins.cards.filter((c) =>
    matches(
      c.id,
      c.agent,
      c.category,
      ...c.permissions,
      ...c.metrics.flatMap((r) => [r.key, label(r.key)]),
    ),
  );
  const ports = plugins.ports.filter((p) =>
    matches(
      p.kind,
      p.permission,
      ...p.capabilities.flatMap((k) => [k, label(k)]),
    ),
  );
  if (!cards.length && !ports.length && !plugins.blocked) return null;
  const heading = t("Карточки проекта", "Project cards");
  return (
    <section className="card pad lab-panel" aria-label={heading}>
      <div className="row wrap">
        <h2>{heading}</h2>
        <small>SDK · API {plugins.api_version}</small>
      </div>
      {plugins.blocked > 0 && (
        <div role="status">
          {t("Недоступны после проверки", "Unavailable after validation")} ·{" "}
          {plugins.blocked}
        </div>
      )}
      {plugins.truncated && (
        <small>
          {t(
            "Список ограничен первыми 12 модулями.",
            "Showing the first 12 modules.",
          )}
        </small>
      )}
      {cards.length > 0 && (
        <div className="lab-cards">
          {cards.map((c) => (
            <article key={c.id + "/" + c.version} className="lab-record">
              <div className="row wrap">
                <strong>{c.id}</strong>
                <small>v{c.version}</small>
                <code>
                  {c.agent} · {c.category}
                </code>
              </div>
              <dl className="lab-plugin-metrics">
                {c.metrics.map((r) => (
                  <div key={r.key} title={r.source + " · " + r.key}>
                    <dt>{label(r.key)}</dt>
                    <dd>
                      {r.value === null
                        ? t("Нет данных", "Unknown")
                        : r.value.toLocaleString(t("ru-RU", "en-US"))}
                    </dd>
                  </div>
                ))}
              </dl>
              {c.metrics.some((r) => r.key === "known_tokens") && (
                <small>
                  {t(
                    "Токены показаны, если измерены вход и выход каждой попытки.",
                    "Token totals require both input and output for every attempt.",
                  )}
                </small>
              )}
              <details>
                <summary>
                  {t("Источник и права", "Source and permissions")}
                </summary>
                <code>{c.task}</code>
                <p>{c.permissions.join(" · ")}</p>
                {t(
                  "Статистика задач ограничена исполнителем и категорией. Остальные показатели относятся к проекту или машине.",
                  "Task statistics are filtered by provider and category. Other metrics describe the project or host.",
                )}
              </details>
            </article>
          ))}
        </div>
      )}
      {ports.length > 0 && (
        <details className="lab-record">
          <summary>
            {t("Доступные показатели SDK", "Available SDK metrics")}
          </summary>
          <p className="lab-caption">
            {t(
              "Карточки подключает владелец после ревью и пробного запуска. Доступны только агрегированные показатели.",
              "Owners can enable cards after review and a trial run. Only aggregates are available.",
            )}
          </p>
          {ports.map((p) => (
            <div className="lab-plugin-port" key={p.kind}>
              <strong>
                {portLabels[p.kind] ? t(...portLabels[p.kind]) : p.kind}
              </strong>{" "}
              <code>{p.permission}</code>
              <div>
                {p.capabilities.map((k) => (
                  <span key={k}>
                    {label(k)} <code>{k}</code>{" "}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

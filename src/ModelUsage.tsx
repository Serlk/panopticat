import "./usage.css";
import type { Data, T } from "./api";

export type Comparison = {
  project_id: string;
  delegated: number;
  matched: number;
  baseline: number;
  actual: number;
  reviews: number;
  measured_reviews: number;
  review_tokens: number;
  fallbacks: number;
  measured_fallbacks: number;
  fallback_tokens: number;
};

export type ModelUsageRow = {
  project_id: string;
  provider: string;
  model: string;
  source: "chat" | "worker";
  attempts: number;
  recent_attempts?: number;
  last_attempt?: number | null;
  input_bytes: number | null;
  output_bytes: number | null;
  measured: number;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  output_tokens: number | null;
  requests: number | null;
  measured_requests: number | null;
};

const providerLabels: Record<string, string> = {
  codex: "Codex",
  kimi: "Kimi",
  strata: "Strata",
  llama: "llama.cpp",
};
const counters = [
  "input_bytes",
  "output_bytes",
  "input_tokens",
  "cached_input_tokens",
  "output_tokens",
  "requests",
  "measured_requests",
] as const;

function group(rows: ModelUsageRow[], project: string) {
  const values = new Map<string, ModelUsageRow>();
  for (const row of rows) {
    if (project && row.project_id !== project) continue;
    const key = JSON.stringify([row.provider, row.model, row.source]);
    const old = values.get(key);
    if (!old) {
      values.set(key, { ...row });
      continue;
    }
    old.attempts += row.attempts;
    old.measured += row.measured;
    for (const field of counters) {
      if (row[field] !== null) old[field] = (old[field] ?? 0) + row[field];
    }
  }
  return [...values.entries()];
}

export function ModelUsage({
  data,
  project = "",
  t,
}: {
  data: Data & { model_usage?: ModelUsageRow[] };
  project?: string;
  t: T;
}) {
  const rows = group(data.model_usage ?? [], project);
  const title =
    data.projects.find((item) => item.id === project)?.name || project;
  const number = (value: number | null) =>
    value == null ? "—" : value.toLocaleString(t("ru-RU", "en-GB"));

  const scope = (data.worker_comparison ?? []).filter(
    (r) => !project || r.project_id === project,
  );
  const sum = (field: Exclude<keyof Comparison, "project_id">) =>
    scope.reduce((n, r) => n + r[field], 0);
  const matched = sum("matched");
  const delta = sum("baseline") - sum("actual");
  function total(entries: ModelUsageRow[]) {
    const measured = entries
      .flatMap((r) => [r.input_tokens, r.output_tokens])
      .filter((n): n is number => n != null);
    return measured.length ? number(measured.reduce((a, b) => a + b, 0)) : "—";
  }
  const all = rows.map(([, r]) => r);
  const known = all.reduce((n, r) => n + r.measured, 0);
  const attempts = all.reduce((n, r) => n + r.attempts, 0);

  return (
    <section
      className="card pad model-usage"
      style={{ gridColumn: "1 / -1", minWidth: 0 }}
    >
      <h3>{t("Токены по моделям", "Tokens by model")}</h3>
      <p>
        {title || t("Все проекты", "All projects")} ·{" "}
        {t("вся история", "all recorded usage")}
      </p>
      <div className="token-summary">
        <div>
          <small>{t("Учтено токенов", "Reported tokens")}</small>
          <strong>{total(all)}</strong>
          <small>
            {t("Есть замеры", "With measurements")} · {known}/{attempts}
          </small>
        </div>
        <div>
          <small>{t("Из них Codex", "Of which Codex")}</small>
          <strong>{total(all.filter((r) => r.provider === "codex"))}</strong>
          <small>
            {t("Чат", "Chat")}{" "}
            {total(
              all.filter((r) => r.provider === "codex" && r.source === "chat"),
            )}{" "}
            · {t("Воркеры", "Workers")}{" "}
            {total(
              all.filter(
                (r) => r.provider === "codex" && r.source === "worker",
              ),
            )}
          </small>
        </div>
        <div>
          <small>
            {t("Ревью Codex", "Codex review")} · {sum("measured_reviews")}/
            {sum("reviews")}
          </small>
          <strong>
            {sum("measured_reviews") ? number(sum("review_tokens")) : "—"}
          </strong>
          <small>
            {t("Подхват задач", "Takeovers")} · {sum("measured_fallbacks")}/
            {sum("fallbacks")} ·{" "}
            {sum("measured_fallbacks") ? number(sum("fallback_tokens")) : "—"}
          </small>
        </div>
        <div>
          <small>
            {delta < 0
              ? t("Доп. расход Codex · оценка", "Extra Codex usage · estimate")
              : t("Экономия Codex · оценка", "Codex savings · estimate")}
          </small>
          <strong>
            {matched
              ? "≈ " + number(Math.abs(delta))
              : t("Мало данных", "Insufficient data")}
          </strong>
          <small>
            {t("Сопоставлено задач", "Matched delegations")} · {matched}/
            {sum("delegated")}
          </small>
        </div>
      </div>
      {known < attempts && (
        <p>
          {t(
            "Итог неполный. Для части запусков нет счётчиков. Прочерк не означает нулевой расход.",
            "Partial total. Some attempts have no counters. A dash does not mean zero usage.",
          )}
        </p>
      )}
      <details>
        <summary>
          {t("Как считается экономия", "How savings are estimated")}
        </summary>
        {matched > 0 && (
          <p>
            {t("Оценка без делегирования", "Estimated without delegation")}{" "}
            {number(sum("baseline"))} ·{" "}
            {t("Замер Codex", "Observed Codex usage")} {number(sum("actual"))}
          </p>
        )}
        <p>
          {t(
            "Сравниваем только положительно оценённые делегированные задачи с медианой минимум трёх сопоставимых задач Codex в том же проекте. Сверяем тип работы, роль, категорию, сложность, риск, режим и число путей. Вычитаем замеренные затраты Codex на задачу и её фоновые проверки. Отрицательная разница означает перерасход.",
            "We compare positively rated delegations against the median of at least three comparable Codex jobs in the same project, matching work type, role, category, complexity, risk, mode and path count. We subtract Codex attempts and their background reviews. Negative savings mean extra usage.",
          )}
        </p>
        <p>
          {t(
            "Это оценка по выборке воркеров в токенах. В неё не входят чат, несопоставленные задачи, ручные проверки и расход других моделей. Она не показывает деньги или остаток подписки.",
            "This estimate covers matched worker tokens only. It excludes chat, unmatched jobs, manual reviews and other providers. It does not measure money or remaining quota.",
          )}
        </p>
      </details>
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">
                  {t("Провайдер и модель", "Provider and model")}
                </th>
                <th scope="col">{t("Всего", "Total")}</th>
                <th scope="col">{t("Вход", "Input")}</th>
                <th scope="col">{t("Из кэша", "Cached input")}</th>
                <th scope="col">{t("Выход", "Output")}</th>
                <th scope="col">{t("С замерами", "Measured")}</th>
                <th scope="col">
                  {t("Передано / получено, Б", "Sent / received, B")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, row]) => (
                <tr key={key}>
                  <th scope="row">
                    <strong>
                      {providerLabels[row.provider] ?? row.provider} ·{" "}
                      {row.source === "chat"
                        ? t("чат", "chat")
                        : t("воркер", "worker")}
                    </strong>
                    <small>
                      {row.model === "UNKNOWN"
                        ? t("Модель неизвестна", "Unknown model")
                        : row.model}
                    </small>
                  </th>
                  <td>
                    <b>{total([row])}</b>
                  </td>
                  <td>{number(row.input_tokens)}</td>
                  <td>{number(row.cached_input_tokens)}</td>
                  <td>{number(row.output_tokens)}</td>
                  <td>
                    {number(row.measured)}/{number(row.attempts)}{" "}
                    {row.source === "chat"
                      ? t("ходов", "turns")
                      : t("попыток", "attempts")}
                    {row.requests !== null && (
                      <small>
                        {number(row.measured_requests)}/{number(row.requests)}{" "}
                        {t("учтённых запросов", "observed requests")}
                      </small>
                    )}
                  </td>
                  <td>
                    {number(row.input_bytes ?? null)} /{" "}
                    {number(row.output_bytes ?? null)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>
          {t(
            "Данных по этому проекту пока нет.",
            "No usage recorded for this selection.",
          )}
        </p>
      )}
      {rows.some(([, row]) => row.provider === "kimi" && !row.measured) && (
        <small>
          {t(
            "Kimi CLI сообщает окна квоты отдельно от запусков. В режиме stream-json число токенов за запуск недоступно.",
            "Kimi CLI reports quota windows separately. The stream-json mode does not provide per-run token counts.",
          )}
        </small>
      )}
      <small>
        {t(
          "Прочерк означает отсутствие замера. Суммы учитывают только полученные значения. Кэш входит во входные токены. Байты показывают обмен с адаптером, по ним нельзя определить расход токенов.",
          "A dash marks an unavailable measurement. Sums include reported values. Cached input is included in input tokens. Bytes measure adapter traffic and cannot determine token usage.",
        )}
      </small>
    </section>
  );
}

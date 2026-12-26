import type { Data, T } from "./api";

export type ModelUsageRow = {
  project_id: string;
  provider: string;
  model: string;
  source: "chat" | "worker";
  attempts: number;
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
      {rows.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">
                  {t("Провайдер и модель", "Provider and model")}
                </th>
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

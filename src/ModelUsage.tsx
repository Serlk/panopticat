import {
  type Attribution,
  modelCoverage,
  modelSummary,
  deliverySummary,
  mergeCounts,
  type DeliveryCounts,
} from "./delivery";
import "./usage.css";
import type { Data, T } from "./api";

type Gap =
  | "history"
  | "scope"
  | "model"
  | "environment"
  | "usage"
  | "outcome"
  | "small"
  | "retention"
  | "retry";
export type Comparison = {
  method?: number;
  gaps?: Record<Gap, number>;
  closed?: number;
  covered?: number;
  observed?: number;
  control_closed?: number;
  control_covered?: number;
  control_observed?: number;
  unknown_codex?: number;
  requested_codex?: number;
  accepted?: number;
  direct_accepted?: number;
  direct_closed?: number;
  groups?: number;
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

type StrataMetrics = {
  attempts: number;
  budget_peak: number;
  budget_refusals: number;
  posts: number;
  replies: number;
  length_stops: number;
  final_tool_requests: number;
  pages: number;
  page_bytes: number;
  pending_pages: number;
  pending_bytes: number;
  reasoning_reports: number;
  reasoning_tokens: number | null;
};

function combineStrata(
  a: StrataMetrics | undefined,
  b: StrataMetrics | undefined,
) {
  if (!a || !b) return a ?? b;
  const total = { ...a };
  for (const key of Object.keys(total) as (keyof StrataMetrics)[]) {
    if (key === "budget_peak") total[key] = Math.max(a[key], b[key]);
    else if (key === "reasoning_tokens" && a[key] == null && b[key] == null)
      total[key] = null;
    else total[key] = (a[key] ?? 0) + (b[key] ?? 0);
  }
  return total;
}

export type ModelUsageRow = {
  strata_metrics?: StrataMetrics;
  project_id: string;
  provider: string;
  model: string;
  model_source?: "request";
  attribution?: Attribution;
  source:
    | "chat"
    | "worker"
    | "ask_qwen"
    | "memory_answer"
    | "strata_evaluation"
    | "p100_brief"
    | "p100_auto";
  attempts: number;
  delivery_counts?: DeliveryCounts;
  recent_attempts?: number;
  last_attempt?: number | null;
  input_bytes: number | null;
  output_bytes: number | null;
  measured: number;
  complete?: number;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  output_tokens: number | null;
  requests: number | null;
  measured_requests: number | null;
};

function sourceLabel(source: ModelUsageRow["source"], t: T) {
  switch (source) {
    case "chat":
      return t("чат", "chat");
    case "worker":
      return t("воркер", "worker");
    case "p100_auto":
      return t("авторазбор ошибок", "automatic failure triage");
    case "p100_brief":
      return t("короткий запрос", "short request");
    case "ask_qwen":
      return t("прямая консультация", "direct consultation");
    case "memory_answer":
      return t("ответ по памяти", "memory answer");
    case "strata_evaluation":
      return t("оценка в лаборатории", "lab evaluation");
  }
}

const providerLabels: Record<string, string> = {
  codex: "Codex",
  kimi: "Kimi",
  strata: "Strata",
  p100: "Tesla P100",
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
    const key = JSON.stringify([
      row.provider,
      row.model,
      row.source,
      row.model_source,
      row.attribution,
    ]);
    const old = values.get(key);
    if (!old) {
      values.set(key, { ...row });
      continue;
    }
    old.strata_metrics = combineStrata(old.strata_metrics, row.strata_metrics);
    old.delivery_counts = mergeCounts(old.delivery_counts, row.delivery_counts);
    old.attempts += row.attempts;
    old.measured += row.measured;
    old.complete =
      old.complete === undefined || row.complete === undefined
        ? undefined
        : old.complete + row.complete;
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
  const sum = (
    field: Exclude<keyof Comparison, "project_id" | "gaps" | "method">,
  ) => scope.reduce((n, r) => n + (r[field] ?? 0), 0);
  const current = scope.every((r) => r.method === 2);
  const matched = current ? sum("matched") : 0;
  const gapLabels: Record<Gap, string> = {
    retention: t(
      "После очистки нельзя проверить решение",
      "Decision unverifiable after cleanup",
    ),
    retry: t(
      "Не подтверждена связь повторных запусков",
      "Unverified retry chain",
    ),
    history: t("Нет снимка в старой записи", "No historical snapshot"),
    scope: t("Не подтверждены условия задачи", "Unverified task conditions"),
    model: t("Модель неизвестна или менялась", "Unknown or changed model"),
    environment: t(
      "Среда неизвестна или менялась",
      "Unknown or changed environment",
    ),
    usage: t(
      "Неполный учёт попыток или ревью",
      "Incomplete attempt or review records",
    ),
    outcome: t("Нет проверенного решения", "Unverified outcome"),
    small: t(
      "Меньше трёх принятых с одной из сторон",
      "Fewer than three accepted on one side",
    ),
  };
  const gaps = (Object.keys(gapLabels) as Gap[])
    .map((key) => ({
      key,
      count: scope.reduce((n, r) => n + (r.gaps?.[key] ?? 0), 0),
    }))
    .filter((g) => g.count > 0);
  const delta = sum("baseline") - sum("actual");
  function total(entries: ModelUsageRow[]) {
    const measured = entries
      .flatMap((r) => [r.input_tokens, r.output_tokens])
      .filter((n): n is number => n != null);
    return measured.length ? number(measured.reduce((a, b) => a + b, 0)) : "—";
  }
  const all = rows.map(([, r]) => r);
  const models = modelCoverage(all);
  const known = all.reduce((n, r) => n + r.measured, 0);
  const complete = all.every((row) => row.complete !== undefined)
    ? all.reduce((n, row) => n + (row.complete ?? 0), 0)
    : null;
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
            {complete === null
              ? t("Есть замеры", "With measurements")
              : t("Полные замеры", "Complete measurements")}{" "}
            · {number(complete ?? known)}/{number(attempts)}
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
            {!matched || !delta
              ? t("Эффект делегирования · Codex", "Delegation impact · Codex")
              : delta < 0
                ? t(
                    "Доп. расход Codex · оценка",
                    "Extra Codex usage · estimate",
                  )
                : t("Экономия Codex · оценка", "Codex savings · estimate")}
          </small>
          <strong>
            {matched
              ? "≈ " + number(Math.abs(delta))
              : current
                ? t("Мало данных", "Insufficient data")
                : t("Обновите службу", "Update service")}
          </strong>
          <small>
            {current ? (
              <>
                {t("Сопоставлено из закрытых", "Matched of closed")} · {matched}
                /{sum("closed")}
              </>
            ) : (
              t("Нужен новый расчёт", "Updated calculation required")
            )}
          </small>
        </div>
      </div>
      {all.some((r) => r.source === "chat") && (
        <small>
          {t(
            "Учтены попытки воркеров и завершённые ходы чата. Прерванные ходы без события завершения сюда не входят.",
            "Includes worker attempts and completed chat turns. Interrupted turns without a completion event are excluded.",
          )}
        </small>
      )}
      {all.some((r) => r.source !== "worker" && r.source !== "chat") && (
        <p data-consultation-note>
          {t(
            "Локальные консультации показаны отдельно. Авторазбор P100 с привязкой к задаче также входит в её полный расход. Эти отчёты нельзя складывать. Каждый повтор учтён как ещё одна попытка. В режиме управления в итог входят и консультации лаборатории. У старых обращений могут отсутствовать модель и счётчики.",
            "Local consultations are shown separately. Linked P100 triage also counts towards task lifecycle costs. Do not add these reports together. Each retry counts as another attempt. In control mode, totals also include lab consultations. Earlier calls may lack model and usage data.",
          )}
        </p>
      )}
      {complete !== null && attempts > 0 && (
        <p data-usage-coverage>
          {t("Полные замеры", "Complete measurements")} {number(complete)}
          {" · "}
          {t("Частичные", "Partial")} {number(known - complete)}
          {" · "}
          {t("Без счётчиков", "Unreported")} {number(attempts - known)}
        </p>
      )}
      {(complete ?? known) < attempts && (
        <p>
          {t(
            "В итог входят известные токены, включая сбои. При неполных замерах фактический расход может быть выше. Прочерк означает отсутствие данных.",
            "Reported totals include failed attempts. Actual usage may be higher with partial measurements. A dash means no data.",
          )}
        </p>
      )}
      {models.attempts > 0 && (
        <details data-model-coverage>
          <summary>
            {t("Модель указана клиентом", "Client model identified")} ·{" "}
            {number(models.identified)}/{number(models.attempts)}{" "}
            {t("попыток", "attempts")}
            {models.mismatch > 0 && (
              <strong>
                {" "}
                · {t("Расхождения", "Mismatches")} · {number(models.mismatch)}
              </strong>
            )}
          </summary>
          <p>
            {t("Несколько моделей", "Multiple models")} · {number(models.mixed)}{" "}
            · {t("Нет наблюдения", "Not observed")} · {number(models.missing)}
          </p>
          <p>
            {t(
              "Учитываем выбор CLI Kimi, модель в запросе Strata и проверенные события запросов Codex. Они показывают выбор клиента. Сервер может использовать другую модель. Расход смешанной попытки учитывается один раз без разбивки по моделям.",
              "We check Kimi CLI selection, Strata HTTP requests and reconciled Codex hooks. The server may use a different model. Mixed attempts count once without splitting usage between models.",
            )}
          </p>
        </details>
      )}
      {rows.map(([key, row]) => {
        const m = row.strata_metrics;
        if (row.provider !== "strata" || !m) return null;
        return (
          <details key={key} data-strata-usage={row.source}>
            <summary>
              {t("Strata · контекст и остановки", "Strata · context and stops")}{" "}
              · {sourceLabel(row.source, t)} ·{" "}
              {row.attribution ? modelSummary(row.attribution, t) : row.model} ·{" "}
              {number(m.attempts)}/{number(row.attempts)}{" "}
              {t("попыток с диагностикой", "attempts instrumented")}
            </summary>
            <div className="token-summary">
              <div>
                <small>
                  {t("Попытки POST / ответы", "POST attempts / replies")}
                </small>
                <strong>
                  {number(m.posts)} / {number(m.replies)}
                </strong>
                <small>
                  {t("Лимит ответа", "Output limit")} · {number(m.length_stops)}
                </small>
                <small>
                  {t(
                    "Вызов инструмента на последнем ходу",
                    "Tool request on final turn",
                  )}{" "}
                  · {number(m.final_tool_requests)}
                </small>
              </div>
              <div>
                <small>
                  {t("Пик оценки запроса, Б", "Peak request estimate, B")}
                </small>
                <strong>
                  {number(m.budget_peak)} / {number(27648)}
                </strong>
                <small>
                  {t("Отказы по размеру до POST", "Size refusals before POST")}{" "}
                  · {number(m.budget_refusals)}
                </small>
              </div>
              <div>
                <small>
                  {t("Страницы файлов после очистки", "Sanitized file pages")}
                </small>
                <strong>
                  {number(m.pages)} · {number(m.page_bytes)} {t("Б", "B")}
                </strong>
                <small>
                  {t("Без попытки отправки", "No POST attempted")} ·{" "}
                  {number(m.pending_pages)} · {number(m.pending_bytes)}{" "}
                  {t("Б", "B")}
                </small>
              </div>
              <div>
                <small>
                  {t(
                    "Из выходных токенов на рассуждение",
                    "Reasoning within output tokens",
                  )}
                </small>
                <strong>{number(m.reasoning_tokens)}</strong>
                <small>
                  {t("Ответы со счётчиком", "Replies reporting this field")} ·{" "}
                  {number(m.reasoning_reports)}/{number(m.replies)}
                </small>
              </div>
            </div>
            <small>
              {t(
                "Оценка размера включает запас на сообщения. Попытка POST не подтверждает доставку. Прочерк означает отсутствие данных.",
                "Size estimates include message overhead. Attempted POSTs do not confirm delivery. A dash means no data.",
              )}
            </small>
          </details>
        );
      })}
      <details data-delegation>
        <summary>
          {t("Как считается экономия", "How savings are estimated")}
        </summary>
        {current && (sum("closed") > 0 || sum("control_closed") > 0) && (
          <>
            <p>
              {t(
                "Учтённые токены Codex за закрытые задачи разработки и анализа",
                "Observed Codex tokens for all closed development and analysis jobs",
              )}
            </p>
            <ul>
              {(["control_", ""] as const).map((prefix) => {
                const count = sum(`${prefix}closed`);
                const covered = sum(`${prefix}covered`);
                const knownTokens = sum(`${prefix}observed`);
                if (!count) return null;
                return (
                  <li key={prefix}>
                    {prefix
                      ? t("Сначала Codex", "Codex first")
                      : t("Сначала другой агент", "Another agent first")}{" "}
                    ·{" "}
                    <b>
                      {knownTokens || covered === count
                        ? number(knownTokens)
                        : "—"}
                    </b>
                    {" · "}
                    {t("Полный учёт Codex", "Complete Codex records")} {covered}
                    /{count}
                  </li>
                );
              })}
            </ul>
            <small>
              {t(
                "Объёмы работы различаются. Для оценки используем только сопоставимые группы. Отдельные локальные пробы, скрипты и задания с закрытым набором входов исключены.",
                "Workloads differ. Only matched groups contribute to the estimate. Local probes, scripts and closed-input jobs are excluded.",
              )}
            </small>
          </>
        )}
        {current && sum("requested_codex") > 0 && (
          <p>
            {t(
              "Модель запроса Codex известна",
              "Identified Codex request model",
            )}{" "}
            · {number(sum("requested_codex"))}{" "}
            {t(
              "· CLI сообщил имя при отправке запроса. Серверную версию весов по этим данным определить нельзя. При смене маршрута расход остаётся без привязки к модели.",
              "· The CLI reported the requested model. This does not identify server weights. Rerouted usage remains unattributed.",
            )}
          </p>
        )}
        {current && sum("unknown_codex") > 0 && (
          <p>
            {t("Попытки без названия модели Codex", "Missing Codex model ID")} ·{" "}
            {number(sum("unknown_codex"))}{" "}
            {t(
              "· Счётчики остаются в расходе. Для сравнения нужно установить модель назначения или запроса.",
              "attempts. Reported tokens remain in the totals. Estimates need an identified model.",
            )}
          </p>
        )}
        {matched > 0 && (
          <div className="scroll">
            <table>
              <caption>
                {t("Сопоставимые группы", "Matched groups")} · {sum("groups")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">
                    {t("Первое назначение", "Initial assignment")}
                  </th>
                  <th scope="col">
                    {t("Принято / закрыто", "Accepted / closed")}
                  </th>
                  <th scope="col">
                    {t(
                      "Токены Codex на одинаковое число результатов",
                      "Codex tokens for equal output counts",
                    )}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Codex</th>
                  <td>
                    {sum("direct_accepted")} / {sum("direct_closed")}
                  </td>
                  <td>
                    {t("Оценка", "Estimate")} · {number(sum("baseline"))}
                  </td>
                </tr>
                <tr>
                  <th scope="row">{t("Другой агент", "Another agent")}</th>
                  <td>
                    {sum("accepted")} / {matched}
                  </td>
                  <td>
                    {t("Замер", "Measured")} · {number(sum("actual"))}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {current && gaps.length > 0 && (
          <>
            <p>
              {t(
                "Почему задачи исключены. У одной задачи может быть несколько причин.",
                "Excluded tasks may have multiple reasons.",
              )}
            </p>
            <ul>
              {gaps.map(({ key, count }) => (
                <li key={key}>
                  {gapLabels[key]} · {number(count)}
                </li>
              ))}
            </ul>
          </>
        )}
        <p>
          {t(
            "Для каждой группы берём все токены воркера Codex при прямом назначении, делим на число принятых результатов и умножаем на число принятых после делегирования. Вычитаем фактический расход Codex при делегировании. Учитываем сбои, смену исполнителя и связанные проверки.",
            "For each group, divide all Codex worker tokens on direct assignments by accepted results. Multiply by accepted delegations, then subtract observed Codex usage on delegations. Failures, takeovers and linked reviews count.",
          )}
        </p>
        <p>
          {t(
            "Нужны минимум три принятых результата с каждой стороны при сопоставимых условиях проекта, ревизии и области работы. У каждого исполнителя проверяем модель и среду. Оценка относится только к сопоставленным задачам. Чат, ручные проверки и расход других агентов в неё не входят. По ней нельзя определить деньги или остаток подписки.",
            "Both sides need at least three accepted results under comparable project conditions, revision and file scope. We check model and environment per provider. The estimate excludes unmatched jobs, chat, manual checks and other agents’ usage. It cannot establish cost or remaining quota.",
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
                      {sourceLabel(row.source, t)}
                    </strong>
                    <small>
                      {row.attribution
                        ? modelSummary(row.attribution, t)
                        : row.model === "UNKNOWN"
                          ? t("Модель неизвестна", "Unknown model")
                          : row.model_source === "request"
                            ? t("Модель запроса", "Requested model") +
                              " · " +
                              row.model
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
                      ? t("завершённых ходов", "completed turns")
                      : t("попыток", "attempts")}
                    {row.delivery_counts && (
                      <small className="delivery-counts">
                        {deliverySummary(row.delivery_counts, t)}
                      </small>
                    )}
                    {row.complete !== undefined &&
                      row.complete < row.measured && (
                        <small>
                          {t("Частичные", "Partial")} ·{" "}
                          {number(row.measured - row.complete)}
                        </small>
                      )}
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

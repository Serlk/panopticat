import { useEffect, useRef, useState } from "react";
import { api, duration, type Project, type T } from "./api";
import { Picker } from "./Picker";
import { CenterFields, dateTime } from "./centerParts";
import { searchMatcher } from "./filter";
import type { WorkflowComponent } from "./labModel";

type Part = Omit<
  WorkflowComponent,
  "tokens" | "review_tokens" | "failed_tokens"
> & {
  tokens: number | null;
  review_tokens: number | null;
  failed_tokens: number | null;
  observed_model: number;
  lower?: number | null;
  upper?: number | null;
  per_accepted?: number | null;
  model_only_per_accepted?: number;
};
type Side = {
  objectives: number;
  accepted: number;
  open: number;
  unjudged: number;
  settled: number;
  first_pass: number;
  reworked: number;
  switched: number;
  retries: number;
  reviews: number;
  covered: number;
  eligibility?: { ready: number; gaps: Record<string, number> };
  rollbacks: number;
  proposals: number;
  retained?: number;
  retention_gaps?: number;
  acceptance_interval: [number | null, number | null];
  acceptance_seconds: { p50: number | null; samples: number };
  components: Part[];
};
type Contributions = Record<
  "initial" | "repeat" | "review" | "diagnostic" | "acceptance",
  number
>;
type Delta = {
  provider: string;
  model: string;
  change: number;
  contributions?: Contributions;
  sensitivity?:
    | "MINIMUM"
    | "ZERO"
    | "ZERO_CAN_MOVE"
    | "SAME_SIGN"
    | "CAN_VANISH"
    | "CAN_REVERSE";
};
type FixedMix =
  | {
      status:
        | "DIFFERENT_ASSIGNMENTS"
        | "DIFFERENT_ENVIRONMENTS"
        | "UNVERIFIED_DIAGNOSTIC"
        | "SPARSE";
    }
  | {
      status: "ESTIMATE";
      strata: number;
      previous_acceptance: number;
      estimated_acceptance: number;
      components: (Delta & { previous: number; estimate: number })[];
    };
type Group = {
  fixed_mix?: FixedMix;
  category: string;
  kind: string;
  complexity: string;
  previous: Side;
  current: Side;
  gaps: string[];
  deltas: Delta[];
};
type Comparison = {
  version: number;
  observed_at: number;
  start: number;
  middle: number;
  end: number;
  minimum: number;
  minimum_accepted: number;
  projects: {
    project: string;
    incomplete: boolean;
    groups: Group[];
    background: {
      purpose: string;
      period: number;
      components: Part[];
      gaps: string[];
    }[];
  }[];
};

function fmt(x: number | null | undefined, t: T) {
  return x == null
    ? "—"
    : x.toLocaleString(t("ru-RU", "en-GB"), { maximumFractionDigits: 2 });
}
function interval(c: Side, t: T) {
  const [lo, hi] = c.acceptance_interval;
  return lo == null || hi == null
    ? "—"
    : fmt(100 * lo, t) + "–" + fmt(100 * hi, t) + "%";
}
function rate(a: number, n: number, t: T) {
  return n ? fmt((100 * a) / n, t) + "%" : "—";
}
function cost(p: Part, t: T) {
  if (p.per_accepted != null) return fmt(p.per_accepted, t);
  if (p.lower == null) return "—";
  if (p.upper == null) return "≥ " + fmt(p.lower, t);
  return fmt(p.lower, t) + " – " + fmt(p.upper, t);
}
function signed(n: number, t: T) {
  const value =
    n !== 0 && Math.abs(n) < 0.005
      ? n.toLocaleString(t("ru-RU", "en-GB"), {
          notation: "scientific",
          maximumSignificantDigits: 2,
        })
      : fmt(n, t);
  return (n > 0 ? "+" : "") + value;
}

function Sensitivity({ item, t }: { item: Delta; t: T }) {
  const check = item.sensitivity;
  if (!check) return null;
  const labels = {
    MINIMUM: t(
      "После исключения одной задачи данных может стать меньше необходимого минимума.",
      "Removing one objective may put the sample below the minimum.",
    ),
    SAME_SIGN: t(
      "Направление изменения сохраняется без любой одной задачи.",
      "Removing any single objective preserves the direction.",
    ),
    CAN_VANISH: t(
      "Без одной задачи разница может исчезнуть.",
      "Removing one objective can erase the difference.",
    ),
    CAN_REVERSE: t(
      "Без одной задачи направление изменения может смениться.",
      "Removing one objective can reverse the direction.",
    ),
    ZERO: t(
      "Без любой одной задачи разница остаётся нулевой.",
      "The difference stays at zero after any single removal.",
    ),
    ZERO_CAN_MOVE: t(
      "Без одной задачи нулевая разница может стать ненулевой.",
      "Removing one objective can break the tie.",
    ),
  };
  if (!Object.hasOwn(labels, check)) return null;
  return (
    <small
      className="lab-sensitivity"
      data-caution={["CAN_VANISH", "CAN_REVERSE", "ZERO_CAN_MOVE"].includes(
        check,
      )}
    >
      {labels[check]}
    </small>
  );
}

function CostBreakdown({
  item,
  estimated = false,
  t,
}: {
  item: Delta;
  estimated?: boolean;
  t: T;
}) {
  const stages: [keyof Contributions, string][] = [
    ["initial", t("Первые попытки", "First attempts")],
    ["repeat", t("Последующие попытки", "Later attempts")],
    ["review", t("Связанное ревью", "Linked reviews")],
    ["diagnostic", t("Диагностика P100", "P100 diagnostics")],
    ["acceptance", t("Доля принятых задач", "Acceptance rate")],
  ];
  const c = item.contributions;
  if (
    !c ||
    !Number.isFinite(item.change) ||
    !stages.every(([key]) => Number.isFinite(c[key]))
  )
    return null;
  const scale = Math.max(...stages.map(([k]) => Math.abs(c[k])));
  const total = stages.reduce((s, [k]) => s + c[k], 0);
  if (
    !Number.isFinite(total) ||
    Math.abs(total - item.change) > Math.max(1, scale) * Number.EPSILON * 16
  )
    return null;
  return (
    <details className="lab-cost-breakdown">
      <summary>
        {estimated
          ? t("Из чего складывается оценка", "Estimated contributions")
          : t("Из чего складывается разница", "Change breakdown")}
      </summary>
      <small className="lab-caption">
        {t(
          "Вклад в изменение расхода на принятый результат · токены · своя шкала для каждой модели",
          "Contribution to the change in tokens per accepted outcome · separate scale per model",
        )}
      </small>
      <dl>
        {stages.map(([key, label]) => {
          const n = c[key];
          const width = scale ? (Math.abs(n) / scale) * 50 : 0;
          return (
            <div key={key} data-cost-stage={key}>
              <dt>{label}</dt>
              <dd>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 100 12"
                  preserveAspectRatio="none"
                >
                  <line
                    x1="50"
                    x2="50"
                    y1="0"
                    y2="12"
                    stroke="var(--muted)"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x={n < 0 ? 50 - width : 50}
                    y="2"
                    width={width}
                    height="8"
                    fill={n < 0 ? "var(--blue)" : "var(--warn, #c68925)"}
                  />
                </svg>
                <span>{signed(n, t)}</span>
              </dd>
            </div>
          );
        })}
      </dl>
      {item.sensitivity && item.sensitivity !== "MINIMUM" && (
        <p className="lab-caption">
          {t(
            "Для проверки направления по очереди исключается целая задача вместе с попытками, ревью и диагностикой. Эта проверка не определяет статистическую значимость.",
            "The direction check omits one whole objective at a time, including attempts, reviews and diagnostics. It does not measure statistical significance.",
          )}
        </p>
      )}
      <small className="lab-caption">
        {t(
          "Минус снижает показатель, плюс увеличивает. К последующим попыткам относятся и выполнение после плана SAFE, и смена исполнителя. Последняя строка показывает влияние доли принятых задач при среднем расходе за два периода. Это расчёт, причины изменений он не устанавливает.",
          "Negative values reduce the metric. Positive values increase it. Later attempts include execution after a SAFE plan and provider handoffs. The last row uses average spend across both periods to isolate the acceptance rate term. This calculation does not establish cause.",
        )}
      </small>
    </details>
  );
}

function AdjustedCost({ result, t }: { result: FixedMix; t: T }) {
  if (result.status !== "ESTIMATE") {
    const reason = {
      DIFFERENT_ASSIGNMENTS: t(
        "Состав групп различается между периодами.",
        "Some assignments have no match across periods.",
      ),
      DIFFERENT_ENVIRONMENTS: t(
        "Условия выполнения или ревью различаются внутри групп.",
        "Execution or review environments differ within assignment groups.",
      ),
      UNVERIFIED_DIAGNOSTIC: t(
        "Для части запросов P100 неизвестна среда выполнения.",
        "Some P100 diagnostics lack runtime evidence.",
      ),
      SPARSE: t(
        "В отдельных группах мало оценённых или принятых задач.",
        "Some groups have too few settled or accepted outcomes.",
      ),
    };
    return <small>{reason[result.status]}</small>;
  }
  return (
    <div className="lab-record" data-fixed-mix>
      <strong>
        {t(
          "При составе задач прошлого периода",
          "At the previous workload mix",
        )}
      </strong>
      <small>
        {t("Сопоставимых групп", "Matched groups")} · {result.strata} ·{" "}
        {t("Доля принятых", "Acceptance")}{" "}
        {rate(result.previous_acceptance, 1, t)} →{" "}
        {rate(result.estimated_acceptance, 1, t)}
      </small>
      {result.components.map((p) => (
        <div key={p.provider + "/" + p.model}>
          <b>
            {p.provider} · {p.model}
          </b>
          <div>
            {t("Токены на принятый результат", "Tokens per accepted outcome")} ·{" "}
            {fmt(p.previous, t)} → <strong>{fmt(p.estimate, t)}</strong> (Δ{" "}
            {signed(p.change, t)})
          </div>
          <Sensitivity item={p} t={t} />
          <CostBreakdown item={p} estimated t={t} />
        </div>
      ))}
      <small>
        {t(
          "Справа расчётная оценка для прежних долей назначений. Фактические значения ниже. Причина изменения неизвестна.",
          "Right-hand values are estimates using earlier assignment shares. Observations follow below. The cause of any change is unknown.",
        )}
      </small>
    </div>
  );
}

function Components({ parts, t }: { parts: Part[]; t: T }) {
  return (
    <>
      {parts.map((p) => (
        <div className="lab-record" key={p.provider + "/" + p.model}>
          <strong>
            {p.provider} · {p.model}
            {p.provider === "p100" && (
              <small>
                {t("Авторазбор ошибок", "Automatic failure triage")}
              </small>
            )}
          </strong>
          {p.model_only_per_accepted != null &&
          Number.isFinite(p.model_only_per_accepted) &&
          p.complete === p.attempts ? (
            <div className="lab-model-only">
              {t(
                "Только эта модель на принятый результат",
                "This model only per accepted outcome",
              )}{" "}
              <b>{fmt(p.model_only_per_accepted, t)}</b>
              <small>
                {t(
                  "У других моделей неполные счётчики. Общая разница скрыта.",
                  "Other models have incomplete counts. Overall change withheld.",
                )}
              </small>
            </div>
          ) : (
            "per_accepted" in p && (
              <div>
                {t(
                  "Токены на принятый результат",
                  "Tokens per accepted outcome",
                )}{" "}
                <b>{cost(p, t)}</b>
              </div>
            )
          )}
          <small>
            {t("Известно токенов", "Known tokens")} · {fmt(p.tokens, t)} ·{" "}
            {t("полные замеры", "full counts")} {p.complete}/{p.attempts} ·{" "}
            {t("частичные", "partial")} {p.reported - p.complete} ·{" "}
            {t("нет данных", "missing")} {p.attempts - p.reported}
          </small>
          <small>
            {p.provider === "p100"
              ? t("Модель подтверждена", "Model confirmed")
              : t("Модель видна в запросе", "Model observed on request")}{" "}
            · {p.observed_model}/{p.attempts}
          </small>
          {p.provider === "p100" && p.runtime_reports != null && (
            <small>
              {t("Среда известна", "Runtime recorded")} · {p.runtime_reports} /{" "}
              {p.attempts}
            </small>
          )}
          {!!p.reviews && (
            <small>
              {t("Из них на ревью", "Of which review tokens")} ·{" "}
              {fmt(p.review_tokens, t)} ({p.review_reported}/{p.reviews})
            </small>
          )}
          {!!p.failed && (
            <small>
              {t("На неудачные попытки", "Failed attempt tokens")} ·{" "}
              {fmt(p.failed_tokens, t)} ({p.failed_reported}/{p.failed})
            </small>
          )}
        </div>
      ))}
    </>
  );
}
function WindowStats({
  side: s,
  title,
  t,
}: {
  side: Side;
  title: string;
  t: T;
}) {
  return (
    <div className="lab-record">
      <strong>{title}</strong>
      {s.objectives === 0 ? (
        <small>{t("Нет задач", "No objectives")}</small>
      ) : (
        <>
          <CenterFields
            entries={[
              [
                t("Принято из оценённых", "Accepted / settled"),
                s.accepted + " / " + s.settled,
              ],
              [
                t("Интервал Уилсона 95%", "95% Wilson interval"),
                interval(s, t),
              ],
              [
                t("С первого раза", "First pass"),
                rate(s.first_pass, s.settled, t),
              ],
              [
                t("Доработка или повтор", "Reworked or retried"),
                rate(s.reworked, s.objectives, t),
              ],
              [
                t("В работе / без оценки", "Open / unrated"),
                s.open + " / " + s.unjudged,
              ],
              [
                t("Полный учёт затрат", "Full cost coverage"),
                s.covered + " / " + s.objectives,
              ],
              [
                t("До принятия, медиана", "Median to acceptance"),
                s.acceptance_seconds.p50 == null
                  ? "—"
                  : duration(s.acceptance_seconds.p50) +
                    " · n=" +
                    s.acceptance_seconds.samples,
              ],
              [t("Смена исполнителя", "Provider changes"), s.switched],
            ]}
          />
          {s.eligibility && (
            <div className="lab-eligibility">
              <strong>
                {t(
                  "Задачи с данными для сравнения",
                  "Objectives with comparable records",
                )}{" "}
                · {s.eligibility.ready} / {s.objectives}
              </strong>
              {s.eligibility.ready < s.objectives && (
                <>
                  <small>
                    {Object.entries(gapLabels(t))
                      .filter(([key]) => (s.eligibility?.gaps[key] ?? 0) > 0)
                      .map(
                        ([key, label]) =>
                          label + " · " + s.eligibility?.gaps[key],
                      )
                      .join(" / ")}
                  </small>
                  <small className="lab-caption">
                    {t(
                      "У задачи может быть несколько причин. Для сравнения нужна вся группа.",
                      "Reasons can overlap. Comparison requires the whole group.",
                    )}
                  </small>
                </>
              )}
            </div>
          )}
          <small>
            {t("Повторы", "Retries")} {s.retries} · {t("ревью", "reviews")}{" "}
            {s.reviews} · {t("откаты", "rollbacks")} {s.rollbacks}
          </small>
          {!!s.retained && (
            <small>
              {t(
                "Подтверждённые оценки после очистки",
                "Verified ratings after cleanup",
              )}{" "}
              · {s.retained}
            </small>
          )}
          {!!s.retention_gaps && (
            <small>
              {t("Без подтверждения после очистки", "Unverified after cleanup")}{" "}
              · {s.retention_gaps}
            </small>
          )}
          {!!s.proposals && (
            <small>
              {t(
                "Принятые предложения без интеграции",
                "Accepted proposals without integration",
              )}{" "}
              · {s.proposals}
            </small>
          )}
          <Components parts={s.components} t={t} />
        </>
      )}
    </div>
  );
}

function gapLabels(t: T): Record<string, string> {
  return {
    small: t("малая выборка", "small sample"),
    usage: t("неполные счётчики", "incomplete counters"),
    ledger: t("неполная история", "incomplete ledger"),
    scope: t("неизвестны условия назначения", "unknown assignment"),
    model: t("модель не определена", "model unknown"),
    environment: t("среда неизвестна", "environment unknown"),
    mix: t(
      "изменилось распределение задач, моделей или сред",
      "work, model or runtime mix changed",
    ),
    open: t("есть незавершённые задачи", "open objectives"),
    unjudged: t("нет решения", "missing decision"),
  };
}

function Results({
  report,
  projects,
  t,
  query,
}: {
  report: Comparison;
  projects: Project[];
  t: T;
  query: string;
}) {
  const gaps = gapLabels(t);
  const purpose: Record<string, string> = {
    TRIAGE: t("Сортировка", "Triage"),
    SKILL_DUPLICATE_REVIEW: t("Сверка навыков", "Skill comparison"),
    RAG_ADVISOR: t("Советник RAG", "RAG advisor"),
    ORDER_FALLBACK: t("Разбор доски", "Board review"),
    REVIEW: t("Отдельное ревью", "Standalone review"),
    UNLINKED: t("Ревью без связи", "Unlinked review"),
    UNKNOWN: t("Неизвестно", "Unknown"),
  };
  const match = searchMatcher(query);
  const day = (n: number) => new Date(n * 1000).toISOString().slice(0, 10);
  const titles = [
    day(report.start) + " — " + day(report.middle - 1),
    day(report.middle) + " — " + day(report.end - 1),
  ];
  return (
    <>
      <small className="lab-caption">
        {titles.join(" / ")} UTC · {t("Снимок", "Snapshot")}{" "}
        {dateTime(report.observed_at)}
      </small>
      {report.projects.map((row) => {
        const title =
          projects.find((p) => p.id === row.project)?.name || row.project;
        const groupRows = row.groups.filter((g) =>
          match(
            title,
            row.project,
            g.category,
            g.kind,
            g.complexity,
            ...[...g.previous.components, ...g.current.components].flatMap(
              (p) => [p.provider, p.model],
            ),
          ),
        );
        const other = row.background.filter((b) =>
          match(
            title,
            row.project,
            b.purpose,
            purpose[b.purpose],
            ...b.components.flatMap((p) => [p.provider, p.model]),
          ),
        );
        return (
          <article
            className="lab-record"
            key={row.project}
            data-period-project={row.project}
          >
            <strong>
              {title} · {row.project}
            </strong>
            {row.incomplete && (
              <small>
                {t(
                  "Есть разрыв в истории. Сравнение расходов отключено.",
                  "Ledger gap. Cost comparisons disabled.",
                )}
              </small>
            )}
            {!groupRows.length && !other.length && (
              <small>
                {t(
                  "За эти периоды нет подходящих записей с проверенной привязкой.",
                  "No matching records with verified bindings in these periods.",
                )}
              </small>
            )}
            {groupRows.map((g) => (
              <details key={[g.category, g.kind, g.complexity].join("/")}>
                <summary>
                  {g.category} · {g.kind} · {g.complexity} ·{" "}
                  {t("Принято", "Accepted")} {g.previous.accepted} →{" "}
                  {g.current.accepted}
                </summary>
                {g.gaps.length > 0 ? (
                  <p className="lab-caption">
                    {t("Прямая разница недоступна", "Direct delta unavailable")}{" "}
                    · {g.gaps.map((key) => gaps[key] || key).join(", ")}
                  </p>
                ) : (
                  g.deltas.map((d) => (
                    <div
                      className="lab-record"
                      key={d.provider + "/" + d.model}
                    >
                      <strong>
                        {d.provider} · {d.model} · Δ {signed(d.change, t)}{" "}
                        {t(
                          "токенов на принятый результат",
                          "tokens per accepted outcome",
                        )}
                      </strong>
                      <Sensitivity item={d} t={t} />
                      <CostBreakdown item={d} t={t} />
                    </div>
                  ))
                )}
                {g.fixed_mix && <AdjustedCost result={g.fixed_mix} t={t} />}
                <div className="lab-cards">
                  <WindowStats side={g.previous} title={titles[0]} t={t} />
                  <WindowStats side={g.current} title={titles[1]} t={t} />
                </div>
              </details>
            ))}
            {other.length > 0 && (
              <details>
                <summary>
                  {t(
                    "Фоновые и отдельные работы",
                    "Background and standalone jobs",
                  )}
                </summary>
                <div className="lab-cards">
                  {other.map((o) => (
                    <div className="lab-record" key={o.purpose + o.period}>
                      <b>
                        {purpose[o.purpose] || o.purpose} · {titles[o.period]}
                      </b>
                      {o.gaps.length > 0 && (
                        <small>
                          {o.gaps.map((k) => gaps[k] || k).join(", ")}
                        </small>
                      )}
                      <Components parts={o.components} t={t} />
                    </div>
                  ))}
                </div>
              </details>
            )}
          </article>
        );
      })}
      <details>
        <summary>{t("Условия сравнения", "Comparison rules")}</summary>
        <p>
          {t(
            "Каждая исходная задача относится к дате постановки. В её расход входят все повторы, отказы и связанные ревью до момента снимка. Текущие оценки могут измениться. Доля принятых результатов и доля успешных первых попыток рассчитаны по оценённым исходам, доработки по всем исходным задачам. Принятое предложение без интеграции учитывается отдельно и не считается принятой правкой.",
            "Cohorts follow original submission dates. Costs include retries, failures and linked reviews through the snapshot. Outcomes can change. Acceptance and first pass use settled outcomes, rework uses all objectives. Accepted proposals without integration count separately and do not qualify as integrated changes.",
          )}
        </p>
        <p>
          {t(
            "После очистки учитываются положительные и отрицательные решения, если подтверждена связь с исходной задачей и её ревизией. Для автоматической оценки нужна также запись ревью. При потере подтверждения расход остаётся видимым, исход считается неизвестным.",
            "After cleanup, both positive and negative ratings require evidence tied to the original task and revision. Automated decisions also require the linked review. Missing evidence leaves the outcome unknown and costs visible.",
          )}
        </p>
        <p>
          {t(
            "Изменение расходов видно при полном учёте и одинаковом составе групп. Минимум оценённых и принятых за каждый период",
            "Delta requires complete accounting and matched groups. Minimum settled and accepted per period",
          )}{" "}
          · {report.minimum} / {report.minimum_accepted}.{" "}
          {t(
            "Различия не доказывают экономию. Границы затрат отражают недостающие данные. Интервал Уилсона относится только к доле принятых.",
            "Differences do not establish savings. Cost bounds reflect missing evidence. Wilson intervals apply only to acceptance.",
          )}
        </p>
        <p>
          {t(
            "Если набор групп и доли сред внутри них совпадают, а доли назначений изменились, берём прежнее число задач каждой группы и умножаем на её новые средние расходы и новую долю принятых. Делим сумму расходов на ожидаемое число принятых. Пороги выше нужны в каждой группе обоих периодов. Непарные группы не отбрасываем, при их наличии оценку скрываем.",
            "When groups and runtime shares within them match but assignment shares differ, multiply each earlier group size by its new mean cost and acceptance rate. Divide the sum of costs by expected acceptances. The thresholds above apply to every group in both periods. An unmatched group blocks the estimate.",
          )}
        </p>
      </details>
    </>
  );
}

type Props = {
  project: string;
  projects: Project[];
  csrf: string;
  t: T;
  query: string;
};
export function LabPeriods({ project, projects, csrf, t, query }: Props) {
  const [extra, setExtra] = useState<string[]>([]),
    [days, setDays] = useState(30),
    [lag, setLag] = useState(7);
  const [result, setReport] = useState<{
      signature: string;
      data: Comparison;
    }>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const request = useRef<AbortController | null>(null);
  const available = projects.filter((p) => !p.archived && p.allowed);
  const ids = [...(project ? [project] : []), ...extra];
  const permitted =
    ids.length > 0 && ids.every((id) => available.some((p) => p.id === id));
  const signature = JSON.stringify([ids, days, lag, permitted]);
  const report = result?.signature === signature ? result.data : undefined;
  useEffect(() => {
    setReport(undefined);
    setError(false);
    setBusy(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [signature, csrf]);
  async function load() {
    if (!csrf || busy || !permitted) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setError(false);
    setReport(undefined);
    try {
      const data = await api<Comparison>(
        "lab/periods/compare",
        { projects: ids, days, lag },
        csrf,
        c.signal,
      );
      if (
        data.version !== 1 ||
        JSON.stringify(data.projects.map((p) => p.project)) !==
          JSON.stringify(ids)
      )
        throw Error();
      if (!c.signal.aborted) setReport({ signature, data });
    } catch {
      if (!c.signal.aborted) setError(true);
    } finally {
      if (request.current === c) setBusy(false);
    }
  }
  const title = t("Сравнение периодов", "Period comparison");
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <h2>{title}</h2>
      <small className="lab-caption">
        {t(
          "До четырёх проектов. Два равных периода по дате первой постановки. Токены каждой модели считаются отдельно.",
          "Up to four projects. Two equal periods by first submission. Token counts are separate for each model.",
        )}
      </small>
      <div className="row wrap">
        {ids.map((id) => (
          <span className="row" key={id}>
            {available.find((p) => p.id === id)?.name || id}
            {id !== project && (
              <button
                type="button"
                aria-label={t("Убрать ", "Remove ") + id}
                onClick={() => setExtra(extra.filter((x) => x !== id))}
              >
                ×
              </button>
            )}
          </span>
        ))}
        {ids.length < 4 && (
          <Picker
            t={t}
            value=""
            label={t("Добавить проект к сравнению", "Add comparison project")}
            options={[
              { value: "", label: t("Добавить проект", "Add project") },
              ...available
                .filter((p) => !ids.includes(p.id))
                .map((p) => ({ value: p.id, label: p.name, detail: p.id })),
            ]}
            onChange={(v) => {
              if (v) setExtra([...extra, v]);
            }}
          />
        )}
      </div>
      <div className="row wrap">
        <label>
          {t("Дней в периоде", "Days per period")}{" "}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 30, 90].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {t("Сколько полных дней пропустить", "Skip recent full days")}{" "}
          <select value={lag} onChange={(e) => setLag(Number(e.target.value))}>
            {[0, 7, 30].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={busy || !permitted || !csrf}
          onClick={() => void load()}
        >
          {busy
            ? t("Считаю…", "Calculating…")
            : t("Сравнить периоды", "Compare periods")}
        </button>
      </div>
      {ids.length > 0 && !permitted && (
        <small role="alert">
          {t(
            "Для сравнения выберите доступные проекты из действующего списка.",
            "Select accessible, active projects for comparison.",
          )}
        </small>
      )}
      {error && (
        <small role="alert">
          {t(
            "Проверить все проекты не удалось. Обновите список или уменьшите выборку.",
            "Could not verify the selection. Refresh the list or select fewer projects.",
          )}
        </small>
      )}
      {report && permitted && (
        <Results report={report} projects={available} t={t} query={query} />
      )}
    </section>
  );
}

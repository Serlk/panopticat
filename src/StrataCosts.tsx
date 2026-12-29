import type { T } from "./api";
import type { StrataPairCosts } from "./labModel";
import { CenterFields } from "./centerParts";
import { searchMatcher } from "./filter";

export function StrataCosts({
  costs,
  query,
  t,
}: {
  costs: StrataPairCosts;
  query: string;
  t: T;
}) {
  const title = t(
    "Затраты на сравнение режимов Strata",
    "Strata comparison costs",
  );
  const count = costs.recorded + costs.interrupted + costs.started;
  const skipped = costs.historical + costs.legacy + costs.invalid;
  const match = searchMatcher(query);
  const heading = [
    title,
    "Strata GPU",
    "compact-32",
    t("Токены и время", "Tokens and timing"),
  ];
  const visible = (["none", "high"] as const).filter(
    (mode) => costs.modes[mode].attempts && match(...heading, mode),
  );
  if (!(count + skipped) || (!visible.length && !match(...heading)))
    return null;
  const format = new Intl.NumberFormat(t("ru", "en"), {
    maximumFractionDigits: 3,
  });
  const unknown = t("нет данных", "unknown");
  const number = (n: number | null) => (n == null ? unknown : format.format(n));
  const coverage = (n: number, d: number) => n + t(" из ", " of ") + d;
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <div className="row wrap lab-title">
        <h2>{title}</h2>
        <small>Strata GPU · Qwen4 Compact · compact-32</small>
      </div>
      <div className="row wrap">
        <span>
          {t("Записано пар", "Recorded cases")} · {costs.recorded}
        </span>
        <span>
          {t("Прервано", "Interrupted")} · {costs.interrupted}
        </span>
        <span>
          {t("Без конечного статуса", "Unresolved")} · {costs.started}
        </span>
        {costs.truncated && (
          <small>
            {t("Последние запуски", "Latest starts")} · {costs.limit}
          </small>
        )}
      </div>
      <div className="lab-cards">
        {visible.map((mode) => {
          const c = costs.modes[mode];
          const tally = (value: typeof c.input_tokens) =>
            number(value.observed) + " · " + coverage(value.reports, c.posts);
          return (
            <article className="lab-record" key={mode} data-strata-cost={mode}>
              <div className="row wrap lab-title">
                <strong>{mode}</strong>
                <span>
                  {t("Вход", "Input")} · {number(c.input_tokens.observed)}
                </span>
                <span>
                  {t("Выход", "Output")} · {number(c.output_tokens.observed)}
                </span>
                <small>
                  {c.ms == null ? unknown : number(c.ms / 1000) + t(" с", " s")}
                </small>
              </div>
              <span>
                {t("Оба счётчика токенов", "Both token counts")} ·{" "}
                {coverage(c.complete, c.posts)} POST
              </span>
              {!!c.unknown_posts && (
                <span>
                  {t("Отправка неизвестна", "Unknown dispatch")} ·{" "}
                  {c.unknown_posts}
                </span>
              )}
              <details>
                <summary>
                  {t("Попытки и полнота данных", "Attempts and coverage")}
                </summary>
                <CenterFields
                  entries={[
                    [t("Вызовы адаптера", "Adapter calls"), c.attempts],
                    [
                      t("Из них коррекции", "Of which corrections"),
                      c.corrections,
                    ],
                    [
                      t("Время измерено", "Timing recorded"),
                      coverage(c.attempts - c.pending, c.attempts),
                    ],
                    [
                      t(
                        "Завершённые ответы транспорта",
                        "Completed transport replies",
                      ),
                      coverage(c.replies, c.posts),
                    ],
                    [
                      t("Входные токены", "Input tokens"),
                      tally(c.input_tokens),
                    ],
                    [
                      t("Из них кэш", "Cached subset"),
                      tally(c.cached_input_tokens),
                    ],
                    [
                      t("Выходные токены", "Output tokens"),
                      tally(c.output_tokens),
                    ],
                    [
                      t("Из них рассуждение", "Reasoning subset"),
                      tally(c.reasoning_tokens),
                    ],
                  ]}
                />
              </details>
            </article>
          );
        })}
      </div>
      {!!skipped && (
        <small>
          {t("Исключены из сумм", "Excluded from totals")} ·{" "}
          {t("архив", "historical")} {costs.historical} ·{" "}
          {t("без журнала", "legacy")} {costs.legacy} ·{" "}
          {t("ошибки проверки", "invalid")} {costs.invalid}
        </small>
      )}
      <small className="lab-caption">
        {t(
          "Только измеренные токены и время вызовов, включая прерванные пары. POST означает попытку отправки. Локальные проверки считаются отдельно от облачных задач и обучения.",
          "Observed tokens and call time only, including interrupted pairs. POST counts dispatch attempts. Local evaluations are separate from cloud tasks and training.",
        )}
      </small>
    </section>
  );
}

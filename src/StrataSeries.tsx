import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";

export type Plan = { key: string; digest: string };
export type Recent = { key: string; at: number };
type Mode = "none" | "high";
type Score = {
  wins: number;
  losses: number;
  both: number;
  neither: number;
  delta: number | null;
  exact_p: number | null;
  wilson95: Record<Mode, [number, number]> | null;
  outcomes: Record<Mode, Record<string, number>>;
};
type Summary = Plan & {
  version: number;
  complete: boolean;
  total: number;
  paired: number;
  missing: number;
  interrupted: number;
  invalid: number;
  started: number;
  miss: number;
  empty_control: number;
  controls: number;
  first_high: number;
  positions: string[];
  first: Score;
  final: Score;
  minimum: number;
  refusals: { first: Score; final: Score };
  matched: { measured: number } & Record<
    Mode,
    {
      ms: number | null;
      input_tokens: number | null;
      output_tokens: number | null;
      latency: { p50: number | null; p95: number | null };
    }
  >;
  spend: Record<
    Mode,
    {
      posts: number;
      unknown_posts: number;
      corrections: number;
      ms: number | null;
      input_tokens: { observed: number | null };
      output_tokens: { observed: number | null };
    }
  >;
};
export async function summary(
  project: string,
  key: string,
  signal: AbortSignal,
) {
  if (!/^[a-f0-9]{32}$/.test(key)) throw Error();
  const data = await api<Summary>(
    "lab/" + encodeURIComponent(project) + "/strata-summary/" + key,
    undefined,
    "",
    signal,
  );
  if (
    data.key !== key ||
    data.version !== 1 ||
    data.total !== data.positions.length ||
    data.total < 1 ||
    data.total > 50
  )
    throw Error();
  return data;
}

function Comparison({ data, t }: { data: Summary; t: T }) {
  const percent = (x: number) => (x * 100).toFixed(1);
  const seconds = (x: number | null) =>
    x == null ? "—" : (x / 1000).toFixed(3) + " s";
  return (
    <section
      aria-label={t("Отчёт по выборке", "Cohort report")}
      className="lab-record"
    >
      <strong>
        {data.complete
          ? t("Серия завершена", "Series complete")
          : t("Неполная серия", "Incomplete series")}{" "}
        · {data.key.slice(0, 12)}
      </strong>
      <p>
        {t("Пары с ответами", "Model pairs")} {data.paired} / {data.total} ·
        high {t("первым", "first")} {data.first_high} ·{" "}
        {t("Без источников", "No evidence")} {data.miss} ·{" "}
        {t("Пустые контроли", "Empty controls")} {data.empty_control}
      </p>
      <p>
        {t("Не начаты", "Not started")} {data.missing} ·{" "}
        {t("Без завершения", "No final record")} {data.started} ·{" "}
        {t("Прерваны", "Interrupted")} {data.interrupted} ·{" "}
        {t("Повреждены", "Invalid")} {data.invalid}
      </p>
      {(["first", "final"] as const).map((stage) => {
        const score = data[stage],
          refused = data.refusals[stage];
        return (
          <div key={stage} className="card pad">
            <strong>
              {stage === "first"
                ? t("Первая попытка", "First pass")
                : t("После коррекций", "After corrections")}{" "}
              · high − none{" "}
              {score.delta === null
                ? "—"
                : percent(score.delta) + t(" п. п.", " pp")}
            </strong>
            <p>
              {t("Верен только high", "Only high correct")} {score.wins} ·{" "}
              {t("Только none", "Only none")} {score.losses} ·{" "}
              {t("Оба", "Both")} {score.both} · {t("Ни один", "Neither")}{" "}
              {score.neither}
            </p>
            {(["none", "high"] as const).map((mode) => {
              const interval = score.wilson95?.[mode];
              return (
                <p key={mode}>
                  {mode} ·{" "}
                  {score.both + (mode === "high" ? score.wins : score.losses)}/
                  {data.paired}
                  {interval &&
                    " · Wilson 95% [" +
                      interval.map(percent).join("% – ") +
                      "%]"}
                  {data.controls > 0 &&
                    " · " +
                      t("Верные отказы", "Correct refusals") +
                      " " +
                      (refused.both +
                        (mode === "high" ? refused.wins : refused.losses)) +
                      "/" +
                      data.controls}
                  <br />
                  <small>
                    {Object.entries(score.outcomes[mode])
                      .map(([k, v]) => k + " × " + v)
                      .join(" · ")}
                  </small>
                </p>
              );
            })}
            {stage === "first" && (
              <small>
                {score.exact_p == null
                  ? t(
                      "Статистика требует завершённой серии и не менее " +
                        data.minimum +
                        " пар с ответами.",
                      "Inference requires a complete series and at least " +
                        data.minimum +
                        " model pairs.",
                    )
                  : t(
                      "При независимых вопросах",
                      "Assuming independent questions",
                    ) +
                    " · McNemar p = " +
                    score.exact_p.toPrecision(4)}
              </small>
            )}
          </div>
        );
      })}
      <p>
        {t(
          "Токены сравнимы на парах с полными показаниями",
          "Comparable pairs with complete token counts",
        )}{" "}
        · {data.matched.measured} / {data.paired}
      </p>
      {(["none", "high"] as const).map((mode) => {
        const m = data.matched[mode],
          s = data.spend[mode];
        return (
          <div className="lab-record" key={mode}>
            <strong>
              {mode} ·{" "}
              {t(
                "Парное время с коррекциями",
                "Paired time including corrections",
              )}{" "}
              {seconds(m.ms)}
            </strong>
            <p>
              p50 / p95 · {seconds(m.latency.p50)} / {seconds(m.latency.p95)} ·{" "}
              {t("Вход / выход", "In / out")} {m.input_tokens ?? "—"} /{" "}
              {m.output_tokens ?? "—"}
            </p>
            <small>
              {t(
                "Все измеренные попытки, включая прерванные",
                "All observations including interruptions",
              )}{" "}
              · {s.posts} POST · {t("неизвестно", "unknown")} {s.unknown_posts}{" "}
              · {seconds(s.ms)} · {t("Вход / выход", "In / out")}{" "}
              {s.input_tokens.observed ?? "—"} /{" "}
              {s.output_tokens.observed ?? "—"}
            </small>
          </div>
        );
      })}
      <details>
        <summary>{t("Состояния по порядку", "Positions in order")}</summary>
        <ol>
          {data.positions.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ol>
      </details>
    </section>
  );
}

export function StrataSeries({
  history,
  plan,
  project,
  t,
}: {
  history: Recent[];
  plan?: Plan;
  project: string;
  t: T;
}) {
  const [data, setData] = useState<Summary>();
  const [error, setError] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  const items = plan
    ? [{ key: plan.key, at: 0 }, ...history.filter((x) => x.key !== plan.key)]
    : history;
  async function show(key: string) {
    current.current?.abort();
    const c = new AbortController();
    current.current = c;
    setError(false);
    setData(undefined);
    try {
      const result = await summary(project, key, c.signal);
      if (!c.signal.aborted) setData(result);
    } catch {
      if (!c.signal.aborted) setError(true);
    }
  }
  if (!items.length) return null;
  return (
    <details>
      <summary>
        {t("Отчёты без запуска модели", "Reports without inference")}
      </summary>
      <div className="row wrap">
        {items.map((entry) => (
          <button key={entry.key} onClick={() => void show(entry.key)}>
            {entry.at
              ? new Date(entry.at * 1000).toLocaleString()
              : t("Текущая выборка", "Current series")}{" "}
            · {entry.key.slice(0, 10)}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {t(
            "Отчёт недоступен. Проверьте проект и права.",
            "Report unavailable. Check project and permissions.",
          )}
        </p>
      )}
      {data && <Comparison data={data} t={t} />}
    </details>
  );
}

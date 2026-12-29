import type { T } from "./api";
import type { ClassifierTrial } from "./labModel";
import { dateTime } from "./centerParts";
import { searchMatcher } from "./filter";

export function ClassifierTrials({
  runs,
  query,
  t,
}: {
  runs: ClassifierTrial[];
  query: string;
  t: T;
}) {
  const title = t(
    "Пилот A · классификация задач",
    "Pilot A · task classification",
  );
  const match = searchMatcher(query);
  const states = {
    READY: t("План зарегистрирован", "Plan registered"),
    STARTED: t("Запуск зафиксирован", "Start recorded"),
    INTERRUPTED: t(
      "Прервано · нужна новая выборка",
      "Interrupted · fresh holdout required",
    ),
    HISTORICAL: t("Архив после восстановления", "Archived after restore"),
    RECORDED: t("Сравнение сохранено", "Comparison recorded"),
    BLOCKED: t("Данные недоступны", "Evidence unavailable"),
  };
  const shown = runs.filter((r) =>
    match(
      title,
      r.id,
      r.status,
      states[r.status],
      ...(r.status === "BLOCKED"
        ? []
        : [r.target, r.model, r.dataset, r.digest, r.verdict, r.comparison]),
    ),
  );
  if (!shown.length) return null;
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <h2>{title}</h2>
      <p className="lab-caption">
        {t(
          "Условия фиксируются до расчёта. Результат сравнения с правилами не меняет маршрутизацию.",
          "Conditions are fixed before scoring. Comparing against the rules leaves routing unchanged.",
        )}
      </p>
      <div className="lab-list">
        {shown.map((r) => (
          <article className="lab-record" key={r.id}>
            {r.status === "BLOCKED" ? (
              <small>
                {states.BLOCKED} · {r.id.slice(0, 12)}
              </small>
            ) : (
              <>
                <div className="row wrap lab-title">
                  <strong>
                    {r.target} · {r.dataset} v{r.version}
                  </strong>
                  <small>{dateTime(r.registered_at)}</small>
                </div>
                <div className="row wrap">
                  <strong>{states[r.status]}</strong>
                  {r.verdict && <small>{r.verdict}</small>}
                  <span>
                    {r.samples} {t("строк", "rows")} · {r.groups}{" "}
                    {t("групп", "groups")}
                  </span>
                </div>
                {r.cpu_ms != null && (
                  <p className="lab-caption">
                    CPU · {r.cpu_ms.toFixed(3)} {t("мс", "ms")} ·{" "}
                    {t("Пик памяти процесса", "Peak process RSS")} ·{" "}
                    {r.process_peak_rss_bytes != null
                      ? (r.process_peak_rss_bytes / 1048576).toFixed(1) + " MiB"
                      : "—"}
                  </p>
                )}
                <details>
                  <summary>
                    {t("Условия до запуска", "Preregistered conditions")}
                  </summary>
                  <p>
                    {t("Минимум групп", "Minimum groups")} ·{" "}
                    {r.criteria.minimum_groups} ·{" "}
                    {t("оба класса", "both classes")} ·{" "}
                    {t("порог", "threshold")} {r.criteria.decision_threshold}
                  </p>
                  <p>
                    {t(
                      "F1 выше правила, точность не ниже, loss ≤ ln(2).",
                      "Higher F1 than the rule, no loss in accuracy, loss ≤ ln(2).",
                    )}
                  </p>
                  {r.active_id && (
                    <p>
                      {t(
                        "Относительно действующей модели требуются сохранение F1, accuracy и loss и улучшение F1 или loss.",
                        "Match or improve incumbent F1, accuracy and loss, with strictly better F1 or loss.",
                      )}{" "}
                      <code>{r.active_id}</code>
                    </p>
                  )}
                  {Object.entries(r.criteria.rule).map(([k, v]) => (
                    <div key={k}>
                      <code>
                        {k} → {v}
                      </code>
                    </div>
                  ))}
                  <p>
                    {t("Кандидат", "Candidate")} · <code>{r.model}</code>
                  </p>
                  {t("Отпечаток плана", "Plan digest")}
                  <code className="lab-hash">{r.digest}</code>
                  {r.comparison && (
                    <>
                      {t("Сравнение", "Comparison")}
                      <code className="lab-hash">{r.comparison}</code>
                    </>
                  )}
                </details>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

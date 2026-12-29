import type { T } from "./api";
import { searchMatcher } from "./filter";
import { dateTime } from "./centerParts";
import type { AdapterTrial } from "./labModel";

export function AdapterTrials({
  runs,
  query,
  t,
}: {
  runs: AdapterTrial[];
  query: string;
  t: T;
}) {
  const title = t("Пилот C · проверка LoRA", "Pilot C · LoRA evaluation");
  const match = searchMatcher(query);
  const states = {
    READY: t("План зарегистрирован", "Plan registered"),
    STARTED: t("Запуск зафиксирован", "Start recorded"),
    INTERRUPTED: t(
      "Прервано · нужна новая выборка",
      "Interrupted · fresh holdout required",
    ),
    HISTORICAL: t("Архив после восстановления", "Archived after restore"),
    RECORDED: t("Сравнение сохранено", "Comparison saved"),
    BLOCKED: t("Данные недоступны", "Evidence unavailable"),
  };
  const outcomes = {
    MET: t("Критерии выполнены", "Criteria met"),
    NOT_MET: t("Критерии не выполнены", "Criteria not met"),
    INCONCLUSIVE: t(
      "Недостаточно независимых групп",
      "Too few independent groups",
    ),
  };
  const shown = runs.filter((r) =>
    match(
      title,
      r.status,
      states[r.status],
      r.id,
      ...(r.status === "BLOCKED"
        ? []
        : [
            r.dataset,
            r.base.id,
            r.base.digest,
            r.digest,
            r.model,
            r.weights,
            r.task_spec,
            r.test_digest,
            r.algorithm,
            r.result?.digest,
            r.result?.outcome,
            r.result && outcomes[r.result.outcome],
          ]),
    ),
  );
  if (!shown.length) return null;
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <h2>{title}</h2>
      <p className="lab-caption">
        {t(
          "Отдельная контрольная выборка. Модель продолжает запрос своими токенами до заданной длины. Выпуск адаптера отключён.",
          "Independent holdout. Greedy generation uses the model’s own tokens up to a fixed target length. Deployment is disabled.",
        )}
      </p>
      <div className="lab-list">
        {shown.map((r) => {
          if (r.status === "BLOCKED")
            return (
              <article className="lab-record" key={r.id}>
                {states.BLOCKED} · {r.id.slice(0, 12)}
              </article>
            );
          const m = r.result?.measurements;
          return (
            <article className="lab-record" key={r.id}>
              <div className="row wrap lab-title">
                <strong>
                  {r.base.id} v{r.base.version} → LoRA · {r.model.slice(0, 12)}
                </strong>
                <small>{dateTime(r.registered_at)}</small>
              </div>
              <div className="row wrap">
                <span>{states[r.status]}</span>
                {r.result && <strong>{outcomes[r.result.outcome]}</strong>}
              </div>
              <small>
                {r.dataset} v{r.version} · {t("Группы", "Groups")} {r.groups} /{" "}
                {r.criteria.min_groups} · {t("Примеры", "Cases")} {r.samples} ·{" "}
                {t("Токены ответа", "Target tokens")} {r.tokens}
              </small>
              {m && r.result && (
                <>
                  <div className="lab-table">
                    <table>
                      <thead>
                        <tr>
                          <th>{t("Метрика", "Metric")}</th>
                          <th>{t("База", "Base")}</th>
                          <th>LoRA</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <th>{t("Точные ответы", "Exact outputs")}</th>
                          <td>
                            {m.baseline.exact} / {r.samples}
                          </td>
                          <td>
                            {m.candidate.exact} / {r.samples}
                          </td>
                        </tr>
                        <tr>
                          <th>
                            {t("Совпавшие токены", "Greedy token matches")}
                          </th>
                          <td>
                            {m.baseline.greedy_correct} / {r.tokens}
                          </td>
                          <td>
                            {m.candidate.greedy_correct} / {r.tokens}
                          </td>
                        </tr>
                        <tr>
                          <th>
                            {t(
                              "С эталонной историей",
                              "Teacher-forced token matches",
                            )}
                          </th>
                          <td>
                            {m.baseline.correct} / {r.tokens}
                          </td>
                          <td>
                            {m.candidate.correct} / {r.tokens}
                          </td>
                        </tr>
                        <tr>
                          <th>NLL / {t("токен", "token")}</th>
                          <td>{(m.baseline.nll / r.tokens).toFixed(6)}</td>
                          <td>{(m.candidate.nll / r.tokens).toFixed(6)}</td>
                        </tr>
                        <tr>
                          <th>
                            {t(
                              "Генерация, мс на ответ",
                              "Generation, ms per case",
                            )}
                          </th>
                          <td>
                            {(m.baseline.greedy_ns / 1e6 / r.samples).toFixed(
                              3,
                            )}
                          </td>
                          <td>
                            {(m.candidate.greedy_ns / 1e6 / r.samples).toFixed(
                              3,
                            )}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <small>
                    {t("Исправлено", "Fixed")} · {m.wins} &nbsp;{" "}
                    {t("Регрессии", "Regressions")} · {m.regressions} &nbsp;{" "}
                    {t("Повтор последнего токена", "Repeat last token")} ·{" "}
                    {m.repeat_exact} / {r.samples}
                  </small>
                  <small>
                    {t("Расчёт", "Scoring")} · {(m.elapsed_ns / 1e6).toFixed(2)}{" "}
                    ms · CPU {(m.cpu_ns / 1e6).toFixed(2)} ms ·{" "}
                    {t("Песочница", "Sandbox")}{" "}
                    {(r.result.sandbox_ns / 1e9).toFixed(2)} s ·{" "}
                    {t("Пик RSS", "Peak RSS")}{" "}
                    {m.peak_bytes == null
                      ? "—"
                      : (m.peak_bytes / 1048576).toFixed(1) + " MiB"}
                  </small>
                </>
              )}
              <details>
                <summary>
                  {t("Условия и отпечатки", "Criteria and digests")}
                </summary>
                <p>
                  {t(
                    "Больше точных ответов, чем у базы, без потери правильных ответов. Потери NLL не выше базовых. По числу точных ответов нужно как минимум сравняться с правилом повтора.",
                    "More exact outputs than the base, no regressions and no higher NLL. Match or beat the repeat rule on exact outputs.",
                  )}
                </p>
                {[
                  [t("База", "Base"), r.base.digest],
                  ["LoRA", r.weights],
                  [t("Кандидат", "Candidate"), r.model],
                  [t("Задание", "Specification"), r.task_spec],
                  [t("Выборка", "Holdout"), r.test_digest],
                  [t("Методика", "Method"), r.algorithm],
                  [t("План", "Plan"), r.digest],
                  ["ID", r.id],
                  [t("Отчёт", "Report"), r.result?.digest],
                ].map(
                  ([label, value]) =>
                    value && (
                      <div key={label}>
                        {label}
                        <code className="lab-hash">{value}</code>
                      </div>
                    ),
                )}
              </details>
            </article>
          );
        })}
      </div>
    </section>
  );
}

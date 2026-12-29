import type { T } from "./api";
import type { LabJob, PairedBenchmark, TrainingCost } from "./labModel";
import { CenterFields, dateTime } from "./centerParts";
import { searchMatcher } from "./filter";

export function TrainingCosts({
  costs,
  jobs,
  paired,
  query,
  t,
}: {
  costs: Record<string, TrainingCost>;
  jobs: LabJob[];
  paired: PairedBenchmark[];
  query: string;
  t: T;
}) {
  const title = t(
    "Затраты на обучение и проверки",
    "Training and evaluation costs",
  );
  const match = searchMatcher(query);
  const unknown = t("нет данных", "unknown");
  const format = new Intl.NumberFormat(t("ru", "en"), {
    maximumFractionDigits: 3,
  });
  const amount = (n: number | null) =>
    n == null ? unknown : n > 0 && n < 0.001 ? "< 0.001" : format.format(n);
  const ms = (n: number | null) =>
    n == null ? unknown : amount(n) + t(" мс", " ms");
  const ram = (n: number | null) =>
    n == null ? unknown : amount(n) + t(" МиБ", " MiB");
  const metrics = {
    f1: "F1",
    ndcg_at_5: "nDCG@5",
    exact: t("Точные ответы", "Exact answers"),
    context_bytes: t("Байты контекста", "Context bytes"),
  };
  const pairsFor = (job: LabJob) =>
    paired.filter(
      (r) => r.request.candidate === job.id || r.request.baseline === job.id,
    );
  const visible = jobs.filter((job) => {
    const cost = costs[job.id];
    return (
      cost &&
      match(
        title,
        job.id,
        job.method,
        job.status,
        job.dataset,
        ...pairsFor(job).map((r) => r.id),
        ...cost.reports.flatMap((r) => [r.id, r.status, metrics[r.metric]]),
      )
    );
  });
  if (!visible.length) return null;
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <h2>{title}</h2>
      <p className="lab-caption">
        {t(
          "Последние 50 заданий. Учтены только сохранённые эпохи. Импорт относится ко всей версии набора. Запись контрольных точек, прерванные попытки и ручная разметка не учтены.",
          "Last 50 jobs. Only checkpointed epochs count. Import belongs to the entire dataset version. Checkpoint writes, interrupted work and manual labeling are excluded.",
        )}
      </p>
      <div className="lab-list">
        {visible.map((job) => {
          const c = costs[job.id];
          const coverage = (n: number) => n + t(" из ", " of ") + c.epochs;
          const pairs = pairsFor(job);
          const partial = (n: number) =>
            n < c.epochs ? " (" + coverage(n) + ")" : "";
          return (
            <article
              className="lab-record"
              key={job.id}
              data-training-cost={job.id}
              data-training-method={job.method}
            >
              <div className="row wrap lab-title">
                <strong>
                  {job.method} · {job.dataset} v{job.version}
                </strong>
                <code>{job.id.slice(0, 12)}</code>
                <small>
                  {dateTime(job.created)} · {job.status}
                </small>
              </div>
              <div className="row wrap">
                <span>
                  {t("Запуск эпох", "Epoch calls")} · {ms(c.call_ms)}
                  {partial(c.host_epochs)}
                </span>
                <span>
                  ru_maxrss · {ram(c.peak_mib)}
                  {partial(c.peak_epochs)}
                </span>
                <span>
                  {t("Доступных отчётов", "Visible reports")} ·{" "}
                  {c.reports.length + pairs.length}
                </span>
              </div>
              <details>
                <summary>
                  {t("Этапы и результаты", "Stages and results")}
                </summary>
                <CenterFields
                  entries={[
                    [t("Импорт набора", "Dataset import"), ms(c.import_ms)],
                    [
                      t("Подготовка эпох", "Epoch preparation"),
                      ms(c.prep_ms) + " · " + coverage(c.host_epochs),
                    ],
                    [
                      t("Вызовы с песочницей", "Calls including sandbox"),
                      ms(c.call_ms) + " · " + coverage(c.host_epochs),
                    ],
                    [
                      t("Внутри драйвера", "Inside driver"),
                      ms(c.driver_ms) + " · " + coverage(c.driver_epochs),
                    ],
                    [
                      t("Максимум ru_maxrss", "Maximum ru_maxrss"),
                      ram(c.peak_mib) + " · " + coverage(c.peak_epochs),
                    ],
                    [t("Задание", "Job"), <code>{job.id}</code>],
                  ]}
                />
                {c.unresolved > 0 && (
                  <p>
                    {t(
                      "Начатых проверок без результата",
                      "Started evaluations without result",
                    )}{" "}
                    · {c.unresolved} · {unknown}
                  </p>
                )}
                {(c.reports.length > 0 || pairs.length > 0) && (
                  <h3>{t("База → кандидат", "Baseline → candidate")}</h3>
                )}
                {c.reports.map((r) => (
                  <div className="lab-record" key={r.id}>
                    <div className="row wrap lab-title">
                      <strong>
                        {metrics[r.metric]} · {amount(r.baseline)} →{" "}
                        {amount(r.candidate)}
                        {r.samples != null && " / " + r.samples}
                      </strong>
                      <small>
                        {t("Группы", "Groups")} {r.groups} · {r.status}
                      </small>
                    </div>
                    <CenterFields
                      entries={[
                        [
                          t("Расчёт сравнения", "Comparison time"),
                          ms(r.elapsed_ms),
                        ],
                        [t("Время CPU", "CPU time"), ms(r.cpu_ms)],
                        [
                          t("Пик процесса (VmHWM)", "Process peak (VmHWM)"),
                          ram(
                            r.peak_bytes == null
                              ? null
                              : r.peak_bytes / 1048576,
                          ),
                        ],
                        ...(r.sandbox_ms == null
                          ? []
                          : [
                              [
                                t("С песочницей", "Including sandbox"),
                                ms(r.sandbox_ms),
                              ] as [string, string],
                            ]),
                        [
                          t("Идентификатор проверки", "Assessment ID"),
                          <code>{r.id}</code>,
                        ],
                      ]}
                    />
                  </div>
                ))}
                {pairs.map((r) => {
                  const candidate = r.request.candidate === job.id;
                  const arm = candidate ? r.b : r.a;
                  return (
                    <p key={r.id}>
                      {t("Парная проверка", "Paired benchmark")} ·{" "}
                      {r.id.slice(0, 12)} ·{" "}
                      {candidate
                        ? t("кандидат", "candidate")
                        : t("база", "baseline")}{" "}
                      · {t("среднее CPU", "mean CPU")} {ms(arm.cpu_mean_ms)} ×{" "}
                      {r.pairs}
                    </p>
                  );
                })}
              </details>
            </article>
          );
        })}
      </div>
      <small className="lab-caption">
        {t(
          "Для одной эпохи время драйвера входит во время вызова. Сравнение включает базу и кандидата. При обучении ru_maxrss может включать пик родительского процесса. Для проверок VmHWM относится ко всему процессу после запуска. Показаны доступные записи из последних 50 числовых отчётов, 30 планов классификации, 20 проверок LoRA и 12 парных тестов. Энергия, расходы в деньгах и экономия токенов неизвестны.",
          "Each call includes driver time for the same epoch. Comparisons cover baseline and candidate. Training ru_maxrss can include the launcher peak. Evaluation VmHWM covers the current process image. Visible windows include up to 50 numeric reports, 30 classifier plans, 20 LoRA trials and 12 paired tests. Energy, money spent and token savings are unknown.",
        )}
      </small>
    </section>
  );
}

import { type T } from "./api";

type Metrics = {
  mrr: number;
  precision_at_k: number;
  recall_at_k: number;
  ndcg_at_k: number;
};
export type PackedMetrics = {
  baseline: Metrics;
  candidate: Metrics;
  case_regressions: number;
  case_gains: number;
  budget: number;
  baseline_bytes: number;
  candidate_bytes: number;
  capped: number;
};

export function PackedComparison({ data, t }: { data: PackedMetrics; t: T }) {
  return (
    <div className="packed-replay">
      <b>{t("Гибридный подбор контекста", "Hybrid context selection")}</b>
      <p className="lab-caption">
        {t(
          "Только готовые векторы и ключевые слова, без истории задач. На запрос до пяти ссылок, лимит",
          "Stored index only. Excludes on-demand embeddings and task history. Up to five references per query, limit",
        )}{" "}
        {data.budget}&nbsp;B
      </p>
      <div className="lab-cards">
        {(["mrr", "recall_at_k", "ndcg_at_k", "precision_at_k"] as const).map(
          (key) => (
            <div key={key}>
              <small>{metricName(key)}</small>
              <br />
              <strong>
                {data.baseline[key].toFixed(3)} →{" "}
                {data.candidate[key].toFixed(3)}
              </strong>
            </div>
          ),
        )}
      </div>
      <p>
        {t("Позиция улучшилась", "Improved ranks")} · {data.case_gains}
        {" · "}
        {t("Ухудшилась", "Lower ranks")} · {data.case_regressions}
      </p>
      <p>
        {t("Объём ссылок по всем вопросам", "Reference size across all cases")}{" "}
        · {data.baseline_bytes} → {data.candidate_bytes}&nbsp;B
      </p>
      {data.capped > 0 && (
        <small>
          {t(
            "Достигнут лимит кандидатов при отборе",
            "Selection reached the candidate cap",
          )}{" "}
          · {data.capped}
        </small>
      )}
    </div>
  );
}

type Step = { stage: string; reason: string; at: number };
type Item = {
  id: string;
  revision: string;
  stage: string;
  historical: boolean;
  requires_restart?: boolean;
  total: number;
  missing: number;
  initial_vectors?: number;
  history: Step[];
  cases?: number;
  receipt?: string;
  evaluation?: {
    baseline: Metrics;
    candidate: Metrics;
    case_regressions: number;
    packed?: PackedMetrics;
  };
};
export type IndexOptimization = {
  protocol: string;
  revision: string;
  missing: number;
  total: number;
  token?: string | null;
  draft?: string | null;
  items: Item[];
};

export function metricName(key: keyof Metrics) {
  return {
    mrr: "MRR@5",
    precision_at_k: "Precision@5",
    recall_at_k: "Recall@5",
    ndcg_at_k: "nDCG@5",
  }[key];
}

export function stageLabel(key: string, t: T) {
  const labels: Record<string, [string, string]> = {
    OBSERVED: ["Обнаружены пропуски", "Missing vectors observed"],
    PROPOSED: ["Предложено заполнение", "Extension proposed"],
    EXPERIMENT_PENDING: ["Вопросы зафиксированы", "Cases locked"],
    EXPERIMENT_RUNNING: ["Идёт эксперимент", "Experiment running"],
    VALIDATED: ["Проверки пройдены", "Checks passed"],
    APPROVED: ["Владелец подтвердил", "Owner confirmed"],
    APPLIED: ["Индекс применён", "Index applied"],
    ROLLED_BACK: ["Возвращён прежний индекс", "Index rolled back"],
    REJECTED: ["Отклонено", "Rejected"],
    OWNER: ["по решению владельца", "owner decision"],
    EVALUATION: ["не выполнены критерии", "criteria not met"],
    INDEX_BASE_CHANGED: ["изменилась ревизия", "revision changed"],
    INDEX_RETIRED: ["испытание закрыто", "trial closed"],
    INDEX_VALIDATION_FAILED: ["ошибка сборки", "build failed"],
  };
  return labels[key] ? t(...labels[key]) : key;
}
export function IndexProposals({ data, t }: { data: IndexOptimization; t: T }) {
  const locale = t("ru-RU", "en-US");
  return (
    <div className="lab-list">
      <p className="lab-caption">
        {t("Последний снимок Atlas", "Last Atlas snapshot")} ·{" "}
        {data.revision.slice(0, 10)} · {t("Без векторов", "Missing vectors")}{" "}
        {data.missing} / {data.total}
      </p>
      {data.missing > 0 && (
        <p>
          {t(
            "Чтобы проверить пользу заполнения, откройте «Поиск и карта → Семантика → Версии индекса Atlas». Сначала укажите контрольные вопросы.",
            "To test the benefit of filling gaps, go to Search & map → Semantics → Atlas index versions. Declare your evaluation cases first.",
          )}
        </p>
      )}
      {data.items.map((item) => (
        <details className="lab-record" key={item.id}>
          <summary>
            {stageLabel(item.stage, t)} · {item.id.slice(0, 8)} ·{" "}
            {item.revision.slice(0, 9)}
            {item.historical && " · " + t("Архив", "Historical")}
          </summary>
          <p>
            {t("При обнаружении отсутствовало", "Initially missing")}{" "}
            {item.missing} / {item.total} ·{" "}
            {t(
              "Дополнительные данные векторов, до",
              "Additional vector data, up to",
            )}{" "}
            {(item.missing * 1024).toLocaleString(locale)}&nbsp;B
          </p>
          {item.initial_vectors !== undefined && (
            <p>
              {t("Векторов перед сборкой", "Vectors before build")} ·{" "}
              {item.initial_vectors} / {item.total}
            </p>
          )}
          {item.cases !== undefined && (
            <p>
              {t("Контрольных вопросов", "Evaluation cases")} · {item.cases}
            </p>
          )}
          {item.evaluation && (
            <>
              <small>
                {t(
                  "Текущий на момент испытания → кандидат. Чем выше показатель, тем лучше.",
                  "Baseline at trial time → candidate. Higher is better.",
                )}
              </small>
              <p>
                <b>{t("Векторный поиск по файлам", "Vector search by file")}</b>
              </p>
              <div className="lab-cards">
                {(
                  ["mrr", "recall_at_k", "ndcg_at_k", "precision_at_k"] as const
                ).map((key) => (
                  <div key={key}>
                    <small>{metricName(key)}</small>
                    <br />
                    <strong>
                      {item.evaluation!.baseline[key].toFixed(3)} →{" "}
                      {item.evaluation!.candidate[key].toFixed(3)}
                    </strong>
                  </div>
                ))}
              </div>
              <p>
                {t("Вопросов с ухудшением позиции", "Cases with lower rank")} ·{" "}
                {item.evaluation.case_regressions}
              </p>
              {item.evaluation.packed && (
                <PackedComparison data={item.evaluation.packed} t={t} />
              )}
              <small>
                {t(
                  "Результат только для контрольных вопросов. Изменение качества всех поисков и экономия токенов не измерялись.",
                  "Applies to the declared cases only. Overall quality and token savings were not measured.",
                )}
              </small>
            </>
          )}
          <ol>
            {item.history.map((step) => (
              <li key={step.stage}>
                {new Date(step.at * 1000).toLocaleString(locale)} ·{" "}
                {stageLabel(step.stage, t)}
                {step.stage === "REJECTED" &&
                  " · " + stageLabel(step.reason, t)}
              </li>
            ))}
          </ol>
          {item.receipt && (
            <details>
              <summary>
                {t("Отпечаток проверки", "Evaluation fingerprint")}
              </summary>
              <code className="lab-hash">{item.receipt}</code>
            </details>
          )}
        </details>
      ))}
    </div>
  );
}

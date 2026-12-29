import { useEffect, useRef, useState } from "react";
import { api, duration, type T } from "./api";

type Arm = {
  capacity: number;
  ttl: number;
  hits: number;
  complete: number;
  misses: number;
  evictions: number;
  peak: number;
  entry_seconds: number;
};
type Policy = "ttl" | "capacity";
type Result = {
  candidate: Policy;
  elapsed: number;
  requests: number;
  rows: number;
  pending: number;
  failed: number;
  lost: number;
  gained: number;
  actual_hits: number;
  actual_full: number;
  baseline: Arm;
  challenger: Arm;
  verdict:
    | "RUNNING"
    | "INCOMPLETE"
    | "INSUFFICIENT"
    | "REGRESSION"
    | "NO_REUSE"
    | "NO_REDUCTION"
    | "REVIEW_SAMPLE";
};
export type Experiment = {
  protocol: string;
  generation: string;
  limit: number;
  seconds: number;
  minimum: number;
  retention: number;
  baseline_capacity: number;
  baseline_ttl: number;
  trial: Result | null;
};

export function CacheTrial({
  pid,
  rev,
  initial,
  csrf,
  t,
}: {
  pid: string;
  rev: string;
  initial: Experiment;
  csrf: string;
  t: T;
}) {
  const [data, setData] = useState(initial);
  const [policy, setPolicy] = useState<Policy>("capacity");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const trial = data.trial;
  const running = trial?.verdict === "RUNNING";
  const label = {
    RUNNING: t("Идёт наблюдение", "Observing"),
    INCOMPLETE: t(
      "Есть ошибки или незавершённые запросы",
      "Errors or incomplete requests",
    ),
    INSUFFICIENT: t("Мало наблюдений", "Too few observations"),
    REGRESSION: t("Потеряны попадания", "Lost hits"),
    NO_REUSE: t(
      "Нет повторных попаданий в базовом варианте",
      "No baseline cache hits",
    ),
    NO_REDUCTION: t("Объём не уменьшился", "No footprint reduction"),
    REVIEW_SAMPLE: t("Выборка готова к проверке", "Sample ready for review"),
  };
  async function send(action: "start" | "finish" | "discard" | "refresh") {
    const c = new AbortController();
    controller.current?.abort();
    controller.current = c;
    setBusy(true);
    const endpoint = "semantic/" + encodeURIComponent(pid);
    try {
      let next: Experiment;
      if (action === "refresh") {
        const status = await api<{
          project: string;
          revision: string;
          cache_experiment?: Experiment;
        }>(endpoint, { action: "status" }, csrf, c.signal);
        if (
          status.project !== pid ||
          status.revision !== rev ||
          !status.cache_experiment
        )
          throw Error();
        next = status.cache_experiment;
      } else {
        next = await api<Experiment>(
          endpoint + "/cache",
          {
            action,
            revision: rev,
            confirmed: true,
            generation: data.generation,
            candidate: action === "start" ? policy : undefined,
          },
          csrf,
          c.signal,
        );
      }
      if (!c.signal.aborted) {
        setData(next);
        setFailed(false);
      }
    } catch {
      if (!c.signal.aborted) setFailed(true);
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="cache-trial">
      <summary>
        {t("Сравнение кэшей", "Cache comparison")} ·{" "}
        {failed
          ? t("Обновите снимок", "Refresh required")
          : trial
            ? label[trial.verdict]
            : t("Не запущено", "Not running")}
      </summary>
      {failed ? (
        <p role="alert">
          {t(
            "Доступ, ревизия или состояние опыта изменились. Обновите снимок семантики.",
            "Access, revision or trial state changed. Refresh the semantic snapshot.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "В памяти службы сравниваются два пустых на старте кэша. Учитываются только запросы поиска и карты из панели для этой ревизии. Тексты и векторы в опыт не записываются.",
              "Two simulated caches start empty in service memory. Only panel search and map requests for this revision count. The trial stores no texts or vectors.",
            )}
          </p>
          {!trial ? (
            <>
              <p>
                {t(
                  "Рабочий кэш не изменится. Наблюдение продолжится при закрытии окна до первого из ограничений.",
                  "The live cache stays unchanged. Observation continues after the window closes until the first limit.",
                )}{" "}
                {data.limit} {t("запросов или", "requests or")}{" "}
                {duration(data.seconds)}.
              </p>
              <div
                className="row wrap"
                role="group"
                aria-label={t("Проверить изменение", "Compare change")}
              >
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={policy === "capacity"}
                  onClick={() => setPolicy("capacity")}
                >
                  {t("Мест", "Entries")} · {data.baseline_capacity} →{" "}
                  {data.baseline_capacity / 2}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  aria-pressed={policy === "ttl"}
                  onClick={() => setPolicy("ttl")}
                >
                  TTL · {data.baseline_ttl} → {data.baseline_ttl / 2}{" "}
                  {t("с", "s")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p role="status">
                {t("Запросы", "Requests")} · {trial.requests}/{data.limit} ·{" "}
                {duration(trial.elapsed)} · {t("Выполняются", "Pending")}{" "}
                {trial.pending} · {t("Ошибки", "Errors")} {trial.failed}
              </p>
              <div className="sem-cards">
                {(["baseline", "challenger"] as const).map((key) => {
                  const a = trial[key];
                  return (
                    <div key={key}>
                      <small>
                        {key === "baseline"
                          ? t("Базовый", "Baseline")
                          : t("Пробный", "Candidate")}{" "}
                        · {a.capacity} · TTL {a.ttl} {t("с", "s")}
                      </small>
                      <strong>
                        {a.hits} / {trial.rows} {t("попаданий", "hits")}
                      </strong>
                      <span>
                        {t("Уникальные промахи", "Unique misses")} · {a.misses}
                      </span>
                      <span>
                        {t("Полные попадания", "Full batches")} · {a.complete}
                      </span>
                      <span>
                        {t("Вытеснения", "Evictions")} · {a.evictions}
                      </span>
                      <span>
                        {t("Пик записей", "Peak entries")} · {a.peak}
                      </span>
                      <span>
                        {t("Записей × с", "Entry seconds")} · {a.entry_seconds}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p>
                {t("Утрачено уникальных попаданий", "Unique hits lost")} ·{" "}
                {trial.lost} · {t("Добавлено", "Gained")} · {trial.gained}
              </p>
              <small>
                {t(
                  "Фактические попадания в общем рабочем кэше",
                  "Actual hits in the shared live cache",
                )}{" "}
                · {trial.actual_hits}/{trial.rows} ·{" "}
                {t("полных пакетов", "full batches")} {trial.actual_full}
              </small>
              <p>
                {running
                  ? t(
                      "Выполните обычный семантический поиск и обновите замер. Повторные запросы к моделям для сравнения не нужны.",
                      "Run normal semantic searches and refresh the sample. This comparison makes no extra model calls.",
                    )
                  : t(
                      "После завершения остаются только итоги. Срок хранения в памяти службы",
                      "Only totals remain after completion. Service memory retention",
                    )}{" "}
                {!running && duration(data.retention)}
              </p>
            </>
          )}
          <small>
            {t("Для проверки нужны минимум", "Review requires at least")}{" "}
            {data.minimum}{" "}
            {t(
              "запросов без ошибок, попадания в базовом варианте и отсутствие потерь. Должен снизиться пик записей или суммарное время их хранения. Экономия токенов не измеряется.",
              "requests with no errors, baseline hits, no lost hits and lower peak or entry seconds. This does not estimate cloud token savings.",
            )}
          </small>
        </>
      )}
      <div className="row wrap">
        {!failed && !trial && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("start")}
          >
            {t("Начать наблюдение", "Start observing")}
          </button>
        )}
        {(running || failed) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("refresh")}
          >
            {t("Обновить замер", "Refresh sample")}
          </button>
        )}
        {!failed && running && (
          <button
            type="button"
            disabled={busy || trial.pending > 0}
            onClick={() => void send("finish")}
          >
            {t("Завершить замер", "Finish sample")}
          </button>
        )}
        {!failed && trial && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("discard")}
          >
            {running
              ? t("Отменить наблюдение", "Cancel observation")
              : t("Удалить замер", "Discard sample")}
          </button>
        )}
      </div>
    </details>
  );
}

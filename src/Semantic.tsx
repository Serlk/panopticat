import { useEffect, useRef, useState } from "react";
import {
  metricName,
  PackedComparison,
  type PackedMetrics,
  stageLabel,
  type IndexOptimization,
} from "./IndexProposals";
import { RagComparison } from "./RagComparison";
import { SkillTrial } from "./SkillTrial";
import { CacheTrial, type Experiment } from "./CacheTrial";
import { Picker } from "./Picker";
import { api, type T } from "./api";
type Counts = {
  profile: string;
  calls: number;
  hits: number;
  computed: number;
  collapsed: number;
  failed: number;
  ms: number;
};
type Metrics = {
  mrr: number;
  precision_at_k: number;
  recall_at_k: number;
  ndcg_at_k: number;
};
type Generations = {
  epoch: number;
  active: string;
  limit: number;
  trial?: {
    id: string;
    parent: string;
    space: string;
    mode: string;
    state:
      "BUILDING" | "READY" | "EVALUATED" | "ACTIVE" | "FAILED" | "ROLLED_BACK";
    ready: number;
    units: number;
    receipt: string | null;
    evaluation: null | {
      cases: number;
      baseline: Metrics;
      candidate: Metrics;
      improved: boolean;
      case_regressions?: number;
      packed?: PackedMetrics;
    };
  };
};
type QueueSample = {
  segments: number;
  p50_ms: number | null;
  p95_ms: number | null;
};
type Status = {
  rerank_digest?: string | null;
  source_kind?: "folder";
  project: string;
  revision: string;
  model: {
    id: string;
    backend: string;
    version: string;
    dimensions: number;
    projection: string;
  };
  runtime: string;
  warm?: {
    idle_limit_seconds: number;
    cooldown: boolean;
    first?: number;
    first_ms?: number;
    reused?: number;
    reused_ms?: number;
  };
  index: null | {
    files: number;
    chunks: number;
    vectors: number;
    vector_bytes: number;
  };
  generations?: Generations;
  optimization?: IndexOptimization | null;
  space: string;
  cache: Counts[];
  hit_rate: number | null;
  profile_count: number;
  pending: number;
  cache_experiment?: Experiment;
  queue_window?: {
    requests: number;
    limit: number;
    refused: number;
    discarded: number;
    interactive: QueueSample;
    shadow: QueueSample;
  };
  shadow: boolean;
  profiles: string[];
  overrides: Record<string, string>;
  observations: { kind: string; n: number }[];
};
type Decision = {
  project: string;
  profile: string;
  revision: string;
  mode: string;
  category: { suggestion: string | null; method: string; score?: number };
  recommendations: {
    evidence?: {
      type: string;
      status: string;
      freshness: string;
      source: string;
    } | null;
    id?: string;
    name?: string;
    scope?: string;
    added_bytes?: number;
    dependencies?: string[];
    digest?: string;
    score: number;
    cosine: number | null;
    exact_id?: boolean;
    rarity?: number;
    lexical: number;
    classification?: string;
  }[];
  skill_release?: { version: number; evaluated_k: number };
  skill_selection?: {
    mandatory_bytes: number;
    proposed_bytes: number;
    budget_bytes: number;
    blocked: string;
    excluded_count?: number;
    excluded: { name: string; reason: string }[];
  };
  policy_selected: string[];
  missing_required: string[];
  examined: number;
};
function Versions({
  draft,
  save,
  status,
  csrf,
  t,
  refresh,
}: {
  draft: { scope: string; lines: string } | null;
  save: (value: { scope: string; lines: string } | null) => void;
  status: Status;
  csrf: string;
  t: T;
  refresh: () => void;
}) {
  const info = status.optimization;
  const proposal = info?.items.find(
    (i) =>
      !i.historical && i.id === (info.draft ?? status.generations?.trial?.id),
  );
  const scope = [status.project, status.revision, proposal?.id].join("/");
  const [lines, edit] = useState(
      proposal && draft?.scope === scope ? draft.lines : "",
    ),
    [confirm, choose] = useState(""),
    [error, fail] = useState(false),
    [busy, wait] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const v = status.generations;
  if (!v || !status.index) return null;
  const trial = v.trial;
  const metrics = trial?.evaluation;
  const actions: Record<string, string> = {
    propose: t("Подготовить эксперимент", "Prepare experiment"),
    plan: t("Зафиксировать вопросы", "Lock cases"),
    reject: t("Отклонить предложение", "Reject proposal"),
    extend: proposal
      ? t("Начать эксперимент", "Start experiment")
      : t("Заполнить пропуски", "Fill missing vectors"),
    rebuild: t("Пересчитать все векторы", "Recompute all vectors"),
    evaluate: t("Сравнить на NPU", "Compare on NPU"),
    activate: t("Применить индекс", "Activate index"),
    rollback: t("Вернуть предыдущую версию", "Restore previous version"),
    retire:
      trial?.state === "ACTIVE"
        ? t("Удалить копию отката", "Discard rollback copy")
        : t("Удалить кандидата", "Discard candidate"),
  };
  const button = (action: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        fail(false);
        choose(action);
      }}
    >
      {actions[action]}
    </button>
  );
  async function submit() {
    if (!confirm || !v || busy) return;
    const c = new AbortController();
    controller.current = c;
    wait(true);
    fail(false);
    try {
      const cases =
        confirm === "evaluate" || confirm === "plan"
          ? lines
              .trim()
              .split("\n")
              .map((row) => {
                const i = row.indexOf("|");
                if (i <= 0) throw Error();
                return {
                  query: row.slice(0, i).trim(),
                  path: row.slice(i + 1).trim(),
                };
              })
          : [];
      await api(
        "index/" + encodeURIComponent(status.project),
        {
          action: confirm,
          confirmed: true,
          epoch: v.epoch,
          revision: status.revision,
          id: trial?.id,
          receipt: trial?.receipt,
          proposal:
            confirm === "propose"
              ? info?.token
              : !trial
                ? info?.draft
                : undefined,
          cases,
        },
        csrf,
        c.signal,
      );
      if (!c.signal.aborted) {
        if (confirm === "plan") save({ scope, lines });
        if (["evaluate", "retire", "reject", "propose"].includes(confirm))
          save(null);
        refresh();
      }
    } catch {
      if (!c.signal.aborted) fail(true);
    } finally {
      if (!c.signal.aborted) {
        wait(false);
        choose("");
      }
    }
  }
  const questions = (
    <p>
      <label>
        {t(
          "2–8 строк, запрос | путь из Git. Укажите хотя бы два разных файла.",
          "2–8 lines, query | Git path. Include at least two different files.",
        )}
        <textarea
          rows={4}
          maxLength={3000}
          style={{ width: "100%", boxSizing: "border-box" }}
          value={lines}
          disabled={busy || !!confirm}
          onChange={(ev) => edit(ev.target.value)}
        />
      </label>
    </p>
  );
  return (
    <details className="index-versions">
      <summary>
        {t("Версии индекса Atlas", "Atlas index versions")} ·{" "}
        {v.active.slice(0, 9)} {trial && " · " + trial.state}
      </summary>
      <p>
        <small>
          {status.project} · {status.revision.slice(0, 10)} ·{" "}
          {t("Смена версии", "Epoch")} {v.epoch}
        </small>
      </p>
      {proposal && (
        <p className="optimization-state">
          <b>{stageLabel(proposal.stage, t)}</b> · {proposal.id.slice(0, 8)} ·{" "}
          {t("Без векторов при обнаружении", "Initially missing")}{" "}
          {proposal.missing} / {proposal.total}
        </p>
      )}
      {proposal?.requires_restart && (
        <p role="alert">
          {trial
            ? t(
                "Для гибридной проверки удалите кандидата из предыдущей версии и создайте новый эксперимент.",
                "Discard the previous version’s candidate and start a new experiment for hybrid evaluation.",
              )
            : t(
                "Снимок или версия проверки изменились. Отклоните предложение и при наличии пропусков создайте новое.",
                "The snapshot or protocol changed. Dismiss this proposal and start over if gaps remain.",
              )}
        </p>
      )}
      {proposal && !proposal.requires_restart && (
        <small>
          {t(
            "Нужен рост MRR векторного поиска. Ни один файл в первой пятёрке не должен опуститься в векторной или гибридной выдаче. Сохраните вопросы для сравнения. Храним только отпечаток набора. Применение требует подтверждения.",
            "Vector MRR must increase. No expected file may lose a top-five position in either vector or hybrid results. Save your cases for comparison. Only their fingerprint is stored. Activation requires confirmation.",
          )}
        </small>
      )}
      {!trial ? (
        status.index.chunks > 0 && status.index.chunks <= v.limit ? (
          <>
            <small>
              {t(
                "На локальном NPU в периоды простоя. Текущий поиск останется доступен. Для сравнения нужны свои контрольные вопросы.",
                "Runs on the local NPU when idle. Live search stays available. Supply your own evaluation queries.",
              )}
            </small>
            {proposal?.stage === "PROPOSED" && info?.missing ? questions : null}
            {proposal && !info?.missing && (
              <p>
                {t(
                  "Все векторы готовы. Закройте предложение.",
                  "All vectors are ready. Dismiss this proposal.",
                )}
              </p>
            )}
            {info?.token && (
              <p>
                {t(
                  "Проверить эффект заполнения на заранее выбранных вопросах",
                  "Test missing-vector coverage on predeclared cases",
                )}{" "}
                · {info.missing} / {info.total}
              </p>
            )}
            <div className="row wrap">
              {info?.token && button("propose")}
              {proposal?.stage === "PROPOSED" &&
                !!info?.missing &&
                button("plan")}
              {status.index.chunks > status.index.vectors &&
                (!proposal ||
                  (!proposal.requires_restart &&
                    proposal.stage === "EXPERIMENT_PENDING")) &&
                button("extend")}
              {proposal ? button("reject") : button("rebuild")}
            </div>
          </>
        ) : (
          <small>
            {t("Нужно от 1 до", "Requires 1 to")} {v.limit}{" "}
            {t("фрагментов", "chunks")}
          </small>
        )
      ) : (
        <>
          <p>
            <code>
              {trial.parent.slice(0, 9)} → {trial.id.slice(0, 9)}
            </code>{" "}
            · {trial.ready} / {trial.units}
          </p>
          {trial.state === "BUILDING" && (
            <small>
              {t(
                "Сборка в очереди NPU. Обновите снимок, чтобы проверить состояние.",
                "Queued on NPU. Refresh the snapshot to check progress.",
              )}
            </small>
          )}
          {trial.state === "FAILED" && (
            <small>
              {t(
                "Проверка не пройдена. Текущий индекс сохранён.",
                "Validation failed. The active index is unchanged.",
              )}
            </small>
          )}
          {metrics && (
            <>
              <small>
                {t("Контрольных запросов", "Evaluation queries")} ·{" "}
                {metrics.cases} · K=5
              </small>
              <p>
                <b>{t("Векторный поиск по файлам", "Vector search by file")}</b>
              </p>
              <div className="sem-cards">
                {(
                  ["mrr", "recall_at_k", "ndcg_at_k", "precision_at_k"] as const
                ).map((key) => (
                  <div key={key}>
                    <small>{metricName(key)}</small>
                    <strong>
                      {metrics.baseline[key].toFixed(3)} →{" "}
                      {metrics.candidate[key].toFixed(3)}
                    </strong>
                  </div>
                ))}
              </div>
              {metrics.packed && (
                <PackedComparison data={metrics.packed} t={t} />
              )}
              {!!metrics.packed?.case_regressions && (
                <p role="alert">
                  {t(
                    "Применение заблокировано из-за ухудшения гибридной выдачи.",
                    "Activation blocked by a hybrid ranking regression.",
                  )}
                </p>
              )}
              {proposal && (metrics.case_regressions ?? 0) > 0 && (
                <p role="alert">
                  {t(
                    "Применение заблокировано. Векторная выдача ухудшилась для запросов",
                    "Activation blocked. Cases losing a top-five vector rank",
                  )}{" "}
                  · {metrics.case_regressions}
                </p>
              )}
              {!metrics.improved &&
                !metrics.packed?.case_regressions &&
                (!proposal || !metrics.case_regressions) && (
                  <small>
                    {t(
                      "Переключение недоступно. Нужен рост MRR без ухудшения остальных метрик.",
                      "Switch locked. MRR must improve without other metrics declining.",
                    )}
                  </small>
                )}
            </>
          )}
          {!proposal?.requires_restart &&
            (trial.state === "READY" ||
              (!proposal && trial.state === "EVALUATED")) &&
            questions}
          <div className="row wrap">
            {!proposal?.requires_restart &&
              (trial.state === "READY" ||
                (!proposal && trial.state === "EVALUATED")) &&
              button("evaluate")}
            {trial.state === "EVALUATED" &&
              !proposal?.requires_restart &&
              metrics?.improved &&
              button("activate")}
            {trial.state === "ACTIVE" && button("rollback")}
            {button("retire")}
          </div>
        </>
      )}
      {confirm && (
        <div role="group">
          <p>
            {actions[confirm]} ·{" "}
            <code>
              {status.project} / {status.revision.slice(0, 9)}
            </code>
            ?
          </p>
          {confirm === "activate" && proposal && (
            <p>
              {t(
                "Подтверждение одобрит результат и переключит поиск на эту версию индекса.",
                "Confirmation approves this result and switches search to this index version.",
              )}
            </p>
          )}
          {confirm === "retire" && trial?.state === "ACTIVE" && (
            <strong>
              {t(
                "Вернуться к старой версии больше не получится.",
                "Rollback to this version will no longer be possible.",
              )}
            </strong>
          )}
          <div className="row wrap">
            <button type="button" disabled={busy} onClick={() => void submit()}>
              {t("Подтвердить", "Confirm")}
            </button>
            <button type="button" disabled={busy} onClick={() => choose("")}>
              {t("Отмена", "Cancel")}
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert">
          {proposal?.stage === "EXPERIMENT_PENDING" && (
            <>
              {t(
                "Если фоновая индексация изменила снимок, отклоните предложение и создайте новое.",
                "If indexing changed the baseline, dismiss the proposal and prepare a new one.",
              )}{" "}
            </>
          )}
          {t(
            "Действие отклонено. Проверьте вопросы и пути, готовность индекса, NPU и версию снимка.",
            "Request refused. Check cases, paths, index readiness, NPU and revision.",
          )}
        </p>
      )}
    </details>
  );
}
export default function Semantic({
  proposals,
  pid,
  profile,
  changeProfile,
  csrf,
  t,
  query,
  agent,
  select,
}: {
  proposals?: import("./RagComparison").Proposal[];
  pid: string;
  profile: string;
  changeProfile: (v: string) => void;
  csrf: string;
  t: T;
  query: string;
  agent: string;
  select: (id: string) => void;
}) {
  const [status, setStatus] = useState<Status>(),
    [report, show] = useState<Decision>(),
    [error, fail] = useState(false),
    [busy, wait] = useState(false);
  const [draft, save] = useState<{ scope: string; lines: string } | null>(null);
  const [category, choose] = useState("routine_implementation");
  const exclusion = (code: string) => {
    if (code === "budget") return t("превышен бюджет", "exceeds budget");
    if (code === "conflict") return t("конфликт инструкций", "skill conflict");
    if (code === "forbidden")
      return t("запрет в профиле", "forbidden by profile");
    return t("недоступно", "unavailable");
  };
  const controller = useRef<AbortController | null>(null);
  async function run(action: string, fullCatalog = false) {
    controller.current?.abort();
    const c = new AbortController();
    controller.current = c;
    wait(true);
    fail(false);
    show(undefined);
    if (action === "status") setStatus(undefined);
    try {
      const r = await api<Status | Decision>(
        "semantic/" + encodeURIComponent(pid),
        action === "status"
          ? { action }
          : {
              action,
              full_catalog: fullCatalog || undefined,
              query: query.trim(),
              agent,
              category,
              profile: profile || undefined,
            },
        csrf,
        c.signal,
      );
      if (c.signal.aborted || r.project !== pid) return;
      if ("model" in r) setStatus(r);
      else if (status?.revision === r.revision) show(r);
      else {
        setStatus(undefined);
        fail(true);
      }
    } catch {
      if (!c.signal.aborted) fail(true);
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }

  useEffect(() => {
    show(undefined);
    controller.current?.abort();
    wait(false);
  }, [query, agent, category, profile]);
  useEffect(() => {
    save(null);
    void run("status");
    return () => controller.current?.abort();
  }, [pid, csrf]);
  const index = status?.index;
  return (
    <section
      className="sem-panel"
      aria-label={t("Семантический анализ", "Semantic analysis")}
    >
      <div className="row wrap">
        <b>{t("Локальная семантика", "Local semantics")}</b>
        {status && <code>{status.revision.slice(0, 9)}</code>}
        <span className="spacer" />
        <button
          type="button"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t("Обновить", "Refresh")}
        </button>
      </div>
      {busy && <small role="status">{t("Проверяю…", "Checking…")}</small>}
      {error && (
        <small role="alert">
          {t(
            "Источник недоступен или изменился. Обновите снимок.",
            "Unavailable or changed source. Refresh the snapshot.",
          )}
        </small>
      )}
      {status?.project === pid && (
        <>
          {status.source_kind !== "folder" && (
            <RagComparison
              proposals={proposals}
              key={JSON.stringify([
                pid,
                status.revision,
                status.generations?.epoch,
                status.rerank_digest,
              ])}
              project={pid}
              revision={status.revision}
              reranker={status.rerank_digest}
              epoch={
                status.index &&
                status.generations &&
                status.index.chunks > 0 &&
                status.index.chunks <= status.generations.limit
                  ? status.generations.epoch
                  : undefined
              }
              csrf={csrf}
              t={t}
            />
          )}
          <Versions
            draft={draft}
            save={save}
            key={pid + status.revision + status.generations?.epoch}
            status={status}
            t={t}
            csrf={csrf}
            refresh={() => void run("status")}
          />
          <div className="sem-cards">
            <div>
              <small>{status.model.backend}</small>
              <strong>{status.model.id}</strong>
              <small>
                {status.model.version.slice(0, 9)} · {status.model.dimensions} →
                256
              </small>
            </div>
            <div>
              <small>NPU · {t("сокет", "socket")}</small>
              <strong>{status.runtime}</strong>
              <small>
                {t("Загрузка неизвестна", "Utilization unknown")} ·{" "}
                {t("В очереди", "Queued")} {status.pending}
              </small>
            </div>
            <div>
              <small>{t("Векторы / фрагменты", "Vectors / chunks")}</small>
              <strong>
                {index ? index.vectors + " / " + index.chunks : "—"}
              </strong>
              <small>
                {index
                  ? index.files +
                    " " +
                    t("файлов", "files") +
                    " · " +
                    (index.vector_bytes / 1048576).toFixed(2) +
                    " MiB"
                  : status.source_kind === "folder"
                    ? t("Индекс папки ещё не готов", "Folder index pending")
                    : t("Нет снимка для HEAD", "No index for HEAD")}
              </small>
            </div>
            <div>
              <small>{t("Попадания в кэш входов", "Input cache hits")}</small>
              <strong>
                {status.hit_rate == null
                  ? "—"
                  : (status.hit_rate * 100).toFixed(1) + "%"}
              </strong>
              <small>
                {status.profile_count} {t("профилей", "profiles")} ·{" "}
                {status.space.slice(0, 10)}
              </small>
            </div>
          </div>
          {status.cache_experiment && (
            <CacheTrial
              key={pid + status.revision}
              pid={pid}
              rev={status.revision}
              initial={status.cache_experiment}
              csrf={csrf}
              t={t}
            />
          )}
          {status.queue_window && (
            <details>
              <summary>
                {t("Ожидание NPU", "NPU wait")} · {status.queue_window.requests}{" "}
                / {status.queue_window.limit}
              </summary>
              <small>
                {t(
                  "Последние обращения без полного попадания в кэш для этой ревизии в памяти службы. Время до начала вычисления каждой порции включает проверки доступа.",
                  "Recent requests with cache misses for this revision, in service memory. Time until each segment starts includes access checks.",
                )}
              </small>
              {(["interactive", "shadow"] as const).map((key) => {
                const sample = status.queue_window![key];
                return (
                  <p key={key}>
                    {key === "interactive"
                      ? t("Запросы поиска", "Interactive")
                      : t("Фоновые сравнения", "Shadow comparisons")}
                    {" · "}
                    {sample.segments ? (
                      <>
                        {sample.segments} {t("порций", "segments")} · p50{" "}
                        {sample.p50_ms} ms · p95 {sample.p95_ms} ms
                      </>
                    ) : (
                      t("нет измерений", "no samples")
                    )}
                  </p>
                );
              })}
              <small>
                {t("Отказов из-за заполнения", "Queue full")} ·{" "}
                {status.queue_window.refused}
                {" · "}
                {t(
                  "Отброшено векторов при прерывании разбитых пакетов",
                  "Discarded vectors from interrupted split batches",
                )}{" "}
                · {status.queue_window.discarded}
              </small>
            </details>
          )}
          {status.warm && (
            <details>
              <summary>
                {t("Прогрев NPU", "NPU reuse")} ·{" "}
                {status.warm.idle_limit_seconds
                  ? status.warm.cooldown
                    ? t("Пауза", "Cooldown")
                    : status.warm.idle_limit_seconds + " " + t("с", "s")
                  : t("Выключен", "Off")}
              </summary>
              <small>
                {t(
                  "Успешные пакеты проекта с запуска службы. Среднее время обмена с энкодером без очереди.",
                  "Successful project batches since service start. Average encoder round trip excluding queue time.",
                )}
              </small>
              {(["first", "reused"] as const).map((key) => {
                const count = status.warm?.[key] ?? 0;
                const total =
                  key === "first"
                    ? status.warm?.first_ms
                    : status.warm?.reused_ms;
                return (
                  <p key={key}>
                    {key === "first"
                      ? t("Первая загрузка", "Initial load")
                      : t("Прогретая модель", "Warm model")}{" "}
                    · {count} ·{" "}
                    {count && total != null
                      ? (total / count).toFixed(1) + " ms"
                      : "—"}
                  </p>
                );
              })}
            </details>
          )}
          <details>
            <summary>
              {t(
                "Профили и фоновые проверки",
                "Profiles and background checks",
              )}
            </summary>
            <p>{status.profiles.join(" · ")}</p>
            {Object.entries(status.overrides).map(([k, v]) => (
              <p key={k}>
                {k} → {v}
              </p>
            ))}
            <small>
              {t("Фоновые рекомендации", "Background suggestions")} ·{" "}
              {status.shadow ? t("Включены", "On") : t("Выключены", "Off")}
            </small>
            {status.observations.map((row) => (
              <p key={row.kind}>
                {row.kind === "TASK_PREFLIGHT"
                  ? t("Проверки перед запуском", "Pre-dispatch checks")
                  : row.kind === "DUPLICATE_TASK_DETECTED"
                    ? t("Возможные повторы", "Possible duplicates")
                    : row.kind}{" "}
                · {row.n}
              </p>
            ))}
          </details>
          {status.cache.length > 0 && (
            <details>
              <summary>
                {t("Запросы к кэшу по профилям", "Cache requests by profile")}
              </summary>
              {status.cache.map((c) => (
                <p key={c.profile}>
                  <code>{c.profile}</code> · {c.calls} {t("запросов", "calls")}{" "}
                  · {c.hits} {t("из кэша", "hits")} · {c.computed}{" "}
                  {t(
                    "вычислено в успешных запросах",
                    "computed in successful requests",
                  )}{" "}
                  · {c.collapsed} {t("повторов", "duplicates")} · {c.failed}{" "}
                  {t("ошибок", "errors")} · {Math.round(c.ms / c.calls)} ms
                </p>
              ))}
            </details>
          )}
          <div className="row wrap">
            <label>
              {t("Профиль поиска", "Search profile")}
              <Picker
                t={t}
                label={t("Профиль поиска", "Search profile")}
                value={profile}
                options={[
                  { value: "", label: t("Автоматически", "Automatic") },
                  ...status.profiles.map((value) => ({ value, label: value })),
                ]}
                onChange={changeProfile}
              />
            </label>
            {status.source_kind !== "folder" && (
              <>
                <label>
                  {t("Категория задачи", "Task category")}
                  <Picker
                    t={t}
                    label={t("Категория задачи", "Task category")}
                    value={category}
                    options={[
                      "routine_implementation",
                      "testing",
                      "documentation",
                      "architecture",
                      "source_analysis",
                      "debugging",
                      "research",
                      "optimization",
                      "infrastructure",
                      "security_review",
                    ].map((value) => ({ value, label: value }))}
                    onChange={choose}
                  />
                </label>
                <button
                  type="button"
                  disabled={!query.trim() || busy}
                  onClick={() => void run("skills", true)}
                >
                  {t("Весь каталог навыков · CPU", "Full skill catalog · CPU")}
                </button>
                {(["skills", "tasks"] as const).map((key) => (
                  <button
                    type="button"
                    key={key}
                    disabled={!query.trim() || busy}
                    onClick={() => void run(key)}
                  >
                    {key === "skills"
                      ? t("Подобрать навыки", "Suggest skills")
                      : t("Найти похожие задачи", "Find related tasks")}
                  </button>
                ))}
              </>
            )}
          </div>
          {status.source_kind !== "folder" && (
            <small>
              {agent} ·{" "}
              {t(
                "По тексту из строки поиска. Рекомендации не меняют назначения и права.",
                "Uses the search text. Suggestions leave assignments and permissions intact.",
              )}
            </small>
          )}
          {status.source_kind !== "folder" && (
            <SkillTrial
              key={JSON.stringify([pid, status.revision, agent, category])}
              pid={pid}
              revision={status.revision}
              agent={agent}
              category={category}
              csrf={csrf}
              t={t}
            />
          )}
          {report && (
            <div>
              <b>
                {report.profile} · {report.mode}
              </b>{" "}
              · {t("Проверено", "Examined")} {report.examined}
              <p>
                {t("Подсказка категории", "Category suggestion")} ·{" "}
                {report.category.suggestion ?? "—"} · {report.category.method}{" "}
                {report.category.score?.toFixed(3)}
              </p>
              {report.mode === "FULL_TEXT" && (
                <small>
                  {t(
                    "Пробный поиск по всем доступным описаниям. Точное имя идёт первым. При равном балле учитывается редкость совпавших слов, затем имя навыка.",
                    "Preview over all eligible descriptions. An exact ID comes first. Equal scores use matching term rarity, then skill ID.",
                  )}
                </small>
              )}
              {report.policy_selected.length > 0 && (
                <p>
                  {t("Выбор по правилам", "Policy selection")} ·{" "}
                  {report.policy_selected.join(", ")}
                </p>
              )}
              {report.skill_release && (
                <small>
                  {t("Проверенное описание", "Reviewed description")} · v
                  {report.skill_release.version} ·{" "}
                  {t(
                    "Проверено текстовым поиском при k =",
                    "Text retrieval tested at k =",
                  )}{" "}
                  {report.skill_release.evaluated_k}
                </small>
              )}
              {report.skill_selection && (
                <div className="sem-skill-budget">
                  <strong>{t("Бюджет инструкций", "Skill budget")}</strong>
                  {report.skill_selection.blocked ? (
                    <span>
                      {t("Набор заблокирован", "Bundle blocked")} ·{" "}
                      {exclusion(report.skill_selection.blocked)}
                    </span>
                  ) : (
                    <>
                      <span>
                        {t("По правилам", "Policy")} ·{" "}
                        {report.skill_selection.mandatory_bytes}{" "}
                        {t("байт", "bytes")}
                      </span>
                      <span>
                        {t("С рекомендациями", "With suggestions")} ·{" "}
                        {report.skill_selection.proposed_bytes}{" "}
                        {t("байт", "bytes")}
                      </span>
                      <span>
                        {t("Лимит", "Limit")} ·{" "}
                        {report.skill_selection.budget_bytes}{" "}
                        {t("байт", "bytes")}
                      </span>
                    </>
                  )}
                  {(report.skill_selection.excluded_count ?? 0) >
                    report.skill_selection.excluded.length && (
                    <small>
                      {t(
                        "Показаны первые исключения",
                        "Showing first exclusions",
                      )}{" "}
                      · {report.skill_selection.excluded.length} /{" "}
                      {report.skill_selection.excluded_count}
                    </small>
                  )}
                  {report.skill_selection.excluded.map((x) => (
                    <small key={x.name}>
                      {t("Исключён", "Excluded")} · {x.name} ·{" "}
                      {exclusion(x.reason)}
                    </small>
                  ))}
                </div>
              )}
              {report.missing_required.length > 0 && (
                <p>
                  {t(
                    "Недоступны обязательные навыки",
                    "Missing required skills",
                  )}{" "}
                  · {report.missing_required.join(", ")}
                </p>
              )}
              {!report.recommendations.length && (
                <p>{t("Нет дополнительных совпадений", "No extra matches")}</p>
              )}
              {report.recommendations.map((x) => (
                <p key={x.id ?? x.name}>
                  {x.id ? (
                    <button onClick={() => select(x.id!)}>
                      {x.id.slice(0, 10)}
                    </button>
                  ) : (
                    x.name
                  )}{" "}
                  · {x.scope || x.classification} · {t("Текст", "Lexical")}{" "}
                  {x.lexical.toFixed(3)} · cos {x.cosine?.toFixed(3) ?? "—"} ·{" "}
                  {t("Балл", "Score")} {x.score.toFixed(3)}
                  {x.exact_id && <> · {t("Точное имя", "Exact ID")}</>}
                  {x.rarity != null && (
                    <>
                      {" "}
                      · {t("Редкость", "Rarity")} {x.rarity.toFixed(3)}
                    </>
                  )}
                  {x.added_bytes != null && (
                    <small>
                      {" "}
                      · +{x.added_bytes} {t("байт", "bytes")}
                      {!!x.dependencies?.length && (
                        <>
                          {" "}
                          ·{" "}
                          {t(
                            "Добавятся зависимости",
                            "Additional dependencies",
                          )}{" "}
                          · {x.dependencies.join(", ")}
                        </>
                      )}
                      {x.digest && <> · SHA-256 {x.digest.slice(0, 12)}</>}
                    </small>
                  )}
                  {x.evidence && (
                    <small>
                      {" "}
                      · {x.evidence.status} · {x.evidence.freshness} ·{" "}
                      {x.evidence.source}
                    </small>
                  )}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

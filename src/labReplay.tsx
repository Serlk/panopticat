import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Play, Pause } from "lucide-react";
import { LabResult } from "./LabResult";
import { LogPage } from "./TaskOutput";
import { api, type T } from "./api";
import { deliveryLabel, diagnosticLabel, type Delivery } from "./delivery";
import { dateTime } from "./centerParts";
import { searchMatcher } from "./filter";

export type OutputLink =
  | {
      status: "LINKED";
      kind: "command" | "check";
      number: number;
      ref: string;
      event: number;
    }
  | { status: "UNRECORDED" | "LIMIT" | "CLEANED" | "INVALID" };

export type ReplayEvent = {
  kimi_diagnostic?: import("./delivery").KimiDiagnostic;
  output?: OutputLink;
  id: number;
  restorable?: boolean;
  event: string;
  source?: string;
  at: number;
  task_id?: string;
  artifact_id?: string;
  version?: number;
  digest?: string;
  revision?: string;
  base_revision?: string;
  provider?: string;
  previous_provider?: string;
  attempt?: number;
  delivery?: Delivery;
  assigned_at?: number;
  reply_at?: number;
  replay_blocked?: boolean;
  event_cursor?: string;
  evaluation?: boolean;
  assigned_model?: string;
  profile_version?: number;
  skill?: string;
  reviewer?: string;
  test_at?: number;
  passed?: boolean;
};

const eventNames: Record<string, [string, string]> = {
  LAB_ADAPTER_TRIAL_RECORDED: ["Оценка адаптера LoRA", "LoRA evaluation"],
  LAB_CLASSIFIER_TRIAL_RECORDED: [
    "Оценка классификатора",
    "Classifier evaluation",
  ],
  LAB_PAIRED_PLAN_RECORDED: [
    "Парное сравнение моделей",
    "Paired model benchmark",
  ],
  LAB_ATLAS_TRIAL_RECORDED: [
    "Оценка поиска Atlas",
    "Atlas retrieval evaluation",
  ],
  LAB_SKILL_TRIAL_RECORDED: [
    "Оценка подбора навыков",
    "Skill matching evaluation",
  ],
  LAB_STRATA_PAIR_RECORDED: [
    "Сравнение режимов Strata",
    "Strata effort comparison",
  ],
  LAB_ADAPTER_REPLY: ["Ответ адаптера получен", "Adapter reply received"],
  LAB_PROVIDER_DELIVERY: ["Доставка задания", "Task delivery"],
  TASK_CREATED: ["Задача создана", "Task created"],
  TASK_QUEUED: ["В очереди", "Queued"],
  TASK_STARTED: ["Начато выполнение", "Task started"],
  TASK_COMPLETED: ["Выполнение завершено", "Task completed"],
  TASK_FAILED: ["Ошибка выполнения", "Task failed"],
  TASK_CANCELLED: ["Задача отменена", "Task cancelled"],
  PROVIDER_ASSIGNED: ["Назначен исполнитель", "Provider assigned"],
  FALLBACK_ACTIVATED: ["Смена исполнителя", "Provider handoff"],
  WAITING_FOR_PROVIDER: ["Ожидание исполнителя", "Waiting for provider"],
  TEST_COMPLETED: ["Проверки завершены", "Tests finished"],
  REVIEW_REQUESTED: ["Передано на ревью", "Review requested"],
  REVIEW_APPROVED: ["Результат одобрен", "Review approved"],
  REVIEW_REJECTED: ["Результат отклонён", "Review rejected"],
  REVIEW_INVALIDATED: ["Одобрение отозвано", "Approval invalidated"],
  CHANGES_REQUESTED: ["Запрошена доработка", "Changes requested"],
  INTEGRATION_STARTED: ["Начата интеграция", "Integration started"],
  INTEGRATION_COMPLETED: ["Изменения применены", "Changes integrated"],
  INTEGRATION_ROLLED_BACK: ["Изменения отменены", "Integration rolled back"],
  GIT_HEAD_OBSERVED: ["Зафиксирована ревизия Git", "Git HEAD observed"],
  HEAD_CHANGED: ["Смена ревизии Git", "Git HEAD changed"],
  BRANCH_CHANGED: ["Смена ветки", "Branch changed"],
  REPOSITORY_STATUS_CHANGED: ["Изменилось состояние Git", "Repository updated"],
  PROFILE_UPDATED: ["Профиль обновлён", "Profile updated"],
  TOOL_COMPLETED: ["Чтение навыка", "Skill read"],
};

function labelFor(row: ReplayEvent, t: T) {
  if (row.event === "LAB_PROVIDER_DELIVERY" && row.delivery)
    return deliveryLabel(row.delivery, t);
  if (row.event === "TOOL_COMPLETED" && row.output)
    return t("Команда завершена", "Command completed");
  const label = eventNames[row.event];
  return label ? t(...label) : row.event;
}

export function EventOutput({
  link,
  project,
  t,
}: {
  link: OutputLink;
  project: string;
  t: T;
}) {
  const [open, setOpen] = useState(false);
  if (link.status !== "LINKED") {
    const reason =
      link.status === "LIMIT"
        ? t(
            "Достигнут лимит сохранённых команд",
            "Command retention limit reached",
          )
        : link.status === "CLEANED"
          ? t("Рабочая область очищена", "Workspace cleaned")
          : link.status === "UNRECORDED"
            ? t("Привязка журнала не записана", "No log link recorded")
            : t(
                "Не удалось подтвердить связь с журналом",
                "Could not verify log reference",
              );
    return <small>{reason}</small>;
  }
  const title =
    link.kind === "command"
      ? t("Команда ", "Command ") + (link.number + 1)
      : t("Проверка ", "Check ") + link.number;
  return (
    <section className="lab-event-output">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {open
          ? t("Скрыть журнал", "Hide log")
          : t("Открыть журнал", "Open log")}{" "}
        · {title}
      </button>
      {open && (
        <LogPage
          t={t}
          endpoint={
            "lab/" + encodeURIComponent(project) + "/output/" + link.event
          }
          publication={link}
        />
      )}
    </section>
  );
}

type CopySummary = {
  files: number;
  omitted: number;
  bytes: number;
  digest: string;
  existing?: boolean;
  location?: string;
};

function HistoryCopy({
  row,
  project,
  csrf,
  t,
}: {
  row: ReplayEvent;
  project: string;
  csrf: string;
  t: T;
}) {
  const [plan, setPlan] = useState<CopySummary>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function prepare(confirm?: CopySummary) {
    if (busy) return;
    setError(false);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await api<CopySummary>(
        "lab/" + encodeURIComponent(project),
        {
          action: confirm ? "history_restore" : "history_preview",
          event_id: row.id,
          revision: row.revision,
          ...(confirm ? { digest: confirm.digest, confirmed: true } : {}),
        },
        csrf,
        controller.signal,
      );
      setPlan(result);
    } catch {
      if (!controller.signal.aborted) {
        setError(true);
        setPlan(undefined);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="lab-history-copy"
      aria-label={t("Отдельная копия", "Separate copy")}
      aria-busy={busy}
    >
      {plan ? (
        <>
          <div className="row wrap">
            <b>
              {t("Текстовых файлов", "Text files")} · {plan.files}
            </b>
            <span>
              {plan.bytes.toLocaleString()} {t("байт", "bytes")}
            </span>
            <span>
              {t("Пропущено", "Skipped")} · {plan.omitted}
            </span>
          </div>
          {plan.location ? (
            <>
              <strong role="status">
                {plan.existing
                  ? t("Существующая копия проверена", "Existing copy verified")
                  : t("Копия создана", "Copy created")}
              </strong>
              <small>
                {t(
                  "Путь относительно workspace_root. Открывайте файлы только как текст.",
                  "Relative to workspace_root. Open files as text only.",
                )}
              </small>
              <code>{plan.location}</code>
            </>
          ) : (
            <>
              <small>
                {t(
                  "Сохранятся разрешённые тексты из этого коммита. Текущая папка, ветка и незакоммиченные правки останутся без изменений.",
                  "Only permitted text from this commit will be saved. The current directory, branch and uncommitted changes will be preserved.",
                )}
              </small>
              <code>SHA-256 · {plan.digest}</code>
              <div className="row wrap">
                <button disabled={busy} onClick={() => prepare(plan)}>
                  {t("Создать отдельную копию", "Create separate copy")}
                </button>
                <button disabled={busy} onClick={() => setPlan(undefined)}>
                  {t("Отмена", "Cancel")}
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <div className="row wrap">
          <button disabled={busy} onClick={() => prepare()}>
            {t("Проверить состав копии", "Preview copy")}
          </button>
          <small>{t("Только чтение Git", "Read-only Git access")}</small>
        </div>
      )}
      {busy && <small role="status">{t("Идёт проверка…", "Checking…")}</small>}
      {error && (
        <small role="alert">
          {t(
            "Копия недоступна. Проверьте права, ревизию и лимиты хранения.",
            "Copy unavailable. Check access, revision and storage limits.",
          )}
        </small>
      )}
    </section>
  );
}

export function LabReplay({
  project,
  csrf,
  rows,
  t,
  query,
  older,
  newer,
  atEvent,
}: {
  project: string;
  csrf: string;
  rows: ReplayEvent[];
  t: T;
  query: string;
  older?: () => void;
  newer?: () => void;
  atEvent: (at: number, cursor?: string) => void;
}) {
  const matches = searchMatcher(query);
  function recorded(at: number) {
    return (
      dateTime(at) +
      "." +
      String(new Date(at * 1000).getMilliseconds()).padStart(3, "0")
    );
  }
  const visible = rows
    .filter((v) =>
      matches(
        v.event,
        v.delivery ?? "",
        labelFor(v, t),
        v.source ?? "",
        v.task_id ?? "",
        v.artifact_id ?? "",
        v.digest ?? "",
        v.revision ?? "",
        v.base_revision ?? "",
        v.provider ?? "",
        v.previous_provider ?? "",
        v.skill ?? "",
        v.reviewer ?? "",
        v.assigned_model ?? "",
      ),
    )
    .reverse();
  const [index, setIndex] = useState(Math.max(0, visible.length - 1));
  const [playing, setPlaying] = useState(false);
  const last = visible.length - 1;
  const pos = Math.min(last, index);
  const current = visible[pos];
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = list.current;
    const active = box?.querySelector('[aria-current="step"]');
    if (!box || !active) return;
    const item = active.getBoundingClientRect();
    const bounds = box.getBoundingClientRect();
    if (item.top < bounds.top) box.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom)
      box.scrollTop += item.bottom - bounds.bottom;
  }, [pos, current?.id]);
  function select(n: number) {
    setPlaying(false);
    setIndex(n);
  }
  useEffect(() => {
    if (!playing) return;
    if (pos >= last) {
      setPlaying(false);
      return;
    }
    const id = window.setTimeout(() => setIndex(pos + 1), 1250);
    const pause = () => {
      if (document.hidden) setPlaying(false);
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("visibilitychange", pause);
    };
  }, [playing, pos, last]);
  const label = playing
    ? t("Пауза", "Pause")
    : t("Воспроизвести страницу", "Play page");
  return (
    <section
      className="lab-replay"
      aria-label={t("Лента истории", "History stream")}
    >
      <div className="row wrap">
        <button disabled={!older} onClick={older}>
          {t("Более ранние", "Older events")}
        </button>
        <button disabled={!newer} onClick={newer}>
          {t("Более поздние", "Newer events")}
        </button>
        <small>
          {t("На странице", "On page")} · {visible.length}
        </small>
      </div>
      {current ? (
        <>
          <div className="lab-replay-controls">
            <button
              aria-label={t("Предыдущее событие", "Previous event")}
              disabled={pos === 0}
              onClick={() => select(pos - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              title={label}
              aria-label={label}
              disabled={!last}
              onClick={() => {
                if (!playing && pos >= last) setIndex(0);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <button
              aria-label={t("Следующее событие", "Next event")}
              disabled={pos >= last}
              onClick={() => select(pos + 1)}
            >
              <ChevronRight size={15} />
            </button>
            <input
              aria-label={t("Позиция в истории", "Position in history")}
              type="range"
              min={0}
              max={last}
              value={pos}
              onChange={(e) => select(e.target.valueAsNumber)}
            />
            <small>
              {pos + 1} / {visible.length}
            </small>
          </div>
          <article className="lab-record">
            <div className="row wrap">
              <strong>{labelFor(current, t)}</strong>
              <small>{current.event}</small>
              <small>
                {recorded(current.at)} · {current.source || "—"}
              </small>
              <button onClick={() => atEvent(current.at, current.event_cursor)}>
                {t("Срез на этот момент", "View as of event")}
              </button>
            </div>
            <div className="row wrap">
              {current.task_id && <code>{current.task_id}</code>}
              {current.provider && (
                <b>
                  {current.previous_provider &&
                    current.previous_provider + " → "}
                  {current.provider}
                </b>
              )}
              {current.attempt != null && (
                <span>
                  {t("Попытка", "Attempt")} {current.attempt}
                </span>
              )}
              {current.event === "PROVIDER_ASSIGNED" && (
                <span>
                  {deliveryLabel(current.delivery ?? "UNRECORDED", t)}
                </span>
              )}
              {current.assigned_at != null && (
                <span>
                  {t("Назначение", "Assigned")} ·{" "}
                  {recorded(current.assigned_at)}
                </span>
              )}
              {current.reply_at != null && (
                <span>
                  {t("Возврат из адаптера", "Adapter returned")} ·{" "}
                  {recorded(current.reply_at)}
                </span>
              )}
              {current.kimi_diagnostic && (
                <span>{diagnosticLabel(current.kimi_diagnostic, t)}</span>
              )}
              {current.replay_blocked && (
                <strong>
                  {t(
                    "На тот момент повтор был заблокирован",
                    "Retry was blocked at this point",
                  )}
                </strong>
              )}
              {current.assigned_model && (
                <span>
                  {t("Назначенная модель", "Assigned model")} ·{" "}
                  {current.assigned_model}
                </span>
              )}
              {current.skill && (
                <span>
                  {t("Прочитан навык", "Skill read")} · {current.skill}
                </span>
              )}
              {current.profile_version != null && (
                <span>
                  {t("Профиль", "Profile")} v{current.profile_version}
                </span>
              )}
              {current.artifact_id && (
                <span>
                  {current.artifact_id} v{current.version}
                </span>
              )}
              {current.reviewer && (
                <span>
                  {t("Проверил", "Reviewed by")} · {current.reviewer}
                </span>
              )}
              {current.test_at != null && (
                <span>
                  {t("Проверка", "Test")} · {dateTime(current.test_at)}
                </span>
              )}
              {current.passed != null && (
                <span>
                  {current.passed
                    ? t("Тест пройден", "Test passed")
                    : t("Тест не пройден", "Test failed")}
                </span>
              )}
            </div>
            {current.event === "LAB_ADAPTER_REPLY" && (
              <small>
                {t(
                  "Сохранение результата и ревью отмечаются отдельно.",
                  "Saving the result and review are recorded separately.",
                )}
              </small>
            )}
            {current.base_revision && (
              <code>
                {t("База", "Base")} · {current.base_revision}
              </code>
            )}
            {current.revision && <code>Git · {current.revision}</code>}
            {current.digest && <code>SHA-256 · {current.digest}</code>}
            {!playing && current.evaluation && current.event_cursor && (
              <LabResult
                key={JSON.stringify([
                  project,
                  current.id,
                  current.event_cursor,
                ])}
                project={project}
                id={current.id}
                t={t}
                cursor={current.event_cursor}
              />
            )}
            {!playing && current.output && (
              <EventOutput
                key={[
                  project,
                  current.id,
                  current.output.status === "LINKED"
                    ? current.output.ref
                    : current.output.status,
                ].join(":")}
                link={current.output}
                project={project}
                t={t}
              />
            )}
            {!playing && current.restorable && current.revision && (
              <HistoryCopy
                key={project + ":" + current.id + ":" + current.revision}
                row={current}
                t={t}
                project={project}
                csrf={csrf}
              />
            )}
          </article>
          <div ref={list} className="lab-event-list">
            {visible.map((row, i) => (
              <button
                type="button"
                key={row.id}
                aria-current={i === pos ? "step" : undefined}
                onClick={() => select(i)}
              >
                <small>{dateTime(row.at)}</small>
                <span title={row.event}>{labelFor(row, t)}</span>
                <span>
                  {row.provider || row.source || "—"} ·{" "}
                  {row.task_id?.slice(0, 8) ||
                    row.artifact_id?.slice(0, 18) ||
                    row.revision?.slice(0, 10) ||
                    row.profile_version ||
                    ""}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="lab-caption">
          {t(
            "На этой странице нет подходящих событий.",
            "No matching events on this page.",
          )}
        </p>
      )}
    </section>
  );
}

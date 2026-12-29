import { replayBlocked } from "./delivery";
import { Picker, projectOptions, numbers } from "./Picker";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import {
  Plus,
  X,
  CornerDownRight,
  GripVertical,
  Copy,
  Send,
} from "lucide-react";
import { clock, type T } from "./api";
import { dependencySatisfied } from "./dependencies";
import { Badge, type Props } from "./views";
import type { Task } from "./types";
import {
  cardFields,
  newDraft,
  rememberDraft,
  useTaskDrafts,
  type TaskDraft,
} from "./taskDrafts";
import { requestId, useSnapshot } from "./centerApi";
import {
  ReadinessNote,
  TaskStage,
  taskStageLabel,
  type Readiness,
} from "./TaskActions";
import "./taskEditor.css";
export { TaskDraftProvider, useTaskDrafts } from "./taskDrafts";

const TaskAdvanced = lazy(() => import("./TaskAdvanced"));

const lanes = (t: T) => [
  [t("Планы", "Backlog"), "CREATED"],
  [t("Готовы", "Ready"), "READY", "QUEUED"],
  [t("В работе", "Running"), "IN_PROGRESS", "RUNNING", "APPLYING"],
  [t("Блокировка", "Blocked"), "BLOCKED", "STALE", "WAITING_FOR_PROVIDER"],
  [t("Ревью", "Review"), "REVIEW_PENDING"],
  [t("Доработка", "Changes"), "CHANGES_REQUESTED"],
  [t("Одобрены", "Approved"), "APPROVED"],
  [t("Завершены", "Completed"), "COMPLETED", "PROPOSAL_ACCEPTED", "APPLIED"],
  [t("Ошибки", "Failed"), "FAILED", "REJECTED", "CANCELLED"],
];
const movable = ["CREATED", "READY", "IN_PROGRESS", "BLOCKED", "COMPLETED"];
const finishedLanes = ["COMPLETED", "FAILED"];
const stagePreference = "pc.board.allStages";

type BoardProps = Props & {
  project: string;
  fixedProject?: string;
  csrf?: string;
  extra?: React.ReactNode;
  listOnly?: boolean;
  openOnly: boolean;
  onlyOpen: (openOnly: boolean) => void;
  createTask?: () => void;
};

export function Board(p: BoardProps) {
  const { data, t, control, select, manage, tasks } = p;
  const [create, show] = useState(false);
  const [drag, setDrag] = useState<Task>();
  const [over, target] = useState("");
  const [allStages, setAllStages] = useState(() => {
    try {
      return localStorage.getItem(stagePreference) === "1";
    } catch {
      return false;
    }
  });
  const { openOnly, onlyOpen } = p;

  function toggleStages() {
    const next = !allStages;
    setAllStages(next);
    try {
      localStorage.setItem(stagePreference, next ? "1" : "0");
    } catch {
      // The selected view still works when storage is unavailable.
    }
  }

  const projects = new Map(data.projects.map((x) => [x.id, x]));
  const allTasks = new Map(data.tasks.map((x) => [x.task_id, x]));

  function blockReason(x: Task) {
    if (x.status === "QUEUED") {
      const project = projects.get(x.project);
      if (data.controls.paused) return t("Очередь на паузе", "Queue paused");
      if (project?.archived) return t("Проект в архиве", "Project is archived");
      if (project?.stage === "PAUSED")
        return t("Проект на паузе", "Project paused");
      if (x.depends_on.some((id) => !dependencySatisfied(allTasks.get(id))))
        return t("Ожидает зависимость", "Waiting for a dependency");
    }
    if (replayBlocked(x))
      return t(
        "Исход неизвестен · повтор заблокирован",
        "Outcome unknown · retry blocked",
      );
    if (x.status === "WAITING_FOR_PROVIDER")
      return t("Ожидает исполнителя", "Waiting for a provider");
    if (x.status === "STALE")
      return t("Нет свежих событий", "No recent events");
    if (x.status === "BLOCKED")
      return t("Уточните причину в карточке", "Check card for blocker");
  }
  const reasons = new Map(tasks.map((x) => [x.task_id, blockReason(x)]));
  const grouped = lanes(t).map(([name, ...states]) => {
    const status = states[0];
    const hidden = openOnly && finishedLanes.includes(status);
    return {
      name,
      status,
      hidden,
      items: hidden
        ? []
        : tasks
            .filter((x) =>
              states.includes(
                x.status === "QUEUED" && reasons.get(x.task_id)
                  ? "BLOCKED"
                  : x.status,
              ),
            )
            .sort((a, b) => b.priority - a.priority || b.updated - a.updated),
    };
  });
  const populated = grouped.filter((lane) => lane.items.length > 0);
  const visible = allStages ? grouped : populated;
  const empty = allStages
    ? []
    : grouped.filter((lane) => !lane.hidden && !lane.items.length);
  const onlyFinished =
    tasks.length > 0 &&
    !populated.some((lane) => !finishedLanes.includes(lane.status));
  const eligible = data.projects.some(
    (v) => !v.archived && (!p.project || v.id === p.project),
  );
  function lane({ name, status, items, hidden }: (typeof grouped)[number]) {
    const can = drag && movable.includes(status);
    const classes = [
      "task-lane",
      over === status ? "drop" : can ? "target" : "",
    ];
    if (!items.length) classes.push("task-lane-empty");
    return (
      <section
        key={status}
        id={"lane-" + status}
        data-lane={status}
        className={classes.join(" ")}
        onDragOver={(e) => {
          if (can) {
            e.preventDefault();
            target(status);
          }
        }}
        onDrop={(e) => {
          if (!can || !drag) return;
          e.preventDefault();
          if (drag.status !== status)
            void control("card_update", null, drag.task_id, {
              version: drag.version,
              card: { ...cardFields(drag), status },
            });
          setDrag(undefined);
          target("");
        }}
      >
        <header>
          <b>{name}</b>
          <em>{items.length}</em>
        </header>
        {allStages && !items.length && (
          <div className="task-lane-placeholder">
            {can
              ? t("Перетащите карточку сюда", "Drop card here")
              : hidden
                ? t("Скрыто фильтром", "Hidden by filter")
                : t("Нет карточек", "No cards")}
          </div>
        )}
        {items.map((x) => {
          const project = projects.get(x.project),
            editable = manage && !project?.archived && x.source === "manual";
          const parent = x.parent_id ? allTasks.get(x.parent_id) : undefined;
          return (
            <button
              className="card pad"
              id={"task-" + x.task_id}
              key={x.task_id}
              draggable={editable}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", x.task_id);
                setDrag(x);
              }}
              onDragEnd={() => {
                setDrag(undefined);
                target("");
              }}
              onClick={() => select(x.task_id)}
            >
              <small className="task-card-project">
                {project?.name || x.project} ·{" "}
                {x.owner === "unassigned"
                  ? t("Без исполнителя", "Unassigned")
                  : x.owner}
              </small>
              {parent && (
                <small className="cut">
                  <CornerDownRight size={12} />
                  {parent.title}
                </small>
              )}
              <strong className="task-card-title">{x.title}</strong>
              {x.milestone && <small>◆ {x.milestone}</small>}
              <span className="row task-card-state">
                {editable && <GripVertical size={14} />}
                {(x.status !== status || taskStageLabel(x, t)) &&
                  !reasons.get(x.task_id) && <TaskStage task={x} t={t} />}
                {x.priority !== 0 && (
                  <b>
                    P{x.priority > 0 ? "+" : ""}
                    {x.priority}
                  </b>
                )}
              </span>
              {reasons.get(x.task_id) && (
                <small
                  className="task-card-blocked"
                  title={x.reason ?? undefined}
                >
                  {reasons.get(x.task_id)}
                </small>
              )}
              <small className="task-card-origin">
                {x.source === "codex"
                  ? t("Ход Codex", "Codex turn")
                  : x.origin_turn
                    ? t("Поручение из чата", "Chat assignment")
                    : x.source === "progress"
                      ? t("Из чата", "From chat")
                      : x.source === "manual"
                        ? t("Ручная", "Manual")
                        : t("Воркер", "Worker")}{" "}
                · {clock(x.updated)}
              </small>
            </button>
          );
        })}
      </section>
    );
  }
  const stacked = p.listOnly;
  return (
    <div className="task-board">
      <div className="row wrap task-board-toolbar">
        <button
          className="accent"
          disabled={!manage || !eligible}
          onClick={() => (p.createTask ? p.createTask() : show(true))}
        >
          <Plus size={16} />
          {t("Новая задача", "New task")}
        </button>
        {!manage && <small>{t("Только просмотр", "Read only")}</small>}
        {!manage && (
          <button type="button" onClick={() => control("logout")}>
            {t("Подключить заново", "Pair again")}
          </button>
        )}
        {manage && !eligible && (
          <small>
            {t(
              "Выберите проект вне архива.",
              "Select a project that is not archived.",
            )}
          </small>
        )}
        <small>
          {populated.reduce((n, lane) => n + lane.items.length, 0)} /{" "}
          {tasks.length} {t("карточек", "cards")}
        </small>
        <span className="spacer" />
        {p.extra}
        <button aria-pressed={openOnly} onClick={() => onlyOpen(!openOnly)}>
          {t("Только открытые", "Open only")}
        </button>
        <button aria-pressed={allStages} onClick={toggleStages}>
          {t("Все стадии", "All stages")}
        </button>
      </div>
      {onlyFinished && (
        <small className="task-board-status">
          {t(
            "Нет открытых задач в этом представлении",
            "No open tasks in this view",
          )}
        </small>
      )}
      <div
        className={
          "board task-board-scroll" + (stacked ? " task-board-list" : "")
        }
        aria-label={t("Стадии задач", "Task stages")}
        role="region"
        tabIndex={0}
      >
        <div
          className="task-board-populated"
          style={
            {
              "--lane-count": Math.max(visible.length, 1),
            } as React.CSSProperties
          }
        >
          {visible.map(lane)}
          {!visible.length && !onlyFinished && (
            <small className="task-board-empty-message">
              {t("Нет карточек по этим фильтрам", "No matching cards")}
            </small>
          )}
        </div>
        {!!empty.length && (
          <div
            className="task-board-empty"
            aria-label={t("Пустые стадии", "Empty stages")}
          >
            {empty.map(lane)}
          </div>
        )}
      </div>
      {create && (
        <Editor {...p} initial={p.project} close={() => show(false)} />
      )}
    </div>
  );
}

type EditorProps = Pick<
  Props,
  "data" | "t" | "select" | "manage" | "control"
> & {
  item?: Task;
  initial?: string;
  fixedProject?: string;
  csrf?: string;
  advanced?: boolean;
  close: () => void;
  onQueued?: () => void;
};

export function Editor(p: EditorProps) {
  const {
    item,
    initial,
    fixedProject,
    data,
    t,
    close,
    select,
    manage,
    control,
    csrf,
  } = p;
  const modal = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // React portals for pickers remain usable. Prevent keyboard access behind the dialog.
    const elem = modal.current;
    if (!elem) return;
    const siblings: HTMLElement[] = [];
    for (
      let child: HTMLElement | null = elem;
      child?.parentElement && child.parentElement !== document.body;
      child = child.parentElement
    )
      for (const node of child.parentElement.children)
        if (node instanceof HTMLElement && node !== child && !node.inert) {
          siblings.push(node);
          node.inert = true;
        }
    if (!elem.contains(document.activeElement))
      elem.querySelector("button")?.focus();
    return () => {
      for (const node of siblings) node.inert = false;
    };
  }, []);
  const drafts = useTaskDrafts();
  const [child, add] = useState(false);
  const x = child ? undefined : item;
  const [id, project] = useState(
    () =>
      item?.project ||
      fixedProject ||
      initial ||
      data.projects.find((v) => !v.archived)?.id ||
      "",
  );
  const [entry, update] = useState<TaskDraft>(
    () => (!item && drafts.get(id)) || newDraft(item),
  );
  const [advanced, useAdvanced] = useState(!!p.advanced && !!csrf && !item);
  const request = useRef<{ key: string; id: string } | undefined>(undefined);
  const inFlight = useRef(false);
  const [busy, wait] = useState(false);
  const [failure, fail] = useState(false);
  const [copied, copy] = useState(false);
  const [version] = useState(item?.version);
  const [original] = useState(() => cardFields(item));
  const titleId = useId();
  const draft = entry.card;
  const oversized = draft.title.length > 240 || draft.criteria.length > 1000;
  const needsAdvanced = Boolean(
    entry.paths.trim() ||
    entry.role ||
    (entry.provider !== "auto" && entry.provider !== draft.owner) ||
    entry.kind !== "task" ||
    entry.risk !== "normal" ||
    entry.localOnly ||
    entry.dependencies.length,
  );
  const useSharedDraft = !item;
  const envelopeChanged =
    !!item && JSON.stringify(draft) !== JSON.stringify(original);
  function put(next: TaskDraft) {
    update(next);
    if (useSharedDraft) rememberDraft(drafts, id, next);
  }
  function set(card: TaskDraft["card"]) {
    put({ ...entry, card });
  }
  function changeProject(next: string) {
    if (
      fixedProject ||
      !data.projects.some((item) => item.id === next && !item.archived)
    )
      return;
    copy(false);
    fail(false);
    project(next);
    update(drafts.get(next) ?? newDraft());
  }
  function askClose() {
    if (inFlight.current) return;
    if (
      envelopeChanged &&
      !window.confirm(
        t("Закрыть без сохранения изменений?", "Close without saving changes?"),
      )
    )
      return;
    close();
  }
  const current = data.projects.find((v) => v.id === id);
  const editable =
    manage && !!current && !current.archived && (!x || x.source === "manual");
  const isStrata = draft.owner === "strata";
  const readiness = useSnapshot<Readiness>(
    editable && id ? "readiness/" + encodeURIComponent(id) : "",
    [current?.revision, current?.profile_version, current?.stage].join("/"),
  );
  const localReady =
    current?.strata_allowed &&
    !current.strata_reason &&
    data.strata &&
    !["DISABLED", "DRAINING", "UNSUPPORTED", "PAUSED"].includes(
      data.strata.health,
    ) &&
    !data.controls.force_codex;
  const queuePaused = data.controls.paused || current?.stage === "PAUSED";
  const eligible = current?.providers ?? [];
  const canLaunch =
    editable &&
    !busy &&
    !oversized &&
    !needsAdvanced &&
    !!draft.title.trim() &&
    !!draft.criteria.trim() &&
    ["CREATED", "READY"].includes(draft.status) &&
    !queuePaused;
  const dispatchReady =
    canLaunch &&
    (isStrata
      ? localReady
      : current?.allowed &&
        !readiness.data?.reason &&
        (draft.owner === "unassigned" ||
          draft.owner === "auto" ||
          (eligible.includes(draft.owner) &&
            (draft.owner !== "kimi" ||
              (current.kimi_enabled !== false &&
                !data.controls.pause_kimi &&
                !data.controls.force_codex)))));
  const target = draft.owner === "unassigned" ? "auto" : draft.owner;
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !ev.defaultPrevented) askClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  async function send(provider?: string) {
    if (
      inFlight.current ||
      !editable ||
      oversized ||
      needsAdvanced ||
      !draft.title.trim() ||
      (provider &&
        !(provider === "strata" ? localReady && canLaunch : dispatchReady))
    )
      return;
    inFlight.current = true;
    wait(true);
    const action = provider ? "card_launch" : x ? "card_update" : "card_create";
    const card = provider
      ? { ...draft, owner: provider, status: "READY" }
      : draft;
    const key = JSON.stringify([
      action,
      x?.task_id || id,
      x ? version : 0,
      card,
    ]);
    if (request.current?.key !== key)
      request.current = { key, id: requestId() };
    try {
      const ok = await control(action, null, x?.task_id || id, {
        version: x ? version : 0,
        card,
        request_id: provider || !x ? request.current.id : undefined,
      });
      fail(!ok);
      if (ok) {
        if (useSharedDraft) drafts.delete(id);
        close();
      }
    } finally {
      inFlight.current = false;
      wait(false);
    }
  }
  return (
    <div ref={modal} className="shade task-editor-shade" onClick={askClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="drawer task-editor-drawer"
        onClick={(ev) => ev.stopPropagation()}
      >
        <header>
          <b id={titleId}>
            {child
              ? t("Подзадача", "Subtask")
              : x
                ? t("Карточка", "Task details")
                : t("Новая задача", "New task")}
          </b>
          <span className="spacer" />
          <button disabled={busy} onClick={askClose} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <div className="pad task-editor-body">
          {!item && manage && csrf && (
            <div className="row wrap task-form-tabs">
              <button
                type="button"
                aria-pressed={!advanced}
                disabled={busy}
                onClick={() => useAdvanced(false)}
              >
                {t("Карточка", "Card")}
              </button>
              <button
                type="button"
                aria-pressed={advanced}
                disabled={busy}
                onClick={() => {
                  if (
                    !advanced &&
                    entry.provider === "auto" &&
                    draft.owner !== "unassigned"
                  )
                    put({ ...entry, provider: draft.owner });
                  useAdvanced(true);
                }}
              >
                {t("Расширенный запуск", "Advanced launch")}
              </button>
              {!!(
                draft.title ||
                draft.criteria ||
                entry.paths ||
                entry.dependencies.length
              ) && (
                <button
                  type="button"
                  disabled={busy}
                  className="task-clear-draft"
                  onClick={() => {
                    if (
                      window.confirm(
                        t(
                          "Очистить черновик этого проекта?",
                          "Clear this project's draft?",
                        ),
                      )
                    )
                      put(newDraft());
                  }}
                >
                  {t("Очистить", "Clear")}
                </button>
              )}
            </div>
          )}
          {item && (
            <small>
              {current?.name} · {item.title}
            </small>
          )}
          {advanced && csrf && !item && manage ? (
            <Suspense
              fallback={
                <p role="status">
                  {t("Проверяем исполнителей…", "Checking providers…")}
                </p>
              }
            >
              <TaskAdvanced
                data={data}
                project={id}
                fixedProject={fixedProject}
                draft={entry}
                update={put}
                changeProject={changeProject}
                csrf={csrf}
                readiness={readiness.data}
                readinessError={readiness.error}
                pending={busy}
                started={() => {
                  inFlight.current = true;
                  wait(true);
                }}
                finished={(ok) => {
                  inFlight.current = false;
                  wait(false);
                  if (ok) {
                    drafts.delete(id);
                    p.onQueued?.();
                    close();
                  }
                }}
                t={t}
              />
            </Suspense>
          ) : editable ? (
            <form
              className="editor"
              onSubmit={(ev) => {
                ev.preventDefault();
                void send();
              }}
            >
              <fieldset className="task-card-fields" disabled={busy}>
                {!item && (
                  <label>
                    {t("Проект", "Project")}
                    <Picker
                      t={t}
                      value={id}
                      onChange={changeProject}
                      disabled={!!fixedProject || busy}
                      options={projectOptions(
                        data.projects.filter((v) => !v.archived),
                      )}
                    />
                  </label>
                )}
                <ReadinessNote
                  readiness={readiness.data}
                  error={readiness.error}
                  localAnalysis={isStrata}
                  t={t}
                />
                <label>
                  {t("Задача", "Title")}
                  <input
                    autoFocus
                    required
                    maxLength={240}
                    value={draft.title}
                    onChange={(ev) => set({ ...draft, title: ev.target.value })}
                  />
                </label>
                {!!current?.milestones.length && (
                  <label>
                    {t("Этап проекта", "Milestone")}
                    <Picker
                      t={t}
                      value={draft.milestone || ""}
                      onChange={(v) => set({ ...draft, milestone: v || null })}
                      options={[
                        { value: "", label: "—" },
                        ...current.milestones.map((v) => ({
                          value: v,
                          label: v,
                        })),
                      ]}
                    />
                  </label>
                )}
                <label>
                  {t("Критерии приёмки", "Acceptance criteria")}
                  <textarea
                    rows={4}
                    maxLength={1000}
                    value={draft.criteria}
                    onChange={(ev) =>
                      set({ ...draft, criteria: ev.target.value })
                    }
                  />
                </label>
                <div className="row wrap">
                  <label>
                    {t("Исполнитель", "Assignee")}
                    <Picker
                      t={t}
                      value={draft.owner}
                      onChange={(owner) =>
                        put({
                          ...entry,
                          card: { ...draft, owner },
                          provider: owner === "unassigned" ? "auto" : owner,
                        })
                      }
                      options={[
                        {
                          value: "unassigned",
                          label: t("Не назначен", "Unassigned"),
                        },
                        { value: "auto", label: "AUTO" },
                        { value: "codex", label: "Codex" },
                        {
                          value: "kimi",
                          label: current?.allowed ? "Kimi" : "Kimi · WATCH",
                          disabled:
                            !current?.allowed || current.kimi_enabled === false,
                        },
                        {
                          value: "strata",
                          label: t(
                            "Strata · локальный анализ",
                            "Strata · local analysis",
                          ),
                          disabled: current?.strata_allowed !== true,
                        },
                      ]}
                    />
                  </label>
                  <label>
                    {t("Стадия", "Stage")}
                    <Picker
                      t={t}
                      value={draft.status}
                      onChange={(status) => set({ ...draft, status })}
                      options={[
                        ...lanes(t)
                          .filter(([, s]) => movable.includes(s))
                          .map(([label, value]) => ({ label, value })),
                        {
                          value: "CANCELLED",
                          label: t("Отменено", "Cancelled"),
                        },
                      ]}
                    />
                  </label>
                  <label>
                    {t("Приоритет", "Priority")}
                    <Picker
                      t={t}
                      value={draft.priority}
                      onChange={(v) => set({ ...draft, priority: +v })}
                      options={numbers(5, -5)}
                    />
                  </label>
                </div>
                {needsAdvanced && (
                  <div className="row wrap">
                    <small>
                      {t(
                        "В карточке нет расширенных параметров. Запустите задачу с этими параметрами или сбросьте их перед сохранением.",
                        "Cards only store basic fields. Launch with the advanced settings or clear them before saving.",
                      )}
                    </small>
                    <button
                      type="button"
                      onClick={() => put({ ...newDraft(), card: draft })}
                    >
                      {t("Сбросить параметры запуска", "Clear launch settings")}
                    </button>
                  </div>
                )}
                {oversized && (
                  <p role="alert">
                    {t(
                      "Для карточки сократите заголовок до 240 знаков и критерии до 1000.",
                      "Shorten the title to 240 characters and criteria to 1,000 for a card.",
                    )}
                  </p>
                )}
                <small>
                  {item
                    ? t(
                        "Запуск передаёт задачу в очередь.",
                        "Run submits the task to the queue.",
                      )
                    : t(
                        "Закрытый черновик можно открыть снова, пока это окно работает.",
                        "Reopen the draft while this window is running.",
                      )}
                </small>
                <button
                  className="task-plan-button"
                  aria-label={t("Сохранить", "Save")}
                  title={t(
                    "Сохранить карточку без запуска",
                    "Save planning card",
                  )}
                  disabled={
                    busy || oversized || needsAdvanced || !draft.title.trim()
                  }
                >
                  {item || draft.status !== "CREATED"
                    ? t("Сохранить", "Save")
                    : t("В планы", "Add to backlog")}
                </button>
                {failure && (
                  <p role="alert">
                    {t(
                      "Изменения отклонены. Проверьте поля и откройте карточку заново.",
                      "Change refused. Check the fields and reopen this card.",
                    )}
                  </p>
                )}
                {!needsAdvanced &&
                  ["CREATED", "READY"].includes(draft.status) && (
                    <>
                      {queuePaused ? (
                        <small>
                          {t(
                            "Очередь или проект на паузе",
                            "Queue or project paused",
                          )}
                        </small>
                      ) : (
                        !draft.criteria.trim() && (
                          <small>
                            {t(
                              "Для запуска укажите критерии приёмки.",
                              "Add acceptance criteria to start.",
                            )}
                          </small>
                        )
                      )}
                      {draft.owner === "codex" &&
                        !eligible.includes("codex") && (
                          <small>
                            {t(
                              "Фоновый Codex для этого проекта не разрешён. Можно скопировать задачу в чат.",
                              "Background Codex is not allowed for this project. Copy the task to your chat.",
                            )}
                          </small>
                        )}
                      {!isStrata &&
                        current?.allowed &&
                        (target === "auto" || eligible.includes(target)) && (
                          <button
                            className="accent"
                            type="button"
                            disabled={!dispatchReady}
                            onClick={() => void send(target)}
                          >
                            <Send size={14} />
                            {t("Запустить", "Run")} ·{" "}
                            {target === "auto"
                              ? "AUTO"
                              : target === "kimi"
                                ? "Kimi"
                                : "Codex"}
                          </button>
                        )}
                      {current?.strata_allowed && (
                        <button
                          className="accent"
                          type="button"
                          disabled={!localReady || !canLaunch}
                          onClick={() => void send("strata")}
                        >
                          <Send size={14} />
                          {t("Запустить анализ", "Run analysis")} · Strata
                        </button>
                      )}
                    </>
                  )}
                {draft.owner === "codex" && (
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(
                        draft.title + "\n" + draft.criteria,
                      );
                      copy(true);
                    }}
                  >
                    <Copy size={14} />
                    {copied
                      ? t("Скопировано для чата Codex", "Copied for Codex chat")
                      : t("Скопировать в чат Codex", "Copy for Codex chat")}
                  </button>
                )}
              </fieldset>
            </form>
          ) : (
            x && (
              <>
                <h3>{x.title}</h3>
                {x.source === "progress" ? (
                  <>
                    <TaskStage task={x} t={t} />
                    <p>
                      {t(
                        "Этап отмечен агентом в чате. Эта карточка не запускает воркер и не подтверждает принятие изменений.",
                        "Reported from chat. This card does not launch a worker or approve changes.",
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <Badge s={x.status} />
                    <p>{x.criteria || x.summary}</p>
                  </>
                )}
                {x.source === "codex" && (
                  <>
                    <p>
                      {t(
                        "Здесь показана активность Codex. Статус относится к ходу чата. Переписка остаётся в исходном чате. Для фоновой работы попросите агента делегировать отдельную задачу через Panopticat.",
                        "This card shows Codex activity. Its status tracks the chat turn. The conversation stays in your original chat. To start background work, ask the agent to delegate a separate task through Panopticat.",
                      )}
                    </p>
                    <small>{x.session}</small>
                    {data.events
                      .filter((ev) => ev.task_id === x.task_id)
                      .slice(0, 20)
                      .map((ev) => (
                        <small key={ev.event_id}>
                          {clock(ev.timestamp)} · {ev.event_type}{" "}
                          {ev.sanitized_payload.tool}
                        </small>
                      ))}
                  </>
                )}
              </>
            )
          )}
          {x && (
            <>
              <div className="row wrap tools">
                {manage && !current?.archived && (
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        envelopeChanged &&
                        !window.confirm(
                          t(
                            "Создать подзадачу без сохранения правок?",
                            "Create subtask without saving edits?",
                          ),
                        )
                      )
                        return;
                      add(true);
                      set({ ...cardFields(), parent_id: x.task_id });
                    }}
                  >
                    <Plus size={14} />
                    {t("Подзадача", "Subtask")}
                  </button>
                )}
                {data.tasks
                  .filter(
                    (y) =>
                      y.parent_id === x.task_id || y.task_id === x.parent_id,
                  )
                  .map((y) => (
                    <button
                      key={y.task_id}
                      className="cut"
                      onClick={() => {
                        if (
                          inFlight.current ||
                          (envelopeChanged &&
                            !window.confirm(
                              t(
                                "Перейти без сохранения изменений?",
                                "Go to the task without saving changes?",
                              ),
                            ))
                        )
                          return;
                        select(y.task_id);
                      }}
                    >
                      {y.task_id === x.parent_id ? "↑" : "↳"} {y.title}
                    </button>
                  ))}
              </div>
              {(x.reports ?? x.history).map(([at, s], i) => (
                <small key={i}>
                  {new Date(at * 1000).toLocaleString()} ·{" "}
                  {x.reports ? (taskStageLabel({ ...x, phase: s }, t) ?? s) : s}
                </small>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

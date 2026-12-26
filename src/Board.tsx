import { Picker, projectOptions, numbers } from "./Picker";
import { useEffect, useState } from "react";
import {
  Plus,
  X,
  CornerDownRight,
  GripVertical,
  Copy,
  Send,
} from "lucide-react";
import { clock, type T } from "./api";
import { Badge, type Props } from "./views";
import type { Task } from "./types";

const lanes = (t: T) => [
  [t("Планы", "Backlog"), "CREATED"],
  [t("Готовы", "Ready"), "READY", "QUEUED"],
  [t("В работе", "Running"), "IN_PROGRESS", "RUNNING", "APPLYING"],
  [t("Блокировка", "Blocked"), "BLOCKED", "STALE"],
  [t("Ревью", "Review"), "REVIEW_PENDING"],
  [t("Доработка", "Changes"), "CHANGES_REQUESTED"],
  [t("Одобрены", "Approved"), "APPROVED"],
  [t("Завершены", "Completed"), "COMPLETED", "APPLIED"],
  [t("Ошибки", "Failed"), "FAILED", "REJECTED", "CANCELLED"],
];
const movable = ["CREATED", "READY", "IN_PROGRESS", "BLOCKED", "COMPLETED"];
const fields = (x?: Task) => ({
  title: x?.title || "",
  criteria: x?.criteria || "",
  priority: x?.priority || 0,
  milestone: x?.milestone || null,
  owner: x?.owner || "unassigned",
  status: x?.status || "CREATED",
  parent_id: x?.planning_parent || x?.parent_id || null,
});

export function Board(p: Props & { project: string }) {
  const { data, t, control, select, manage, tasks } = p;
  const [create, show] = useState(false),
    [drag, setDrag] = useState<Task>(),
    [over, target] = useState("");
  const projects = new Map(data.projects.map((x) => [x.id, x]));
  const grouped = lanes(t).map(([name, ...states]) => ({
    name,
    status: states[0],
    items: tasks
      .filter((x) => {
        const blocked =
          x.status === "QUEUED" &&
          (data.controls.paused ||
            projects.get(x.project)?.archived ||
            projects.get(x.project)?.stage === "PAUSED" ||
            x.depends_on.some(
              (id) =>
                !data.tasks.some(
                  (y) =>
                    y.task_id === id &&
                    ["COMPLETED", "APPLIED"].includes(y.status),
                ),
            ));
        return states.includes(blocked ? "BLOCKED" : x.status);
      })
      .sort((a, b) => b.priority - a.priority || b.updated - a.updated),
  }));
  const eligible = data.projects.some(
    (v) => !v.archived && (!p.project || v.id === p.project),
  );
  return (
    <>
      <div className="row wrap tools">
        <button
          className="accent"
          disabled={!manage || !eligible}
          onClick={() => show(true)}
        >
          <Plus size={16} />
          {t("Новая задача", "New task")}
        </button>
        {!manage ? (
          <>
            <small>
              {t(
                "Только просмотр. Для создания карточек подключите браузер заново без --read.",
                "Read only. To create cards, pair the browser again without --read.",
              )}
            </small>
            <button onClick={() => control("logout")}>
              {t("Подключить заново", "Pair again")}
            </button>
          </>
        ) : !eligible ? (
          <small>
            {t(
              "Выберите проект вне архива.",
              "Select a project that is not archived.",
            )}
          </small>
        ) : (
          <small>
            {t(
              "Перетаскивайте ручные карточки. Запуск Kimi — отдельной кнопкой.",
              "Drag manual cards. Starting Kimi requires a separate action.",
            )}
          </small>
        )}
      </div>
      <div className="row wrap lane-links">
        {grouped
          .filter((v) => v.items.length)
          .map((v) => (
            <button
              key={v.status}
              onClick={() =>
                document
                  .getElementById("lane-" + v.status)
                  ?.scrollIntoView({ block: "nearest", inline: "center" })
              }
            >
              {v.name}
              <em>{v.items.length}</em>
            </button>
          ))}
      </div>
      <div className="board">
        {grouped.map(({ name, status, items }) => {
          const can = drag && movable.includes(status);
          return (
            <section
              key={status}
              id={"lane-" + status}
              data-lane={status}
              className={over === status ? "drop" : can ? "target" : ""}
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
                    card: { ...fields(drag), status },
                  });
                setDrag(undefined);
                target("");
              }}
            >
              <header>
                <b>{name}</b>
                <em>{items.length}</em>
              </header>
              {items.map((x) => {
                const project = projects.get(x.project),
                  editable =
                    manage && !project?.archived && x.source === "manual";
                const parent = data.tasks.find(
                  (v) => v.task_id === x.parent_id,
                );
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
                    <small>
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
                    <strong>{x.title}</strong>
                    {x.milestone && <small>◆ {x.milestone}</small>}
                    <span className="row">
                      {editable && <GripVertical size={14} />}
                      <Badge s={x.status} />
                      {x.priority !== 0 && (
                        <b>
                          P{x.priority > 0 ? "+" : ""}
                          {x.priority}
                        </b>
                      )}
                    </span>
                    <small>
                      {x.source === "codex"
                        ? t("Ход Codex", "Codex turn")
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
        })}
      </div>
      {create && (
        <Editor {...p} initial={p.project} close={() => show(false)} />
      )}
    </>
  );
}

export function Editor(
  p: Props & { item?: Task; initial?: string; close: () => void },
) {
  const { item, initial, data, t, close, select, manage, control } = p;
  const [child, add] = useState(false);
  const x = child ? undefined : item;
  const [id, project] = useState(
    item?.project ||
      initial ||
      data.projects.find((v) => !v.archived)?.id ||
      "",
  );
  const [draft, set] = useState(fields(item)),
    [version] = useState(item?.version),
    [request_id] = useState(() => crypto.randomUUID().replaceAll("-", "")),
    [busy, wait] = useState(false),
    [failure, fail] = useState(false),
    [copied, copy] = useState(false);
  const current = data.projects.find((v) => v.id === id);
  const editable =
    manage && !current?.archived && (!x || x.source === "manual");
  const dirty = JSON.stringify(draft) !== JSON.stringify(fields(x));
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  async function send(start = false) {
    if (busy) return;
    wait(true);
    const ok = await control(
      start ? "card_dispatch" : x ? "card_update" : "card_create",
      null,
      x?.task_id || id,
      start
        ? { version }
        : {
            version: version || 0,
            card: draft,
            request_id: x ? undefined : request_id,
          },
    );
    wait(false);
    fail(!ok);
    if (ok) close();
  }
  return (
    <div className="shade" onClick={close}>
      <aside
        role="dialog"
        className="drawer"
        onClick={(ev) => ev.stopPropagation()}
      >
        <header>
          <b>
            {child
              ? t("Подзадача", "Subtask")
              : x
                ? t("Карточка", "Task details")
                : t("Новая задача", "New task")}
          </b>
          <span className="spacer" />
          <button onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <div className="pad">
          {item && (
            <small>
              {current?.name} · {item.title}
            </small>
          )}
          {editable ? (
            <form
              className="editor"
              onSubmit={(ev) => {
                ev.preventDefault();
                void send();
              }}
            >
              {!item && (
                <label>
                  {t("Проект", "Project")}
                  <Picker
                    t={t}
                    value={id}
                    onChange={(value) => {
                      project(value);
                      set({ ...draft, owner: "unassigned", milestone: null });
                    }}
                    options={projectOptions(
                      data.projects.filter((v) => !v.archived),
                    )}
                  />
                </label>
              )}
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
                    onChange={(owner) => set({ ...draft, owner })}
                    options={[
                      {
                        value: "unassigned",
                        label: t("Не назначен", "Unassigned"),
                      },
                      { value: "codex", label: "Codex" },
                      {
                        value: "kimi",
                        label: current?.allowed ? "Kimi" : "Kimi · WATCH",
                        disabled:
                          !current?.allowed || current.kimi_enabled === false,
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
                      { value: "CANCELLED", label: t("Отменено", "Cancelled") },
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
              <small>
                {t(
                  "Только данные без секретов. Назначение сохраняет план локально.",
                  "No secrets. Assignment saves a local plan only.",
                )}
              </small>
              <button className="accent" disabled={busy || !draft.title.trim()}>
                {t("Сохранить", "Save")}
              </button>
              {failure && (
                <p role="alert">
                  {t(
                    "Изменения отклонены. Проверьте поля и откройте карточку заново.",
                    "Change refused. Check the fields and reopen this card.",
                  )}
                </p>
              )}
              {draft.owner === "kimi" && (
                <>
                  <p>
                    {t(
                      "Для отправки сохраните карточку с критериями в «Готовы». В Kimi уйдут заголовок, критерии и разрешённые исходники проекта.",
                      "Save a Ready card with criteria first. Kimi receives the title, criteria and approved project sources.",
                    )}
                  </p>
                  {data.controls.paused && (
                    <small>{t("Очередь на паузе", "Queue paused")}</small>
                  )}
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !x ||
                      dirty ||
                      !draft.criteria.trim() ||
                      draft.status !== "READY" ||
                      !current?.allowed ||
                      current.kimi_enabled === false ||
                      data.breaker.state !== "CLOSED" ||
                      data.controls.paused ||
                      data.controls.pause_kimi ||
                      data.controls.force_codex
                    }
                    onClick={() => {
                      if (
                        confirm(
                          t(
                            "Отправить задачу в Kimi для подготовки плана SAFE?",
                            "Send to Kimi for a SAFE plan?",
                          ),
                        )
                      )
                        void send(true);
                    }}
                  >
                    <Send size={14} />
                    {t("Отправить в Kimi", "Send to Kimi")}
                  </button>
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
            </form>
          ) : (
            x && (
              <>
                <h3>{x.title}</h3>
                <Badge s={x.status} />
                <p>{x.criteria || x.summary}</p>
                {x.source === "codex" && (
                  <>
                    <p>
                      {t(
                        "Карточка отражает ход чата. Завершение хода не подтверждает выполнение требований. Текст переписки не сохраняется.",
                        "This records a chat turn. A turn ending does not confirm delivery. Chat text is never stored.",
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
                    onClick={() => {
                      add(true);
                      set({ ...fields(), parent_id: x.task_id });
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
                      onClick={() => select(y.task_id)}
                    >
                      {y.task_id === x.parent_id ? "↑" : "↳"} {y.title}
                    </button>
                  ))}
              </div>
              {x.history.map(([at, s], i) => (
                <small key={i}>
                  {new Date(at * 1000).toLocaleString()} · {s}
                </small>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

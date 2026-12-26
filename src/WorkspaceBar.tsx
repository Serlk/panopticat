import { strataStatus } from "./strataStatus";
import { useEffect, useRef, useState, type Dispatch } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  X,
  History,
  PanelBottom,
  CheckCheck,
  AlertTriangle,
  GitBranch,
  Terminal,
  Radio,
  ListTodo,
} from "lucide-react";
import { api, clock, type Data, type T } from "./api";
import { current, maxTabs, type Space, type Action } from "./workspace";
import { searchMatcher } from "./filter";
import { Picker } from "./Picker";
import { Badge } from "./views";

declare global {
  interface Window {
    __PANOPTICAT_DESKTOP__?: string;
  }
}
export function WorkspaceBar({
  space,
  act,
  data,
  t,
  labels,
  open,
}: {
  space: Space;
  act: Dispatch<Action>;
  data: Data;
  t: T;
  labels: string[];
  open: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  const active = current(space),
    drag = useRef("");
  const projects = new Map(data.projects.map((p) => [p.id, p]));
  useEffect(() => {
    row.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [space.active]);
  return (
    <div className="workspace-tabs">
      <button
        aria-label={t("Назад", "Back")}
        title="Alt + ←"
        disabled={!active.past.length}
        onClick={() => act({ type: "history", delta: -1 })}
      >
        <ChevronLeft size={15} />
      </button>
      <button
        aria-label={t("Вперёд", "Forward")}
        title="Alt + →"
        disabled={!active.future.length}
        onClick={() => act({ type: "history", delta: 1 })}
      >
        <ChevronRight size={15} />
      </button>
      <div
        role="tablist"
        aria-label={t("Рабочие вкладки", "Workspace tabs")}
        ref={row}
      >
        {space.tabs.map((x) => {
          const name = x.view.project
            ? projects.get(x.view.project)?.name
            : t("Все проекты", "All projects");
          const tabLabel = (name || "…") + " · " + labels[x.view.page];
          return (
            <div
              key={x.key}
              className={"ws-tab" + (x.key === space.active ? " current" : "")}
              draggable={x.key !== "home"}
              onDragStart={(e) => {
                drag.current = x.key;
                e.dataTransfer.setData("text/plain", x.key);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragEnd={() => (drag.current = "")}
              onDragOver={(e) => {
                if (drag.current) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                act({ type: "reorder", from: drag.current, to: x.key });
                drag.current = "";
              }}
            >
              <button
                role="tab"
                tabIndex={space.active === x.key ? 0 : -1}
                onKeyDown={(e) => {
                  if (
                    !["ArrowRight", "ArrowLeft", "Home", "End"].includes(
                      e.key,
                    ) ||
                    e.altKey ||
                    e.ctrlKey
                  )
                    return;
                  e.preventDefault();
                  const n = space.tabs.length;
                  const i =
                    e.key === "Home"
                      ? 0
                      : e.key === "End"
                        ? n - 1
                        : (space.tabs.indexOf(x) +
                            (e.key === "ArrowLeft" ? -1 : 1) +
                            n) %
                          n;
                  act({ type: "activate", key: space.tabs[i].key });
                  row.current
                    ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                    [i]?.focus();
                }}
                aria-selected={x.key === space.active}
                title={tabLabel}
                onAuxClick={(e) => {
                  if (e.button === 1) act({ type: "close", key: x.key });
                }}
                onClick={() => act({ type: "activate", key: x.key })}
              >
                <span>{name || "…"}</span>
                <small>{labels[x.view.page]}</small>
              </button>
              {x.key !== "home" && (
                <button
                  aria-label={
                    x.pinned ? t("Открепить", "Unpin") : t("Закрепить", "Pin")
                  }
                  onClick={() => act({ type: "pin", key: x.key })}
                >
                  {x.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                </button>
              )}
              {!x.pinned && (
                <button
                  aria-label={t("Закрыть вкладку", "Close tab")}
                  onClick={() => act({ type: "close", key: x.key })}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button
        aria-label={t("Открыть в новой вкладке", "Open in new tab")}
        title={t("Дублировать вид · Ctrl+T", "Duplicate view · Ctrl+T")}
        disabled={space.tabs.length >= maxTabs}
        onClick={open}
      >
        <Plus size={16} />
      </button>
      {!!space.closed.length && (
        <button
          title="Ctrl+Shift+T"
          disabled={space.tabs.length >= maxTabs}
          aria-label={t("Вернуть вкладку", "Reopen tab")}
          onClick={() => act({ type: "restore" })}
        >
          <RotateCcw size={14} />
        </button>
      )}
    </div>
  );
}
export function ToolsDock({
  data,
  t,
  close,
  select,
}: {
  data: Data;
  t: T;
  close: () => void;
  select: (id: string) => void;
}) {
  const [page, setPage] = useState(0),
    [q, query] = useState(""),
    [job, setJob] = useState(""),
    [output, result] = useState(""),
    [idx, index] = useState("-1");
  const [height, setHeight] = useState(
    () => Number(localStorage.dockHeight) || 205,
  );
  const match = searchMatcher(q);
  const jobs = data.tasks.filter(
    (x) => x.source === "worker" && (x.tests.length || x.artifacts),
  );
  const current = jobs.find((x) => x.task_id === job) ?? jobs[0];
  const pages = [
    t("События", "Events"),
    t("Очередь", "Queue"),
    t("Ошибки", "Errors"),
    t("Тесты", "Tests"),
    "Git",
    t("Вывод", "Output"),
  ];
  const icons = [
    History,
    ListTodo,
    AlertTriangle,
    CheckCheck,
    GitBranch,
    Terminal,
  ];
  const events = data.events
    .filter((e) =>
      page === 4
        ? e.source === "git" ||
          /^(BRANCH|HEAD|FILE_STAGED|COMMIT|FETCH|MERGE|REPOSITORY|SUBMODULE|WORKTREE|INTEGRATION|LFS)_/.test(
            e.event_type,
          )
        : page === 2
          ? ["error", "warning", "critical"].includes(e.severity) ||
            /FAILED|REJECTED|BLOCKED/.test(e.event_type)
          : true,
    )
    .filter((e) =>
      match(e.project_id, e.event_type, e.agent_id, e.source, e.task_id),
    )
    .slice(0, 120);
  const tasks = data.tasks.filter(
    (x) =>
      (page === 1
        ? ["QUEUED", "WAITING_FOR_PROVIDER", "RUNNING", "BLOCKED"].includes(
            x.status,
          )
        : x.tests.length > 0) && match(x.title, x.project, x.status, x.owner),
  );
  const ids = new Set(data.tasks.map((x) => x.task_id));
  useEffect(() => {
    result("");
    if (page !== 5 || !current) return;
    const controller = new AbortController();
    api(
      "output/" + current.task_id + "?index=" + idx,
      undefined,
      "",
      controller.signal,
    )
      .then((r) => {
        if (!controller.signal.aborted)
          result(r.output?.slice(0, 32000) || "—");
      })
      .catch(() => {
        if (!controller.signal.aborted)
          result(t("Данные недоступны", "Not available"));
      });
    return () => controller.abort();
  }, [page, current?.task_id, current?.updated, idx, t]);
  return (
    <section
      className="workspace-dock"
      style={{ height }}
      aria-label={t("Нижняя панель", "Bottom panel")}
    >
      <input
        type="range"
        min="136"
        max="480"
        aria-label={t("Высота панели", "Panel height")}
        value={height}
        onChange={(e) => {
          setHeight(+e.target.value);
          localStorage.dockHeight = e.target.value;
        }}
      />
      <div className="dock-tabs">
        {pages.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={i}
              aria-pressed={page === i}
              onClick={() => {
                setPage(i);
                query("");
              }}
            >
              <Icon size={14} />
              {name}
            </button>
          );
        })}
        <span className="spacer" />
        <input
          aria-label={t("Фильтр панели", "Panel filter")}
          value={q}
          placeholder={t("Фильтр", "Filter")}
          onChange={(e) => query(e.target.value)}
        />
        <button
          title="Ctrl+J"
          aria-label={t("Скрыть панель", "Hide panel")}
          onClick={close}
        >
          <X size={15} />
        </button>
      </div>
      <div className="dock-rows">
        {page === 5 ? (
          current ? (
            <>
              <div className="row">
                <Picker
                  t={t}
                  value={current.task_id}
                  label={t("Запуск", "Run")}
                  onChange={(v) => {
                    setJob(v);
                    index("-1");
                    result("");
                  }}
                  options={jobs.map((j) => ({
                    value: j.task_id,
                    label: j.title,
                  }))}
                />
                <Picker
                  t={t}
                  value={idx}
                  onChange={(v) => {
                    index(v);
                    result("");
                  }}
                  options={[
                    { value: "-1", label: t("Проверки", "Checks") },
                    ...Array.from({ length: current.artifacts }, (_, i) => ({
                      value: String(i),
                      label: "#" + (i + 1),
                    })),
                  ]}
                />
              </div>
              <pre>
                {q
                  ? output
                      .split("\n")
                      .filter((line) => match(line))
                      .join("\n") || "—"
                  : output || "…"}
              </pre>
            </>
          ) : (
            <small>
              {t(
                "Нет запусков с доступным выводом",
                "No runs with available output",
              )}
            </small>
          )
        ) : page === 1 || page === 3 ? (
          tasks.length ? (
            tasks.map((x) => (
              <button key={x.task_id} onClick={() => select(x.task_id)}>
                <time>{clock(x.updated)}</time>
                <span>{x.project}</span>
                <strong>{x.title}</strong>
                <Badge
                  s={
                    page === 1
                      ? x.status
                      : x.tests.at(-1)?.exit === 0
                        ? "PASSED"
                        : "FAILED"
                  }
                />
              </button>
            ))
          ) : (
            <small>{t("Нет записей", "No entries")}</small>
          )
        ) : events.length ? (
          events.map((e) => (
            <button
              key={e.event_id}
              disabled={!ids.has(e.task_id)}
              onClick={() => select(e.task_id)}
            >
              <time>{clock(e.timestamp)}</time>
              <span>{e.project_id || e.source}</span>
              <strong>{e.event_type.replaceAll("_", " ")}</strong>
              <span>{e.agent_id}</span>
            </button>
          ))
        ) : (
          <small>{t("Нет записей", "No entries")}</small>
        )}
      </div>
    </section>
  );
}
export function StatusBar({
  t,
  data,
  healthy,
  manage,
  open,
  toggle,
  go,
}: {
  t: T;
  data: Data;
  healthy: boolean;
  manage: boolean;
  open: boolean;
  toggle: () => void;
  go: (page: number) => void;
}) {
  const c = data.controls;
  const waiting = data.tasks.filter(
    (x) => x.status === "QUEUED" || x.status === "WAITING_FOR_PROVIDER",
  ).length;
  const busy = data.tasks.filter(
    (x) => x.source === "worker" && x.status === "RUNNING",
  ).length;
  const now = Date.now() / 1000;
  const recent = (q: Data["kimi_snapshot"] | Data["codex_limits"]) =>
    !q.failed &&
    q.at &&
    now - q.at <= Math.max(900, (data.quota_refresh_seconds || 0) * 2);
  const kimi = data.kimi_snapshot,
    codex = data.codex_limits;
  const node = data.strata?.node;
  const kw = kimi.windows.find((w) => w.period === "five_hours");
  const cw = codex.windows.find(
    (w) => w.windowDurationMins === 10080 && !w.group,
  );
  return (
    <footer className="workspace-status">
      <button title="Ctrl+J" onClick={toggle} aria-pressed={open}>
        <PanelBottom size={14} />
        {t("Панель", "Panel")}
      </button>
      <button onClick={() => go(9)}>
        <i className={"dot " + (healthy ? "green" : "gold")} />
        {healthy ? t("На связи", "Connected") : t("Нет свежих данных", "Stale")}
      </button>
      {!manage && <span>{t("Просмотр", "Read only")}</span>}
      <button onClick={() => go(2)}>
        <Radio size={13} />
        {busy} / {c.parallel || data.max}
      </button>
      <button onClick={() => go(11)} className={c.paused ? "gold" : ""}>
        {c.paused
          ? t("Очередь на паузе", "Queue paused")
          : t("В очереди", "Queued") + " " + waiting}
      </button>
      <span className="spacer" />
      <button
        onClick={() => go(7)}
        title={t(
          "Остаток квот чата за неделю и Kimi за 5 ч",
          "Weekly chat and five-hour Kimi quota remaining",
        )}
      >
        Codex · 7{t("д", "d")}{" "}
        {recent(codex) && cw && (!cw.resetsAt || cw.resetsAt > now)
          ? Math.round(100 - cw.usedPercent) + "%"
          : "—"}
        {" · "}Kimi · 5{t("ч", "h")}{" "}
        {recent(kimi) && kw && (!kw.resetsAt || kw.resetsAt > now)
          ? kw.remaining + "%"
          : "—"}
      </button>
      {data.strata && (
        <button onClick={() => go(10)}>
          Strata ·{" "}
          {!healthy
            ? "STALE"
            : node && (!node.last || now - node.last >= 36)
              ? "STALE"
              : strataStatus(node?.reason || data.strata.health, t)}
        </button>
      )}
      <span>
        CPU {Math.round(data.cpu)}%　RAM {Math.round(data.ram)}%
      </span>
      <button onClick={() => go(9)}>{c.mode || data.mode}</button>
    </footer>
  );
}

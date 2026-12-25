import { createRoot } from "react-dom/client";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import {
  Activity as Pulse,
  LayoutDashboard,
  FolderGit2,
  Bot,
  GitFork,
  Columns3,
  ChartGantt,
  ShieldCheck,
  Gauge,
  Settings2,
  Network,
  Bell,
  Sun,
  Moon,
  Search,
  Pause,
  Play,
  Download,
  PanelsTopLeft,
  ChevronRight,
  RefreshCw,
  Cpu,
  Database,
  ListChecks,
  CircleAlert,
  Boxes,
  Radio,
} from "lucide-react";
import {
  api,
  clock,
  duration,
  finished,
  type Session,
  type Data,
  type Control,
  type EventRow,
  type T,
} from "./api";
import {
  Activity,
  TaskTable,
  Trend,
  Projects,
  Timeline,
  Agents,
  Badge,
  Detail,
  Empty,
} from "./views";
import "./style.css";
import { Board, Editor } from "./Board";
const Graph = lazy(() => import("./Graph"));
const icons = [
  LayoutDashboard,
  FolderGit2,
  Bot,
  GitFork,
  Columns3,
  ChartGantt,
  ShieldCheck,
  Gauge,
  Pulse,
  Settings2,
];
const alerts = [
  "TASK_COMPLETED",
  "REVIEW_REQUESTED",
  "CONFIRMATION_REQUIRED",
  "QUOTA_EXCEEDED",
  "FALLBACK_ACTIVATED",
  "FALLBACK_RECOVERED",
  "TASK_FAILED",
  "POLICY_WARNING",
  "PROJECT_BLOCKED",
];
function Mark() {
  return (
    <svg
      width="35"
      height="35"
      viewBox="0 0 36 36"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinejoin="round"
    >
      <path d="M4 5l9 5q5-2 10 0l9-5v16q-2 9-14 11Q6 30 4 21Z" />
      <path d="M8 20q10-12 20 0-10 11-20 0Z" />
      <path strokeWidth={4} d="M18 16v8" />
    </svg>
  );
}
function App() {
  const [lang, changeLang] = useState(localStorage.lang || "ru"),
    [light, theme] = useState(localStorage.theme === "light");
  const t: T = useCallback((ru, en) => (lang === "ru" ? ru : en), [lang]);
  const [session, auth] = useState<Session>(),
    [d, update] = useState<Data>(),
    [connected, live] = useState(false),
    [error, fail] = useState(""),
    [page, show] = useState(0),
    [compact, fold] = useState(localStorage.fold === "1");
  const [project, filter] = useState(""),
    [q, search] = useState(""),
    [owner, agent] = useState(""),
    [status, state] = useState(""),
    [hours, range] = useState(0),
    [id, select] = useState("");
  const [notify, bell] = useState<string[]>(
    JSON.parse(localStorage.notify || "[]"),
  );
  const manage = session?.role === "control";
  const allowed = !!session && session.role !== "pending";
  const labels =
    lang === "ru"
      ? [
          "Обзор",
          "Проекты",
          "Агенты",
          "Граф задач",
          "Доска",
          "Хронология",
          "Ревью",
          "Квоты и расход",
          "События",
          "Управление",
        ]
      : [
          "Overview",
          "Projects",
          "Agents",
          "Task graph",
          "Board",
          "Timeline",
          "Reviews",
          "Quota & usage",
          "Events",
          "Controls",
        ];
  const refresh = useCallback(async () => {
    try {
      update(await api("monitor"));
      fail("");
    } catch (e) {
      if (String(e).includes("401")) auth(undefined);
      live(false);
    }
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
    localStorage.theme = light ? "light" : "dark";
    localStorage.lang = lang;
    localStorage.fold = compact ? "1" : "0";
    localStorage.notify = JSON.stringify(notify);
  }, [lang, light, compact, notify]);
  useEffect(() => {
    if (allowed) return;
    let alive = true;
    function check() {
      api("session", {})
        .then((s) => {
          if (alive) auth(s);
        })
        .catch(() => fail("OFFLINE"));
    }
    check();
    const timer = setInterval(check, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [allowed]);
  useEffect(() => {
    if (!allowed) return;
    let es: EventSource,
      alive = true,
      debounce: number | undefined;
    api("monitor")
      .then((v) => {
        if (!alive) return;
        update(v);
        es = new EventSource(
          "/api/events?after=" + (v.events[0]?.event_id || 0),
        );
        es.onopen = () => live(true);
        es.onerror = () => live(false);
        es.onmessage = (ev) => {
          const x: EventRow = JSON.parse(ev.data);
          if (
            JSON.parse(localStorage.notify || "[]").includes(x.event_type) &&
            "Notification" in window &&
            Notification.permission === "granted"
          )
            new Notification("Panopticat", {
              body: x.event_type + " · " + (x.project_id || ""),
            });
          if (!debounce)
            debounce = window.setTimeout(() => {
              refresh();
              debounce = undefined;
            }, 200);
        };
      })
      .catch(() => auth(undefined));
    const timer = setInterval(refresh, 6000);
    return () => {
      alive = false;
      es?.close();
      clearInterval(timer);
      clearTimeout(debounce);
    };
  }, [allowed, refresh]);
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") select("");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const control: Control = async (action, value, id, extra) => {
    try {
      await api(
        "control",
        { action, value, id: id || "", ...extra },
        session?.csrf,
      );
      await refresh();
      return true;
    } catch {
      fail(
        t(
          "Операция отклонена. Проверьте права и состояние задачи.",
          "Request refused. Check permissions and task state.",
        ),
      );
      return false;
    }
  };
  if (!allowed || !d)
    return (
      <main className="login">
        <div className="card pad">
          <div className="brand">
            <Mark />
            Panopticat
          </div>
          <h2>{t("Подключение браузера", "Connect this browser")}</h2>
          {session?.code ? (
            <>
              <p>
                {t(
                  "Выполните в локальном терминале.",
                  "Run in a local terminal.",
                )}
              </p>
              <pre>panopticat pair {session.code}</pre>
              <small>
                {t(
                  "Для просмотра без управления добавьте",
                  "For read-only access append",
                )}{" "}
                --read
              </small>
            </>
          ) : (
            <p>{error || "Connecting…"}</p>
          )}
        </div>
      </main>
    );
  const now = Date.now() / 1000;
  const tasks = d.tasks.filter(
    (x) =>
      (!project || x.project === project) &&
      (!owner || x.owner === owner) &&
      (!status || x.status === status) &&
      (!hours || now - x.updated < hours * 3600) &&
      (!q ||
        [
          x.title,
          x.project,
          x.task_id,
          x.summary,
          d.projects.find((v) => v.id === x.project)?.name,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.toLowerCase())),
  );
  const events = d.events.filter(
    (x) =>
      (!project || x.project_id === project) &&
      (!owner || x.agent_id.startsWith(owner)) &&
      (!hours || now - x.timestamp < hours * 3600) &&
      (page !== 8 ||
        !q ||
        JSON.stringify(x).toLowerCase().includes(q.toLowerCase())),
  );
  const list = d.projects.filter((x) => !project || x.id === project),
    selected = d.tasks.find((x) => x.task_id === id);
  const p = { tasks, data: d, events, select, t, control, manage };
  const count = (...s: string[]) =>
    tasks.filter((x) => s.includes(x.status)).length;
  const workers = tasks.filter(
    (x) => x.source === "worker" && x.status === "RUNNING",
  ).length;
  const blocked = tasks.filter(
    (x) =>
      ["BLOCKED", "STALE"].includes(x.status) ||
      (x.status === "QUEUED" &&
        (d.controls.paused ||
          x.depends_on.some(
            (k) =>
              !d.tasks.some(
                (y) =>
                  y.task_id === k &&
                  ["APPLIED", "COMPLETED"].includes(y.status),
              ),
          ))),
  ).length;
  const lastCodex = new Map<string, EventRow>();
  for (const ev of events)
    if (ev.source === "codex" && ev.session_id && !lastCodex.has(ev.agent_id))
      lastCodex.set(ev.agent_id, ev);
  const activeCodex = [...lastCodex.values()].filter(
    (ev) =>
      now - ev.timestamp < 120 &&
      ["TOOL_STARTED", "TURN_STARTED"].includes(ev.event_type),
  ).length;
  const stats = [
    {
      label: t("Проекты", "Projects"),
      v: list.filter((x) => !x.archived).length,
      sub: t("В реестре", "Registered"),
      Icon: Boxes,
      to: 1,
    },
    {
      label: t("В работе", "Running"),
      v: count("RUNNING", "IN_PROGRESS"),
      sub: count("QUEUED") + t(" в очереди", " queued"),
      Icon: Radio,
      to: 2,
    },
    {
      label: t("Ревью", "Reviews"),
      v: count("REVIEW_PENDING", "CHANGES_REQUESTED"),
      sub: blocked + t(" заблокировано", " blocked"),
      Icon: ShieldCheck,
      to: 6,
    },
    {
      label: t("Готово", "Completed"),
      v: count("COMPLETED", "APPLIED"),
      sub: count("FAILED") + t(" ошибок", " errors"),
      Icon: ListChecks,
      to: 4,
    },
  ];
  const usage = tasks.reduce((sum, x) => sum + x.execution_time, 0);
  const exportView = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            tasks.map((x) => ({
              id: x.task_id.slice(0, 8),
              status: x.status,
              owner: x.owner,
              model: x.model,
              seconds: x.execution_time,
              iterations: x.iterations,
              reason: x.reason,
            })),
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "panopticat-report.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const toggleAlerts = async () => {
    if (notify.length) bell([]);
    else if (
      "Notification" in window &&
      (await Notification.requestPermission()) === "granted"
    )
      bell(alerts);
    else
      fail(
        t("Уведомления отключены в браузере", "Browser notifications disabled"),
      );
  };
  const c = d.controls,
    breaker = d.breaker;
  const healthy = connected && now - d.heart < 14;
  return (
    <div className={"shell " + (compact ? "compact" : "")}>
      <aside className="side">
        <button
          className="brand"
          onClick={() => fold(!compact)}
          aria-label="Toggle navigation"
        >
          <Mark />
          <span>Panopticat</span>
        </button>
        <nav>
          {labels.map((v, i) => {
            const Icon = icons[i];
            return (
              <button
                key={i}
                title={v}
                onClick={() => show(i)}
                className={page === i ? "active" : ""}
              >
                <Icon size={18} />
                <span>{v}</span>
                {i === 6 && stats[2].v > 0 && <em>{stats[2].v}</em>}
              </button>
            );
          })}
        </nav>
        <div className="bottom">
          <div className="row">
            <i className={"dot " + (healthy ? "green" : "red")} />
            <span>
              {healthy ? t("Сервис активен", "Service online") : "STALE"}
            </span>
          </div>
          <small>127.0.0.1 · 8765</small>
        </div>
      </aside>
      <main>
        <div className="top">
          <div className="row">
            <PanelsTopLeft size={17} />
            <select
              aria-label="Project"
              value={project}
              onChange={(ev) => filter(ev.target.value)}
            >
              <option value="">{t("Все проекты", "All projects")}</option>
              {d.projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                  {d.projects.some((v) => v.name === x.name && v.id !== x.id)
                    ? " · " + x.root
                    : ""}
                </option>
              ))}
            </select>
          </div>
          <span className="spacer" />
          <span className="live">
            <i className={"dot " + (healthy ? "green" : "gold")} />
            {healthy ? "LIVE" : "STALE"}
          </span>
          <button onClick={() => changeLang(lang === "ru" ? "en" : "ru")}>
            {lang === "ru" ? "EN" : "RU"}
          </button>
          <button aria-label="Theme" onClick={() => theme(!light)}>
            {light ? <Moon size={17} /> : <Sun size={17} />}
          </button>
          <button
            aria-label="Notifications"
            className={notify.length ? "accent" : ""}
            onClick={toggleAlerts}
          >
            <Bell size={17} />
          </button>
          <button aria-label="Refresh" onClick={refresh}>
            <RefreshCw size={16} />
          </button>
        </div>
        <div className="content">
          <div className="row heading">
            <div>
              <small>AGENT CONTROL CENTER</small>
              <h1>{labels[page]}</h1>
            </div>
            <span className="spacer" />
            {manage ? (
              <button
                className="action"
                onClick={() => control("paused", !c.paused)}
              >
                {c.paused ? <Play size={15} /> : <Pause size={15} />}
                {c.paused
                  ? t("Продолжить", "Resume queue")
                  : t("Пауза очереди", "Pause queue")}
              </button>
            ) : (
              <Badge s="READ ONLY" />
            )}
            <button onClick={exportView}>
              <Download size={15} />
              {t("Отчёт", "Export")}
            </button>
          </div>
          {error && (
            <div className="error">
              <CircleAlert size={16} />
              {error}
            </div>
          )}
          <div className="filters row">
            <label className="row">
              <Search size={16} />
              <input
                value={q}
                placeholder={
                  page === 8
                    ? t("Поиск событий", "Search events")
                    : t("Найти задачу", "Find tasks")
                }
                onChange={(ev) => search(ev.target.value)}
              />
            </label>
            <select
              aria-label="Agent"
              value={owner}
              onChange={(ev) => agent(ev.target.value)}
            >
              <option value="">{t("Все агенты", "All agents")}</option>
              <option value="kimi">Kimi</option>
              <option value="codex">Codex</option>
              <option value="unassigned">
                {t("Без исполнителя", "Unassigned")}
              </option>
            </select>
            <select
              aria-label="Status"
              value={status}
              onChange={(ev) => state(ev.target.value)}
            >
              <option value="">{t("Все статусы", "All states")}</option>
              {[...new Set(d.tasks.map((x) => x.status))].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <select
              aria-label="Time"
              value={hours}
              onChange={(ev) => range(+ev.target.value)}
            >
              <option value={0}>{t("Всё время", "All time")}</option>
              <option value={1}>1 h</option>
              <option value={24}>24 h</option>
              <option value={168}>7 d</option>
            </select>
          </div>
          {page === 0 && (
            <>
              <div className="stats">
                {stats.map(({ label, v, sub, Icon, to }) => (
                  <button
                    key={label}
                    onClick={() => show(to)}
                    className="card metric"
                  >
                    <div className="row">
                      <Icon size={17} />
                      {label}
                      <ChevronRight size={14} />
                    </div>
                    <div className="row">
                      <strong>{v}</strong>
                      <span>{sub}</span>
                    </div>
                  </button>
                ))}
              </div>
              <div className="dashboard">
                <div className="stack">
                  <Trend {...p} />
                  <TaskTable {...p} />
                </div>
                <div className="stack">
                  <section className="card resources">
                    <header>
                      <b>{t("Оркестратор", "Orchestrator")}</b>
                      <em>{c.mode || d.mode}</em>
                    </header>
                    <div className="row">
                      <Network size={16} /> Kimi <span className="spacer" />
                      <Badge s={breaker.state} />
                    </div>
                    {[
                      [Cpu, "CPU", d.cpu],
                      [Database, "RAM", d.ram],
                    ].map(([Icon, name, v]: any) => (
                      <div className="row" key={name}>
                        <Icon size={16} />
                        {name}
                        <meter min={0} max={100} value={v} />
                        <b>{v.toFixed(1)}%</b>
                      </div>
                    ))}
                    <small>
                      {activeCodex + workers}{" "}
                      {t("активных агентов", "active agents")} ·{" "}
                      {d.units.length} {t("песочниц", "sandboxes")} · {workers}{" "}
                      / {c.parallel || d.max} {t("воркеров", "workers")}
                    </small>
                  </section>
                  <Activity {...p} events={events.slice(0, 10)} />
                </div>
              </div>
            </>
          )}
          {page === 1 && (
            <>
              {manage && (
                <div className="row wrap tools">
                  <button onClick={() => control("rescan")}>
                    {t("Найти проекты", "Scan projects")}
                  </button>
                  <small>
                    {t(
                      "Автопоиск каждые 5 минут. WATCH разрешает только наблюдение.",
                      "Discovery runs every 5 minutes. WATCH means observation only.",
                    )}
                  </small>
                </div>
              )}
              <Projects {...p} list={list} />
            </>
          )}
          {page === 2 && <Agents {...p} />}
          {page === 3 &&
            (list.length ? (
              <Suspense fallback={<p>…</p>}>
                <Graph
                  projects={list.filter((v) => project || !v.archived)}
                  tasks={tasks.filter(
                    (x) =>
                      project ||
                      !d.projects.find((v) => v.id === x.project)?.archived,
                  )}
                  select={select}
                  t={t}
                />
              </Suspense>
            ) : (
              <Empty t={t} />
            ))}
          {page === 4 && <Board {...p} project={project} />}
          {page === 5 && <Timeline {...p} />}
          {page === 6 && (
            <TaskTable
              {...p}
              tasks={tasks.filter(
                (x) =>
                  x.kind === "task" &&
                  (!["QUEUED", "RUNNING"].includes(x.status) || x.iterations),
              )}
            />
          )}
          {page === 7 && (
            <>
              <div className="tiles">
                <section className="card pad">
                  <h3>
                    Kimi Code <Badge s={breaker.state} />
                  </h3>
                  <p>
                    {breaker.reason ||
                      t("Нет активной блокировки", "No active block")}
                  </p>
                  <small>
                    {t("Следующая проверка", "Next probe")} ·{" "}
                    {breaker.next
                      ? new Date(breaker.next * 1000).toLocaleString()
                      : "—"}
                  </small>
                  <p>
                    {t("Остаток квоты", "Remaining quota")} · UNKNOWN · /usage
                  </p>
                  <p>
                    {t("Недоступность", "Downtime")} ·{" "}
                    {duration(
                      breaker.downtime +
                        (breaker.since ? now - breaker.since : 0),
                    )}
                  </p>
                </section>
                <section className="card pad">
                  <h3>Codex</h3>
                  {d.codex_limits.windows.length ? (
                    d.codex_limits.windows.map((w) => (
                      <p key={w.window}>
                        {w.windowDurationMins
                          ? w.windowDurationMins + " min"
                          : w.window}{" "}
                        · {w.usedPercent}% {t("использовано", "used")}
                        {w.resetsAt && (
                          <small>
                            {t("Обновление", "Reset")} ·{" "}
                            {new Date(w.resetsAt * 1000).toLocaleString()}
                          </small>
                        )}
                      </p>
                    ))
                  ) : (
                    <p>{t("Квота", "Quota")} · UNKNOWN</p>
                  )}
                  {d.codex_limits.at > 0 && (
                    <small>
                      {t("Снимок", "Snapshot")} ·{" "}
                      {new Date(d.codex_limits.at * 1000).toLocaleString()}
                    </small>
                  )}
                  {manage && (
                    <button
                      disabled={now - d.codex_limits.at < 60}
                      onClick={() => control("codex_limits")}
                    >
                      {t("Запросить лимиты Codex", "Read Codex limits")}
                    </button>
                  )}
                  <p>
                    {t("Токены в выборке", "Sampled tokens")} ·{" "}
                    {events
                      .filter((x) => x.source === "codex")
                      .reduce(
                        (s, x) =>
                          s +
                          Number(x.sanitized_payload.input_tokens || 0) +
                          Number(x.sanitized_payload.output_tokens || 0),
                        0,
                      ) || "UNKNOWN"}
                  </p>
                  <p>{t("Стоимость", "Cost")} · NOT AVAILABLE</p>
                </section>
                <section className="card pad">
                  <h3>{t("Выполнение", "Execution")}</h3>
                  <p>
                    {d.calls} MCP · {d.request_events.TASK_STARTED || 0}{" "}
                    {t("запусков Kimi", "Kimi runs")} · {tasks.length}{" "}
                    {t("задач", "tasks")} · {duration(usage)}
                  </p>
                  <small>
                    {
                      tasks.filter(
                        (x) =>
                          x.source === "worker" &&
                          x.owner === "codex" &&
                          x.reason,
                      ).length
                    }{" "}
                    fallback · {tasks.reduce((n, x) => n + x.iterations, 0)}{" "}
                    {t("доработок", "iterations")}
                  </small>
                  <p>
                    {tasks
                      .reduce((s, x) => s + x.inBytes + x.outBytes, 0)
                      .toLocaleString()}{" "}
                    B · {t("данные CLI", "CLI payloads")}
                  </p>
                  <small>
                    {[...new Set(tasks.map((x) => x.model))].join(", ")}
                  </small>
                </section>
              </div>
              <Trend {...p} />
            </>
          )}
          {page === 8 && <Activity {...p} />}
          {page === 9 && (
            <div className="tiles">
              <section className="card pad settings">
                <h3>{t("Маршрутизация", "Routing")}</h3>
                {(["paused", "pause_kimi", "force_codex"] as const).map(
                  (k, i) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        disabled={!manage}
                        checked={c[k]}
                        onChange={() => control(k, !c[k])}
                      />
                      {t(
                        [
                          "Пауза очереди",
                          "Приостановить Kimi",
                          "Новые задачи в Codex",
                        ][i],
                        ["Pause queue", "Pause Kimi", "Force Codex"][i],
                      )}
                    </label>
                  ),
                )}
                <label>
                  {t("Лимит воркеров", "Worker limit")}
                  <select
                    disabled={!manage}
                    value={c.parallel || d.max}
                    onChange={(ev) => control("parallel", +ev.target.value)}
                  >
                    {Array.from({ length: d.max }, (_, i) => (
                      <option key={i}>{i + 1}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Режим", "Mode")}
                  <select
                    disabled={!manage}
                    value={c.mode || d.mode}
                    onChange={(ev) => control("mode", ev.target.value)}
                  >
                    {["SAFE", "BALANCED", "AGGRESSIVE"].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                {manage && (
                  <button onClick={() => control("logout")}>
                    {t("Отключить браузер", "Disconnect browser")}
                  </button>
                )}
              </section>
              <section className="card pad settings">
                <h3>{t("Уведомления", "Notifications")}</h3>
                {alerts.map((v) => (
                  <label key={v}>
                    <input
                      type="checkbox"
                      checked={notify.includes(v)}
                      onChange={async () => {
                        if (
                          !("Notification" in window) ||
                          (await Notification.requestPermission()) !== "granted"
                        )
                          return;
                        bell(
                          notify.includes(v)
                            ? notify.filter((k) => k !== v)
                            : [...notify, v],
                        );
                      }}
                    />
                    {v}
                  </label>
                ))}
              </section>
            </div>
          )}
        </div>
      </main>
      {selected && selected.source !== "worker" ? (
        <Editor key={id} {...p} item={selected} close={() => select("")} />
      ) : (
        selected && (
          <Detail
            key={id}
            item={selected}
            t={t}
            control={control}
            manage={manage}
            close={() => select("")}
          />
        )
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

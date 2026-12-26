import { Picker, projectOptions, numbers } from "./Picker";
import { filterData, scopes } from "./filter";
import { Quotas } from "./Quotas";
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
  CodexUsageCard,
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
import Locomote from "./GameEntry";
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
    [queries, setQueries] = useState<Record<number, string>>({}),
    [scanning, scan] = useState(false),
    [scanCount, scanned] = useState<number>(),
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
      if (action === "logout") {
        auth(undefined);
        update(undefined);
        return true;
      }
      await refresh();
      if (action === "card_create") {
        setQueries((current) => ({ ...current, 4: "" }));
        agent("");
        state("");
        range(0);
        if (project && project !== id) filter(id || "");
        const key = (extra as { request_id?: string })?.request_id;
        requestAnimationFrame(() =>
          document
            .getElementById("task-card-" + key)
            ?.scrollIntoView({ block: "nearest", inline: "center" }),
        );
      }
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
              {location.port === "8766" ? (
                <>
                  <p>
                    {t(
                      "Введите код в терминале локального просмотра.",
                      "Enter the code in the local preview terminal.",
                    )}
                  </p>
                  <pre>{session.code}</pre>
                  <small>
                    {t(
                      "Изолированный просмотр без управления",
                      "Isolated read-only preview",
                    )}
                  </small>
                </>
              ) : (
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
              )}
            </>
          ) : (
            <p>{error || "Connecting…"}</p>
          )}
        </div>
      </main>
    );
  const now = Date.now() / 1000;
  const scope = scopes[page];
  const q = queries[page] || "";
  const search = (value: string) =>
    setQueries((current) => ({ ...current, [page]: value }));
  const searchLabels = [
    t("Поиск задач", "Search tasks"),
    t("Название, путь или профиль", "Name, path, or profile"),
    t("Агент, сессия или инструмент", "Agent, session, or tool"),
    t("Проект или узел графа", "Project or graph node"),
    t("Поиск карточек", "Search cards"),
    t("Поиск записей таймлайна", "Search timeline entries"),
    t("Задача или ревизия", "Task or revision"),
    "",
    t("Тип события, агент или инструмент", "Event type, agent, or tool"),
    "",
  ];
  const showTaskFilters = scope !== "projects" && scope !== "settings";
  const showStatus = showTaskFilters && scope !== "events";
  const { tasks, list, events } = filterData(d, {
    scope,
    q,
    project,
    owner,
    status: showStatus ? status : "",
    hours,
    now,
  });
  const selected = d.tasks.find((x) => x.task_id === id);
  const graphProjects = list.filter((x) => project || !x.archived);
  const graphTasks = tasks.filter((x) =>
    graphProjects.some((item) => item.id === x.project),
  );
  const gameProject =
    scope === "projects" && project === "locomote"
      ? list.find((item) => item.id === project && item.locomote)
      : undefined;
  const resetFilters = () => {
    search("");
    if (scope === "projects") filter("");
    if (showTaskFilters) {
      filter("");
      agent("");
      state("");
      range(0);
    }
  };
  const filterActive = !!(
    q.trim() ||
    (scope === "projects" && project) ||
    (showTaskFilters && (owner || (showStatus && status) || project || hours))
  );
  const filterCounts =
    scope === "projects"
      ? t("Проекты", "Projects") + " · " + list.length
      : scope === "events"
        ? t("События в ленте", "Events in feed") + " · " + events.length
        : scope === "graph"
          ? t("Проекты", "Projects") +
            " · " +
            graphProjects.length +
            "　" +
            t("Задачи", "Tasks") +
            " · " +
            graphTasks.length
          : scope === "agents" || scope === "quotas"
            ? ""
            : t("Задачи", "Tasks") + " · " + tasks.length;
  const jobStats = tasks.filter((x) => x.source === "worker");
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
  const usage = jobStats.reduce((sum, x) => sum + x.execution_time, 0);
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
          <small>
            {location.hostname} · {location.port}
          </small>
        </div>
      </aside>
      <main>
        <div className="top">
          <div className="row">
            <PanelsTopLeft size={17} />
            <Picker
              t={t}
              label="Project"
              value={project}
              onChange={(value) => {
                filter(value);
                search("");
              }}
              options={[
                { value: "", label: t("Все проекты", "All projects") },
                ...projectOptions(d.projects),
              ]}
            />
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
          {(searchLabels[page] || showTaskFilters) && (
            <div className="filters row">
              {searchLabels[page] && (
                <label className="row">
                  <Search size={16} />
                  <input
                    type="search"
                    aria-label="Search"
                    value={q}
                    placeholder={searchLabels[page]}
                    onChange={(ev) => search(ev.target.value)}
                  />
                </label>
              )}
              {showTaskFilters && (
                <>
                  <Picker
                    t={t}
                    label="Agent"
                    value={owner}
                    onChange={agent}
                    options={[
                      { value: "", label: t("Все агенты", "All agents") },
                      { value: "kimi", label: "Kimi" },
                      { value: "codex", label: "Codex" },
                      ...(scope !== "agents" && scope !== "events"
                        ? [
                            {
                              value: "unassigned",
                              label: t("Без исполнителя", "Unassigned"),
                            },
                          ]
                        : []),
                    ]}
                  />
                  {showStatus && (
                    <Picker
                      t={t}
                      label="Status"
                      value={status}
                      onChange={state}
                      options={[
                        { value: "", label: t("Все статусы", "All states") },
                        ...[...new Set(d.tasks.map((x) => x.status))].map(
                          (s) => ({ value: s, label: s }),
                        ),
                      ]}
                    />
                  )}
                  <Picker
                    t={t}
                    label="Time"
                    value={hours}
                    onChange={(value) => range(+value)}
                    options={[
                      { value: "0", label: t("Всё время", "All time") },
                      { value: "1", label: "1 h" },
                      { value: "24", label: "24 h" },
                      { value: "168", label: "7 d" },
                    ]}
                  />
                </>
              )}
            </div>
          )}
          {filterActive && (
            <div className="row wrap tools">
              {filterCounts && <span role="status">{filterCounts}</span>}
              <button onClick={resetFilters}>
                {t("Сбросить фильтры", "Reset filters")}
              </button>
            </div>
          )}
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
                  <button
                    disabled={scanning}
                    onClick={async () => {
                      scan(true);
                      scanned(undefined);
                      if (await control("rescan")) scanned(d.projects.length);
                      scan(false);
                    }}
                  >
                    {t("Найти проекты", "Scan projects")}
                  </button>
                  {scanning ? (
                    <span role="status">{t("Идёт поиск…", "Scanning…")}</span>
                  ) : (
                    scanCount !== undefined && (
                      <span role="status">
                        {t("Добавлено", "Added")} ·{" "}
                        {Math.max(0, d.projects.length - scanCount)}　
                        {t("Всего", "Total")} · {d.projects.length}
                      </span>
                    )
                  )}
                  <small>
                    {t(
                      "Автопоиск каждые 5 минут. WATCH разрешает только наблюдение.",
                      "Discovery runs every 5 minutes. WATCH means observation only.",
                    )}
                  </small>
                </div>
              )}
              {gameProject && (
                <Suspense
                  fallback={
                    <p role="status">
                      {t("Загрузка LOCOMOTE…", "Loading LOCOMOTE…")}
                    </p>
                  }
                >
                  <Locomote project={gameProject} data={d} t={t} />
                </Suspense>
              )}
              {list.length ? (
                <Projects
                  {...p}
                  list={list}
                  csrf={session?.csrf || ""}
                  refresh={refresh}
                  openGame={() => {
                    filter("locomote");
                    search("");
                    window.scrollTo(0, 0);
                  }}
                />
              ) : (
                <Empty t={t} />
              )}
            </>
          )}
          {page === 2 && <Agents {...p} />}
          {page === 3 &&
            (graphProjects.length ? (
              <Suspense fallback={<p>…</p>}>
                <Graph
                  key={JSON.stringify([q, project, owner, status, hours])}
                  projects={graphProjects}
                  tasks={graphTasks}
                  select={select}
                  t={t}
                />
              </Suspense>
            ) : (
              <Empty t={t} />
            ))}
          {page === 4 && <Board {...p} project={project} />}
          {page === 5 && <Timeline {...p} />}
          {page === 6 && <TaskTable {...p} />}
          {page === 7 && (
            <>
              <div className="tiles">
                <Quotas {...p} />
                <CodexUsageCard usage={d.codex_usage} t={t} />
                <section className="card pad">
                  <h3>{t("Выполнение", "Execution")}</h3>
                  <p>
                    {t("Всего", "Overall")} · {d.calls} MCP ·{" "}
                    {d.request_events.TASK_STARTED || 0}{" "}
                    {t("запусков Kimi", "Kimi runs")}
                  </p>
                  <p>
                    {t("В выборке", "Filtered")} · {jobStats.length}{" "}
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
                    {[...new Set(jobStats.map((x) => x.model))].join(", ")}
                  </small>
                </section>
              </div>
              <Trend {...p} />
            </>
          )}
          {page === 8 && (
            <div className="stack">
              <CodexUsageCard usage={d.codex_usage} t={t} />
              <Activity {...p} />
            </div>
          )}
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
                  <Picker
                    t={t}
                    disabled={!manage}
                    value={c.parallel || d.max}
                    onChange={(v) => control("parallel", +v)}
                    options={numbers(1, d.max)}
                  />
                </label>
                <label>
                  {t("Режим", "Mode")}
                  <Picker
                    t={t}
                    disabled={!manage}
                    value={c.mode || d.mode}
                    onChange={(v) => control("mode", v)}
                    options={["SAFE", "BALANCED", "AGGRESSIVE"].map((k) => ({
                      value: k,
                      label: k,
                    }))}
                  />
                </label>
                <button onClick={() => control("logout")}>
                  {t("Отключить браузер", "Disconnect browser")}
                </button>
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

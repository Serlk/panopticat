import { TrainingStarts } from "./trainingStarts";
import { awaitingDispatch } from "./delivery";
import { useSnapshot } from "./centerApi";
import { monitorReader, monitorRefresh, eventBatch } from "./monitorRefresh";
import { archivedTurn, observations } from "./orderModel";
import { Palette } from "./Palette";
import { Attention } from "./Attention";
import ActivityOverview from "./ActivityOverview";
import { attentionItems } from "./attentionModel";
import { Picker, projectOptions, numbers } from "./Picker";
import { filterData, scopes } from "./filter";
import { dependencySatisfied } from "./dependencies";
import { RagAdvisor } from "./RagAdvisor";
import { Supervisor } from "./Supervisor";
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
  SlidersHorizontal,
  ChevronDown,
  Download,
  PanelsTopLeft,
  Menu,
  ChevronRight,
  RefreshCw,
  Cpu,
  Database,
  ListChecks,
  CircleAlert,
  Boxes,
  Radio,
  Server,
  Terminal,
  GitPullRequest,
  ScanSearch,
  FlaskConical,
  ChartNoAxesCombined,
  MemoryStick,
  BookOpen,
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
import { Board, Editor, TaskDraftProvider, useTaskDrafts } from "./Board";
import { useReducer, useRef, useLayoutEffect } from "react";
import { Plus, List } from "lucide-react";
import { requestId } from "./centerApi";
import {
  current,
  reduceSpace,
  encodeSpace,
  decodeSpace,
  maxTabs,
  type View,
} from "./workspace";
import { WorkspaceBar, ToolsDock, StatusBar } from "./WorkspaceBar";
import "./workspace.css";
import { providerEvents, gitEvents } from "./providerModel";
const ProvidersCenter = lazy(() => import("./ProvidersCenter"));
const GitCenter = lazy(() => import("./GitCenter"));
const CodexMemory = lazy(() => import("./CodexMemory"));
const Memory = lazy(() => import("./Memory"));
const SkillLibrary = lazy(() => import("./SkillLibrary"));
const OrderCenter = lazy(() => import("./OrderCenter"));
const Graph = lazy(() => import("./Graph"));
const ModelLab = lazy(() => import("./ModelLab"));
import VehicleDemo from "./GameEntry";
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
  Server,
  Terminal,
  GitPullRequest,
  ScanSearch,
  Search,
  Network,
  FlaskConical,
  ChartNoAxesCombined,
  MemoryStick,
  BookOpen,
];
const alerts = [
  "RAG_OPTIMIZATION_READY",
  "TASK_COMPLETED",
  "REVIEW_REQUESTED",
  "CONFIRMATION_REQUIRED",
  "QUOTA_EXCEEDED",
  "FALLBACK_ACTIVATED",
  "FALLBACK_RECOVERED",
  "TASK_FAILED",
  "POLICY_WARNING",
  "PROJECT_BLOCKED",
  ...providerEvents,
  ...gitEvents.filter((event) =>
    [
      "REPOSITORY_STATUS_CHANGED",
      "REMOTE_DIVERGENCE_DETECTED",
      "MERGE_CONFLICT_DETECTED",
      "REVIEW_INVALIDATED",
      "LFS_OBJECT_MISSING",
      "SUBMODULE_CHANGED",
      "CI_STATUS_CHANGED",
    ].includes(event),
  ),
  "INTEGRATION_COMPLETED",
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
    [snapshot, update] = useState<Data>(),
    [connected, live] = useState(false),
    [error, fail] = useState(""),
    [compact, fold] = useState(localStorage.fold === "1");
  const [graphTurns, setGraphTurns] = useState(localStorage.showTurns === "1");
  const [boardTurns, setBoardTurns] = useState(localStorage.boardTurns === "1");
  const [quick, quickCreate] = useState(false);
  const [more, setMore] = useState(false);
  const [attentionOpen, setAttentionOpen] = useState(false);
  const [scanning, scan] = useState(false),
    [scanCount, scanned] = useState<number>();
  const [dock, setDock] = useState(false),
    [notice, report] = useState("");
  const drafts = useTaskDrafts();
  const [trainingStarts] = useState(() => new TrainingStarts());
  const desktop = window.__PANOPTICAT_DESKTOP__;
  const store = "pc.workspace.v1." + (desktop || "web");
  const [space, act] = useReducer(reduceSpace, store, (key) =>
    decodeSpace(localStorage.getItem(key)),
  );
  const tab = current(space),
    view = tab.view;
  const { project, page, owner, status, hours, queries, id } = view;
  const locked = tab.key !== "home" && !!project;
  const patch = (patch: Partial<View>, navigate = false) =>
    act({ type: "patch", patch, navigate });
  const show = (page: number) => patch({ page, id: "", list: false }, true);
  const filter = (project: string) => patch({ project, id: "" }, true);
  const agent = (owner: string) => patch({ owner }),
    state = (status: string) => patch({ status }),
    range = (hours: number) => patch({ hours });
  const select = (id: string) => patch({ id });
  const setQueries = (fn: (queries: View["queries"]) => View["queries"]) =>
    patch({ queries: fn(queries) });
  const openTab = (project: string, page: number) => {
    if (space.tabs.length >= maxTabs) {
      report(t("Закройте одну из 16 вкладок", "Close one of the 16 tabs"));
      return;
    }
    act({ type: "open", key: requestId(), project, page });
  };
  const duplicate = () => {
    if (space.tabs.length < maxTabs) {
      openTab(project, page);
      patch({ ...view, id: "" });
    }
  };
  const locationKey = tab.key + "/" + project + "/" + page;
  const latest = useRef(locationKey);
  const content = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const encoded = encodeSpace(space);
  useEffect(() => {
    try {
      localStorage.setItem(store, encoded);
    } catch {
      /* in-memory navigation */
    }
  }, [store, encoded]);
  useEffect(() => {
    if (snapshot && project && !snapshot.projects.some((p) => p.id === project))
      quickCreate(false);
    if (snapshot)
      act({
        type: "validate",
        projects: new Set(snapshot.projects.map((p) => p.id)),
      });
  }, [snapshot?.projects, project]);
  useLayoutEffect(() => {
    latest.current = locationKey;
    const node = content.current;
    if (!node) return;
    const cache = positions.current;
    node.scrollTop = cache.get(locationKey) || 0;
    return () => {
      cache.set(locationKey, node.scrollTop);
      if (cache.size > 120) cache.delete(cache.keys().next().value!);
    };
  }, [locationKey, !!snapshot]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => report(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const result = (ev: Event) => {
      const status = (ev as CustomEvent).detail;
      if (status === "saved") report(t("Отчёт сохранён", "Report saved"));
      if (status === "failed")
        report(t("Не удалось сохранить отчёт", "Could not save report"));
    };
    const consoleResult = (e: Event) => {
      if ((e as CustomEvent).detail === "failed")
        report(
          t("Не удалось открыть консоль Kimi", "Could not open Kimi console"),
        );
    };
    window.addEventListener("panopticat-console", consoleResult);
    window.addEventListener("panopticat-report", result);
    return () => {
      window.removeEventListener("panopticat-report", result);
      window.removeEventListener("panopticat-console", consoleResult);
    };
  }, [t]);
  const scoped =
    snapshot && project
      ? {
          ...snapshot,
          projects: snapshot.projects.filter((x) => x.id === project),
          tasks: snapshot.tasks.filter((x) => x.project === project),
          events: snapshot.events.filter((x) => x.project_id === project),
        }
      : snapshot;
  const d = locked ? scoped : snapshot;
  const [notify, bell] = useState<string[]>(
    JSON.parse(localStorage.notify || "[]"),
  );
  const manage = session?.role === "control";
  const allowed = !!session && session.role !== "pending";
  const memoryNotices = useSnapshot<{
    events: { id: string; pid: number | null; code: string }[];
  }>(allowed && !locked ? "codex-memory/notices" : "", 0, 30_000);
  const seenMemory = useRef(new Set<string>());
  useEffect(() => {
    const events = memoryNotices.data?.events;
    if (!events?.length) return;
    const fresh = events.filter((event) => !seenMemory.current.has(event.id));
    seenMemory.current = new Set(events.map((event) => event.id));
    if (!fresh.length) return;
    const labels: Record<string, string> = {
      high: t("Высокий PSS клиента", "High client PSS"),
      critical: t(
        "После работы сохраните состояние и перезапустите клиент",
        "Save state and restart the client after work",
      ),
      growth: t(
        "Проверьте рост памяти в простое",
        "Check memory growth while idle",
      ),
      children: t("Высокий PSS потомков", "High descendant PSS"),
      pressure1: t("Мало доступной памяти", "Low available memory"),
      pressure2: t("Критически мало памяти", "Critically low memory"),
      stale: t("Замеры устарели", "Stale measurements"),
    };
    report(
      t("Память", "Memory") +
        " · " +
        fresh
          .slice(0, 3)
          .map(
            (event) =>
              (event.pid ? "PID " + event.pid + " · " : "") +
              labels[event.code],
          )
          .join(" · ") +
        (fresh.length > 3 ? " +" + (fresh.length - 3) : ""),
    );
  }, [memoryNotices.data]);
  const labels =
    lang === "ru"
      ? [
          "Обзор",
          "Проекты",
          "Агенты",
          "Граф",
          "Доска",
          "Хронология",
          "Ревью",
          "Квоты и расход",
          "Активность",
          "Управление",
          "Провайдеры",
          "Центр задач",
          "Репозитории",
          "Порядок",
          "Поиск по проекту",
          "Карта векторов",
          "Лаборатория моделей",
          "Эффективность",
          "Память",
          "Навыки",
        ]
      : [
          "Overview",
          "Projects",
          "Agents",
          "Graph",
          "Board",
          "Timeline",
          "Reviews",
          "Quota & usage",
          "Activity",
          "Controls",
          "Providers",
          "Command Center",
          "Repositories",
          "Housekeeping",
          "Project search",
          "Vector map",
          "Model Lab",
          "Efficiency",
          "Memory",
          "Skills",
        ];
  const knowledge = page === 14 || page === 15;
  const lab = page === 16 || page === 17;
  const knowledgeLabel = t("Поиск и карта", "Search & map");
  const monitor = useRef<ReturnType<typeof monitorRefresh<Data>> | null>(null);
  const refresh = useCallback(async () => {
    await monitor.current?.refresh();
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
    drafts.clear();
    trainingStarts.clear();
    setAttentionOpen(false);
    quickCreate(false);
    setDock(false);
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
    let es: EventSource | undefined;
    const visibleRefresh = () => {
      batch.cancel();
      if (!document.hidden) void refresh();
    };
    const batch = eventBatch(visibleRefresh);
    function openStream(v: Data) {
      es = new EventSource("/api/events?after=" + (v.events[0]?.event_id || 0));
      let connected = false;
      es.onopen = () => {
        live(true);
        if (connected) {
          visibleRefresh();
          if (manage) window.dispatchEvent(new Event("panopticat:skill-scan"));
        }
        connected = true;
      };
      es.onerror = () => live(false);
      es.onmessage = (ev) => {
        const x: EventRow = JSON.parse(ev.data);
        if (
          manage &&
          (x.sanitized_payload?.refresh === "skill_scan" ||
            x.event_type === "SKILL_DUPLICATE_POLICY" ||
            x.event_type.startsWith("SKILL_DUPLICATES_"))
        )
          window.dispatchEvent(new Event("panopticat:skill-scan"));
        if (x.event_type === "RAG_OPTIMIZATION_READY" && manage)
          report(
            t(
              "Готово ТЗ по RAG · Порядок",
              "RAG specification ready · Housekeeping",
            ),
          );
        if (
          JSON.parse(localStorage.notify || "[]").includes(x.event_type) &&
          "Notification" in window &&
          Notification.permission === "granted"
        )
          new Notification("Panopticat", {
            body:
              (x.event_type === "RAG_OPTIMIZATION_READY"
                ? t(
                    "Готово ТЗ по RAG · Порядок",
                    "RAG specification ready · Housekeeping",
                  )
                : x.event_type) +
              " · " +
              (x.project_id || ""),
          });
        if (!document.hidden) batch.notify();
      };
    }
    const queue = monitorRefresh<Data>(
      monitorReader((signal, version) =>
        api("monitor", undefined, "", signal, { "X-Worker-Snapshot": version }),
      ),
      (v) => {
        update(v);
        fail("");
        if (!es) openStream(v);
        else live(es.readyState === EventSource.OPEN);
      },
      (error) => {
        live(false);
        if (
          error instanceof Error &&
          (error.message === "401" || error.message === "403")
        ) {
          queue.close();
          auth(undefined);
          update(undefined);
        } else if (!es) {
          fail(
            t("Ожидание обновления панели…", "Waiting for dashboard update…"),
          );
        }
      },
      visibleRefresh,
    );
    monitor.current = queue;
    void queue.refresh();
    document.addEventListener("visibilitychange", visibleRefresh);
    return () => {
      queue.close();
      monitor.current = null;
      es?.close();
      document.removeEventListener("visibilitychange", visibleRefresh);
      batch.cancel();
    };
  }, [allowed, refresh, manage, t]);
  useEffect(() => {
    if (!allowed || !snapshot) return;
    const key = (ev: KeyboardEvent) => {
      if (
        ev.defaultPrevented ||
        document.querySelector(
          ".task-editor-drawer, dialog[open], [aria-expanded=true][role=combobox]",
        )
      )
        return;
      if (ev.key === "Escape" && id) {
        select("");
        return;
      }
      if (quick || document.querySelector(".editor")) return;
      const typing = (ev.target as HTMLElement)?.closest(
        "input,textarea,select,[contenteditable=true]",
      );
      if (
        ev.altKey &&
        !ev.ctrlKey &&
        !typing &&
        ["ArrowRight", "ArrowLeft"].includes(ev.key)
      ) {
        ev.preventDefault();
        act({ type: "history", delta: ev.key === "ArrowLeft" ? -1 : 1 });
        return;
      }
      if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || ev.repeat) return;
      if (ev.code === "KeyF" && manage) {
        ev.preventDefault();
        if (page !== 14) show(14);
        else {
          const field = document.querySelector<HTMLInputElement>(
            ".memory-input input, .memory-empty .picker input",
          );
          field?.focus();
          field?.select();
        }
        return;
      }
      if (
        ev.code === "KeyF" &&
        document.querySelector(".filters input[type=search]")
      )
        document
          .querySelector<HTMLInputElement>(".filters input[type=search]")
          ?.select();
      else if (typing) return;
      else if (ev.code === "KeyB") fold((v) => !v);
      else if (ev.code === "KeyJ") setDock((v) => !v);
      else if (ev.code === "KeyP") {
        const picker =
          document.querySelector<HTMLInputElement>(".top .picker input");
        picker?.focus();
        picker?.click();
      } else if (ev.code === "Comma") show(9);
      else if (ev.code === "KeyT") {
        if (ev.shiftKey) act({ type: "restore" });
        else duplicate();
      } else if (ev.code === "KeyW" && !ev.shiftKey)
        act({ type: "close", key: space.active });
      else if (ev.code === "Tab") {
        const i = space.tabs.findIndex((x) => x.key === space.active),
          n = space.tabs.length;
        act({
          type: "activate",
          key: space.tabs[(i + (ev.shiftKey ? -1 : 1) + n) % n].key,
        });
      } else return;
      ev.preventDefault();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const control: Control = async (action, value, id, extra) => {
    try {
      await api(
        "control",
        { action, value, id: id || "", ...extra },
        session?.csrf,
      );
      if (action === "logout") {
        monitor.current?.close();
        auth(undefined);
        update(undefined);
        return true;
      }
      await refresh();
      if (latest.current !== locationKey) return true;
      if (action === "card_create" || action === "card_launch") {
        setQueries((current) => ({ ...current, 4: "" }));
        patch({ openOnly: false });
        agent("");
        state("");
        range(0);
        if (
          project &&
          !locked &&
          project !== id &&
          !(extra as { version?: number })?.version
        )
          filter(id || "");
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
  if (!allowed || !d || !snapshot || !scoped)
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
  const isCenter = page >= 10;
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
    t("Провайдер, модель или роль", "Provider, model, or role"),
    t("Задача, проект или исполнитель", "Task, project, or provider"),
    t("Репозиторий, ветка или путь", "Repository, branch, or path"),
    t("Замечание, проект или карточка", "Finding, project or card"),
    "",
    "",
    t("Датасет, модель или задание", "Dataset, model, or job"),
    t("Категория, модель или провайдер", "Category, model, or provider"),
  ];
  const showTaskFilters =
    !isCenter && scope !== "projects" && scope !== "settings";
  const showStatus = showTaskFilters && scope !== "events";
  const {
    tasks: matched,
    list,
    events,
  } = filterData(d, {
    scope,
    q,
    project,
    owner,
    status: showStatus ? status : "",
    hours,
    now,
  });
  const cleanable = page === 3 && !q.trim() && !owner && !status;
  const referenced = new Set(
    matched.flatMap((x) => [x.parent_id, x.retry, ...x.depends_on]),
  );
  const showTurns = page === 4 ? boardTurns : graphTurns;
  const boardTasks = page === 4 ? matched.filter((x) => !x.retry) : matched;
  const compactTasks =
    page === 4
      ? boardTasks.filter((x) => x.source !== "codex")
      : cleanable
        ? matched.filter((x) => !archivedTurn(x) || referenced.has(x.task_id))
        : matched;
  const tasks =
    page === 0 || page === 1 || page === 6
      ? matched.filter((x) => x.source !== "codex" && !x.retry)
      : showTurns
        ? boardTasks
        : compactTasks;
  const hiddenTurns = boardTasks.length - compactTasks.length;
  const turns = hiddenTurns > 0 && (
    <div className="row wrap tools">
      <label>
        <input
          type="checkbox"
          checked={showTurns}
          onChange={(ev) => {
            (page === 4 ? setBoardTurns : setGraphTurns)(ev.target.checked);
            localStorage[page === 4 ? "boardTurns" : "showTurns"] = ev.target
              .checked
              ? "1"
              : "0";
          }}
        />{" "}
        {page === 4
          ? t("Показывать ходы Codex", "Show Codex turns")
          : t(
              "Показывать завершённые ходы Codex",
              "Show completed Codex turns",
            )}
        {" · "}
        {hiddenTurns}
      </label>
    </div>
  );
  const selected = d.tasks.find((x) => x.task_id === id);
  const graphProjects = list.filter((x) => project || !x.archived);
  const graphIds = new Set(graphProjects.map((item) => item.id));
  const graphTasks = tasks.filter((x) => graphIds.has(x.project));
  const gameProject =
    scope === "projects" && project === "vehicledemo"
      ? list.find((item) => item.id === project && item.vehicledemo)
      : undefined;
  const resetFilters = () => {
    patch({
      queries: { ...queries, [page]: "" },
      project: locked ? project : "",
      owner: "",
      status: "",
      openOnly: false,
      hours: 0,
      id: "",
    });
  };
  const filterActive = !!(
    q.trim() ||
    ((scope === "projects" || page === 11 || page === 12 || page === 13) &&
      project &&
      !locked) ||
    (showTaskFilters &&
      (owner || (showStatus && status) || (project && !locked) || hours))
  );
  const filterCounts = isCenter
    ? ""
    : scope === "projects"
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
  const openProjectPage = (pid: string, destination: number) => {
    if (locked && pid !== project) {
      openTab(pid, destination);
      return;
    }
    patch(
      {
        project: pid,
        page: destination,
        id: "",
        queries: { ...queries, [destination]: "" },
        list: false,
      },
      true,
    );
  };
  const createTask = () => {
    show(4);
    quickCreate(true);
  };
  const count = (...s: string[]) =>
    tasks.filter((x) => s.includes(x.status)).length;
  const workers = tasks.filter(
    (x) => x.source === "worker" && x.status === "RUNNING",
  ).length;
  const byId = new Map<string, (typeof d.tasks)[number]>();
  for (const task of d.tasks)
    if (!byId.has(task.task_id)) byId.set(task.task_id, task);
  const blocked = tasks.filter(
    (x) =>
      ["BLOCKED", "STALE", "WAITING_FOR_PROVIDER"].includes(x.status) ||
      (x.status === "QUEUED" &&
        (d.controls.paused ||
          x.depends_on.some((k) => !dependencySatisfied(byId.get(k))))),
  ).length;
  const taskOwners = [
    ...new Set(["kimi", "codex", ...d.tasks.map((task) => task.owner)]),
  ].filter((id) => id && id !== "unassigned");
  const ownerLabels: Record<string, string> = {
    kimi: "Kimi",
    codex: "Codex",
    llama: "llama.cpp",
  };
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
      sub: tasks.filter(awaitingDispatch).length + t(" в очереди", " queued"),
      Icon: Radio,
      to: 3,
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
      v: count("COMPLETED", "PROPOSAL_ACCEPTED", "APPLIED"),
      sub: count("FAILED") + t(" ошибок", " errors"),
      Icon: ListChecks,
      to: 4,
    },
  ];
  const urgent =
    page === 0
      ? observations(d, project, now).filter((x) => x.urgent).length
      : 0;
  const attention = attentionItems(d);
  const handoffCounts = manage && !locked ? d.draft_counts || {} : {};
  const draftCount = Object.entries(handoffCounts).reduce(
    (n, [id, k]) => n + (!project || id === project ? k : 0),
    0,
  );
  const attentionCount =
    draftCount +
    attention.filter((x) => !project || x.project === project).length;
  const attentionLabel = t("Требует внимания", "Needs attention");
  const openAttention = () => {
    select("");
    setAttentionOpen(true);
  };
  const usage = jobStats.reduce((sum, x) => sum + x.execution_time, 0);
  const exportView = () => {
    if (desktop) {
      if (tasks.length > 128) {
        report(
          t(
            "Уточните фильтр до 128 задач для экспорта",
            "Filter down to 128 tasks to export",
          ),
        );
        return;
      }
      const rows = tasks.map((x) => ({
        id: x.task_id.replace(/^((?:card-|turn-)?[a-f0-9]{12}).*$/, "$1"),
        status: x.status,
        owner: [
          "codex",
          "kimi",
          "strata",
          "llama",
          "auto",
          "unassigned",
        ].includes(x.owner)
          ? x.owner
          : "other",
        seconds: x.execution_time,
        iterations: x.iterations,
      }));
      location.assign(
        "/__panopticat/report#" + encodeURIComponent(JSON.stringify(rows)),
      );
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            tasks.map((x) => ({
              id: x.task_id.replace(/^((?:card-|turn-)?[a-f0-9]{12}).*$/, "$1"),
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
  const navItem = (i: number) => {
    const name = i === 14 ? knowledgeLabel : labels[i];
    const current =
      (knowledge
        ? 14
        : page === 4
          ? 3
          : page === 5 || page === 2
            ? 8
            : page) === i;
    const Icon = icons[i];
    return (
      <button
        key={i}
        title={i === 14 ? name + " · Ctrl+F" : name}
        data-page={i}
        aria-label={name}
        onClick={() => show(i)}
        className={current ? "active" : ""}
        aria-current={current ? "page" : undefined}
      >
        <Icon size={18} />
        <span>{name}</span>
      </button>
    );
  };
  const views =
    knowledge && manage
      ? ([
          [14, Search, t("Поиск", "Search"), false],
          [15, Network, labels[15], false],
        ] as const)
      : [3, 4].includes(page)
        ? ([
            [3, GitFork, labels[3], false],
            [4, Columns3, t("Канбан", "Kanban"), false],
            [4, List, t("Список", "List"), true],
          ] as const)
        : [8, 2, 5].includes(page)
          ? ([
              [8, Pulse, t("События", "Events"), false],
              [2, Bot, labels[2], false],
              [5, ChartGantt, labels[5], false],
            ] as const)
          : [];
  const healthy = connected && now - d.heart < 14;
  return (
    <div className={"shell workspace " + (compact ? "compact" : "")}>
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
          {[0, 1, 3, 8, 18].map(navItem)}
          {manage && [14, 19].map(navItem)}
          <button
            type="button"
            className="attention-nav"
            aria-haspopup="dialog"
            aria-expanded={attentionOpen}
            data-pending={attentionCount > 0}
            title={attentionLabel + " · " + attentionCount}
            aria-label={attentionLabel + " · " + attentionCount}
            onClick={openAttention}
          >
            <CircleAlert size={18} />
            <span>{t("Внимание", "Attention")}</span>
            {attentionCount > 0 && (
              <em className="attention-count" aria-hidden="true">
                {attentionCount > 99 ? "99+" : attentionCount}
              </em>
            )}
          </button>
          {desktop && (
            <button
              type="button"
              aria-haspopup="menu"
              aria-label={t("Приложение", "Application")}
              title={t("Окна и служба", "Windows and service")}
              onClick={() => window.location.assign("/__panopticat/menu")}
            >
              <Menu size={18} />
              <span>{t("Приложение", "Application")}</span>
            </button>
          )}
          <button
            className="advanced-toggle"
            aria-label={t("Дополнительно", "More")}
            title={t("Дополнительно", "More")}
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <SlidersHorizontal size={17} />
            <span>{t("Дополнительно", "More")}</span>
            <ChevronDown size={14} />
          </button>
          {more && (
            <>
              <small>{t("Проверки и данные", "Checks & data")}</small>
              {[12, 6, 7, 13].map(navItem)}
              {manage && [16, 17].map(navItem)}
              <small>{t("Управление", "Management")}</small>
              {[11, 10, 9].map(navItem)}
            </>
          )}
        </nav>
        {c.paused && (
          <button
            className="queue-switch"
            title={t("Очередь на паузе", "Queue paused")}
            onClick={() => show(9)}
          >
            <CircleAlert size={16} />
            <span>{t("Очередь на паузе", "Queue paused")}</span>
          </button>
        )}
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
                if (locked && value !== project) {
                  openTab(value, page);
                  return;
                }
                patch(
                  {
                    project: value,
                    id: "",
                    queries: { ...queries, [page]: "" },
                  },
                  true,
                );
              }}
              options={[
                { value: "", label: t("Все проекты", "All projects") },
                ...projectOptions(snapshot.projects),
              ]}
            />
          </div>
          <span className="spacer" />
          <Palette
            project={project}
            key={tab.key + project}
            data={d}
            t={t}
            manage={manage}
            labels={manage ? labels : labels.slice(0, 14)}
            go={openProjectPage}
            select={select}
            create={createTask}
          />
          {manage && page !== 4 && page !== 11 && (
            <button
              className="quick-task"
              title="Ctrl+Shift+N"
              onClick={createTask}
            >
              <Plus size={16} />
              <span>{t("Задача", "Task")}</span>
            </button>
          )}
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
        <WorkspaceBar
          space={space}
          act={act}
          data={snapshot}
          labels={labels}
          open={duplicate}
          t={t}
        />
        <div ref={content} key={locationKey} className={"content page-" + page}>
          {error && (
            <div className="error">
              <CircleAlert size={16} />
              {error}
            </div>
          )}
          <div className="workspace-toolbar">
            <h1>
              {knowledge
                ? knowledgeLabel
                : views.length
                  ? page === 3 || page === 4
                    ? t("Задачи", "Tasks")
                    : t("Активность", "Activity")
                  : labels[page]}
            </h1>
            {views.length > 0 && (
              <div className="view-switch">
                {views.map(([dest, Icon, name, asList]) => (
                  <button
                    key={name}
                    title={name}
                    data-view={dest}
                    aria-label={name}
                    aria-pressed={
                      page === dest && (page !== 4 || view.list === asList)
                    }
                    onClick={() =>
                      patch(
                        {
                          page: dest,
                          list: asList,
                          id: "",
                          ...(page === 3 || page === 4
                            ? { queries: { ...queries, [dest]: q } }
                            : {}),
                        },
                        true,
                      )
                    }
                  >
                    <Icon size={16} />
                    <span>{name}</span>
                  </button>
                ))}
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
                        ...taskOwners.map((id) => ({
                          value: id,
                          label: ownerLabels[id] ?? id,
                        })),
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
            {!isCenter && (
              <button
                className="report"
                onClick={exportView}
                title={t("Отчёт", "Export")}
                aria-label={t("Отчёт", "Export")}
              >
                <Download size={15} />
              </button>
            )}
          </div>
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
              <ActivityOverview
                key={project}
                tasks={matched}
                projects={d.projects}
                open={openProjectPage}
                project={project}
                t={t}
                select={select}
              />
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
                  <button
                    type="button"
                    className="card row pad attention-overview"
                    aria-haspopup="dialog"
                    onClick={openAttention}
                  >
                    <CircleAlert size={18} />
                    <strong>{attentionLabel}</strong>
                    <span className="spacer" />
                    {attentionCount > 0 ? (
                      <em className="attention-count">{attentionCount}</em>
                    ) : (
                      <small>{t("Всё спокойно", "No pending items")}</small>
                    )}
                    <ChevronRight size={14} />
                  </button>
                  <button
                    className="card row pad"
                    onClick={() => openProjectPage(project, 13)}
                  >
                    <ScanSearch size={18} />
                    <strong>{t("Порядок", "Housekeeping")}</strong>
                    <span className="spacer" />
                    <small>
                      {t("Замечания", "Findings")} · {urgent}
                    </small>
                    <ChevronRight size={14} />
                  </button>
                  <TaskTable
                    {...p}
                    total={tasks.length}
                    tasks={tasks.slice(0, 12)}
                  />
                  {tasks.length > 12 && (
                    <button
                      onClick={() =>
                        patch(
                          { page: 4, queries: { ...queries, 4: q }, id: "" },
                          true,
                        )
                      }
                    >
                      {t("Все задачи", "All tasks")} · {tasks.length}
                    </button>
                  )}
                  <Trend {...p} />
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
              {manage && !locked && (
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
                      "Автопоиск каждые 5 минут. CLOUD — облако, LOCAL — только Strata, WATCH — наблюдение.",
                      "Discovery every 5 minutes. CLOUD allows cloud work, LOCAL is Strata only, WATCH is monitoring only.",
                    )}
                  </small>
                </div>
              )}
              {gameProject && (
                <Suspense
                  fallback={
                    <p role="status">
                      {t("Загрузка VEHICLEDEMO…", "Loading VEHICLEDEMO…")}
                    </p>
                  }
                >
                  <VehicleDemo project={gameProject} data={d} t={t} />
                </Suspense>
              )}
              {list.length ? (
                <Projects
                  {...p}
                  list={list}
                  csrf={session?.csrf || ""}
                  refresh={refresh}
                  openTab={(pid) => openTab(pid, 4)}
                  openRepositories={(pid) => openProjectPage(pid, 12)}
                  openGame={() => {
                    filter("vehicledemo");
                    search("");
                    window.scrollTo(0, 0);
                  }}
                />
              ) : (
                <Empty t={t} />
              )}
            </>
          )}
          {(page === 2 || page === 13) && (
            <Supervisor
              key={project}
              data={d}
              project={project}
              query={q}
              select={select}
              control={control}
              manage={manage}
              t={t}
              compact={page === 2}
            />
          )}
          {page === 13 && manage && (
            <RagAdvisor
              csrf={session?.csrf || ""}
              data={d}
              t={t}
              project={project}
              select={select}
              query={q}
            />
          )}
          {page === 2 && <Agents {...p} />}
          {page === 3 &&
            (graphProjects.length ? (
              <Suspense fallback={<p>…</p>}>
                <Graph
                  key={JSON.stringify([q, project, owner, status, hours])}
                  extra={turns}
                  viewportKey={JSON.stringify([
                    window.innerWidth,
                    window.innerHeight,
                    tab.key,
                    project,
                    q,
                    owner,
                    status,
                    hours,
                  ])}
                  scope={project || "all"}
                  projects={graphProjects}
                  tasks={graphTasks}
                  select={select}
                  t={t}
                />
              </Suspense>
            ) : (
              <Empty t={t} />
            ))}
          {page === 4 && !showTurns && hiddenTurns > 0 && !tasks.length && (
            <p className="board-turns-hint">
              {t(
                "Сейчас здесь только ходы Codex. Включите их отображение, чтобы посмотреть карточки.",
                "This view contains Codex turns. Enable the toggle to see their cards.",
              )}
            </p>
          )}
          {page === 4 && (
            <Board
              {...p}
              project={project}
              csrf={session?.csrf || ""}
              extra={turns}
              listOnly={view.list}
              openOnly={view.openOnly}
              onlyOpen={(openOnly) => patch({ openOnly })}
              fixedProject={locked ? project : undefined}
              createTask={createTask}
            />
          )}
          {page === 5 && <Timeline {...p} />}
          {page === 6 && <TaskTable {...p} />}
          {page === 7 && (
            <>
              <div className="tiles">
                <Quotas {...p} project={project} openVectors={() => show(15)} />
                <CodexUsageCard usage={d.codex_usage} t={t} />
                <section className="card pad">
                  <h3>{t("Выполнение", "Execution")}</h3>
                  <p>
                    {t("Всего", "Overall")} · {d.calls} MCP ·{" "}
                    {d.request_events.TASK_STARTED || 0}{" "}
                    {t("запусков задач", "task starts")}
                  </p>
                  <p>
                    {t("В выборке", "Filtered")} · {jobStats.length}{" "}
                    {t("задач", "tasks")} · {duration(usage)}
                  </p>
                  <small>
                    {tasks.reduce(
                      (n, x) =>
                        n +
                        (x.attempts?.filter(
                          (a, i, xs) =>
                            i > 0 && xs[i - 1].provider !== a.provider,
                        ).length ?? 0),
                      0,
                    )}{" "}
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
                {!desktop && (
                  <button onClick={() => control("logout")}>
                    {t("Отключить браузер", "Disconnect browser")}
                  </button>
                )}
              </section>
              <section className="card pad settings">
                <h3>{t("Сочетания клавиш", "Keyboard shortcuts")}</h3>
                {[
                  "Ctrl K · " + t("Команды", "Commands"),
                  "Ctrl ⇧ N · " + t("Новая задача", "New task"),
                  "Ctrl P · " + t("Проект", "Project"),
                  "Ctrl F · " + t("Поиск на странице", "Page search"),
                  "Ctrl B · " + t("Навигация", "Sidebar"),
                  "Ctrl J · " + t("Панель", "Panel"),
                  "Alt ← → · " + t("История", "History"),
                  "Ctrl T / W / ⇧ T · " +
                    t(
                      "Открыть, закрыть, вернуть вкладку",
                      "Open, close, reopen tab",
                    ),
                  "Ctrl Tab · " + t("Сменить вкладку", "Switch tab"),
                ].map((x) => (
                  <p key={x}>{x}</p>
                ))}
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
                    {v === "RAG_OPTIMIZATION_READY"
                      ? t(
                          "Готово ТЗ по оптимизации RAG",
                          "RAG specification ready",
                        )
                      : v}
                  </label>
                ))}
              </section>
            </div>
          )}
          {(page === 10 || page === 11) && (
            <Suspense
              fallback={<p role="status">{t("Загрузка…", "Loading…")}</p>}
            >
              <ProvidersCenter
                control={control}
                select={select}
                fixedProject={locked ? project : undefined}
                key={page}
                data={d}
                csrf={session?.csrf || ""}
                manage={manage}
                project={project}
                query={q}
                tab={page === 10 ? "providers" : "command"}
                t={t}
              />
            </Suspense>
          )}
          {page === 18 && (
            <Suspense fallback={<p role="status">…</p>}>
              <CodexMemory
                t={t}
                manage={manage}
                project={locked ? project : undefined}
                csrf={session?.csrf || ""}
              />
            </Suspense>
          )}
          {page === 19 &&
            (manage ? (
              <Suspense
                fallback={<p role="status">{t("Загрузка…", "Loading…")}</p>}
              >
                <SkillLibrary
                  t={t}
                  project={project}
                  locked={locked}
                  projects={d.projects}
                  csrf={session?.csrf || ""}
                  choose={filter}
                  openTask={(key) => {
                    if (!d.tasks.some((task) => task.task_id === key))
                      return false;
                    select(key);
                    return true;
                  }}
                />
              </Suspense>
            ) : (
              <p>
                {t(
                  "Требуется режим управления.",
                  "A control session is required.",
                )}
              </p>
            ))}
          {knowledge &&
            (manage ? (
              <Suspense fallback={<p role="status">…</p>}>
                <Memory
                  proposals={d.rag_advisor?.reports.flatMap((r) =>
                    r.project === project && r.trial_proposal && r.spec
                      ? [
                          {
                            task: r.task,
                            digest: r.trial_proposal,
                            title: r.spec.title,
                          },
                        ]
                      : [],
                  )}
                  map={page === 15}
                  t={t}
                  current={project}
                  projects={d.projects}
                  locked={locked}
                  choose={filter}
                  csrf={session?.csrf || ""}
                  select={select}
                />
              </Suspense>
            ) : (
              <p>
                {t(
                  "Для поиска по исходникам нужен режим управления.",
                  "Source search requires a control session.",
                )}
              </p>
            ))}
          {lab &&
            (manage ? (
              <Suspense
                fallback={<p role="status">{t("Загрузка…", "Loading…")}</p>}
              >
                <ModelLab
                  starts={trainingStarts}
                  key={page + ":" + project}
                  project={project}
                  projects={d.projects}
                  choose={filter}
                  query={q}
                  csrf={session?.csrf || ""}
                  events={d.events}
                  monitor={d}
                  efficiency={page === 17}
                  t={t}
                />
              </Suspense>
            ) : (
              <p>
                {t(
                  "Требуется режим управления.",
                  "A control session is required.",
                )}
              </p>
            ))}
          {page === 13 && (
            <Suspense fallback={<p>…</p>}>
              <OrderCenter
                key={project}
                data={d}
                query={q}
                project={project}
                select={select}
                open={openProjectPage}
                manage={manage}
                csrf={session?.csrf || ""}
                t={t}
                reload={refresh}
              />
            </Suspense>
          )}
          {page === 12 && (
            <Suspense
              fallback={<p role="status">{t("Загрузка…", "Loading…")}</p>}
            >
              <GitCenter
                data={d}
                project={project}
                query={q}
                selectTask={select}
                openProject={(pid) => openProjectPage(pid, 1)}
                t={t}
              />
            </Suspense>
          )}
        </div>
        {dock && (
          <ToolsDock
            key={tab.key + project}
            data={scoped}
            t={t}
            close={() => setDock(false)}
            select={select}
          />
        )}
      </main>
      <StatusBar
        data={snapshot}
        t={t}
        healthy={healthy}
        manage={manage}
        open={dock}
        toggle={() => setDock((v) => !v)}
        go={show}
      />
      {notice && (
        <div role="status" className="ws-toast">
          {notice}
        </div>
      )}
      {attentionOpen && (
        <Attention
          items={attention}
          csrf={manage && !locked ? session?.csrf || "" : ""}
          drafts={handoffCounts}
          projects={
            new Map(
              d.projects.filter((x) => !x.archived).map((x) => [x.id, x.name]),
            )
          }
          project={project}
          locked={locked}
          t={t}
          close={() => setAttentionOpen(false)}
          select={select}
        />
      )}
      {quick && manage && (
        <Editor
          csrf={session?.csrf || ""}
          fixedProject={locked ? project : undefined}
          {...p}
          initial={
            d.projects.some((x) => x.id === project && !x.archived)
              ? project
              : ""
          }
          onQueued={() => {
            void refresh();
            show(11);
          }}
          close={() => quickCreate(false)}
        />
      )}
      {selected && selected.source !== "worker" ? (
        <Editor
          csrf={session?.csrf || ""}
          fixedProject={locked ? project : undefined}
          key={id}
          {...p}
          item={selected}
          close={() => select("")}
        />
      ) : (
        selected && (
          <Detail
            select={select}
            key={id}
            item={selected}
            t={t}
            control={control}
            csrf={session?.csrf || ""}
            refresh={refresh}
            manage={manage}
            close={() => select("")}
          />
        )
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <TaskDraftProvider>
    <App />
  </TaskDraftProvider>,
);

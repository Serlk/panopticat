import {
  awaitingDispatch,
  attemptMeter,
  deliveryLabel,
  diagnosticLabel,
  replayBlocked,
  replayWarning,
} from "./delivery";
import { strataStatus } from "./strataStatus";
import { taskIssue } from "./taskIssues";
import { TaskActions, TaskStage } from "./TaskActions";
import { ProjectProfile } from "./Profiles";
import { ResultFiles, type ResultFileList } from "./ResultFiles";
import { useSnapshot } from "./centerApi";
import { useEffect, useState } from "react";
import {
  Star,
  PanelsTopLeft,
  ChevronRight,
  Clock3,
  FolderGit2,
  X,
  ArrowLeft,
  ArrowRight,
  FileCode2,
  GitBranch,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Tooltip,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import {
  api,
  color,
  clock,
  duration,
  finished,
  type T,
  type Control,
  type Data,
  type EventRow,
  type Project,
} from "./api";
import { providerRoute, segments } from "./segments";
import type { Task } from "./types";
import "./projectFacts.css";

export type Evidence = {
  status: "ok" | "unavailable";
  stack: { name: string; markers: string[] }[];
  components: string[];
  documents: string[];
};
export type Props = {
  tasks: Task[];
  data: Data;
  events: EventRow[];
  select: (id: string) => void;
  t: T;
  control: Control;
  manage: boolean;
};
export function Badge({ s }: { s: string }) {
  return <span className={"badge " + color(s)}>{s.replaceAll("_", " ")}</span>;
}
export function Empty({ t }: { t: T }) {
  return (
    <p className="empty">
      {t("Нет записей по выбранным фильтрам", "No matching records")}
    </p>
  );
}
export function TaskTable({
  tasks,
  t,
  select,
  data,
  total,
}: Props & { total?: number }) {
  return (
    <section className="card">
      <header>
        <b>{t("Задачи", "Tasks")}</b>
        <em>
          {total && total > tasks.length
            ? tasks.length + " / " + total
            : tasks.length}
        </em>
      </header>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                t("Задача", "Task"),
                t("Проект", "Project"),
                t("Агент", "Agent"),
                t("Статус", "Status"),
                t("Время", "Runtime"),
                "",
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tasks.map((x) => (
              <tr
                key={x.task_id}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter") select(x.task_id);
                }}
                onClick={() => select(x.task_id)}
              >
                <td>
                  <strong className="cut">{x.title}</strong>
                  <small>
                    {x.task_id.slice(0, 8)} · {x.kind}
                  </small>
                </td>
                <td>
                  {data.projects.find((v) => v.id === x.project)?.name ||
                    x.project}
                </td>
                <td>
                  <span
                    className={"dot " + (x.owner === "kimi" ? "blue" : "gold")}
                  />
                  {x.owner === "unassigned"
                    ? t("Без исполнителя", "Unassigned")
                    : x.owner}
                </td>
                <td>
                  <Badge s={x.status} />
                </td>
                <td>{duration(x.execution_time)}</td>
                <td>
                  <ChevronRight size={15} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!tasks.length && <Empty t={t} />}
    </section>
  );
}
const tokenLabels = [
  ["input_tokens", "Вход", "Input"],
  ["cached_input_tokens", "Из кэша", "Cached input"],
  ["output_tokens", "Выход", "Output"],
] as const;

function CodexTokens({
  usage,
  t,
}: {
  usage: Partial<
    Record<(typeof tokenLabels)[number][0], string | number | null>
  >;
  t: T;
}) {
  const format = (count: number) => count.toLocaleString(t("ru-RU", "en-GB"));
  return tokenLabels.map(([key, ru, en], index) => {
    const value = usage[key];
    return (
      <span key={key} data-usage-field={key}>
        {index > 0 && " · "}
        {t(ru, en)}{" "}
        {typeof value === "number" && Number.isSafeInteger(value) && value >= 0
          ? format(value)
          : t("нет данных", "unavailable")}
      </span>
    );
  });
}

export function CodexUsageCard({
  usage,
  t,
}: {
  usage: Data["codex_usage"];
  t: T;
}) {
  return (
    <section className="card pad" aria-label="Codex usage">
      <h3>{t("Использование Codex", "Codex activity")}</h3>
      <p>
        {t(
          "Все наблюдаемые проекты · весь журнал",
          "All observed projects · full journal",
        )}
      </p>
      {usage ? (
        <>
          <p>
            {t("Ходов начато", "Turns started")} {usage.turns} ·{" "}
            {t("завершено", "completed")} {usage.completed} ·{" "}
            {t("вызовов инструментов", "tool calls")} {usage.tools}
          </p>
          <p>
            <CodexTokens usage={usage} t={t} />
          </p>
          <small>
            {t("Ходов с данными о токенах", "Turns with token counts")}{" "}
            {usage.measured}/{usage.completed}.{" "}
            {!!usage.partial_attempts && (
              <>
                {t(
                  "Попытки воркера с неполным отчётом",
                  "Worker attempts with incomplete reports",
                )}{" "}
                {usage.partial_attempts}.{" "}
              </>
            )}
            {t(
              "Кэш входит во входные токены.",
              "Cached input is included in input tokens.",
            )}
          </small>
        </>
      ) : (
        <p>{t("Нет данных мониторинга", "No monitoring data")}</p>
      )}
    </section>
  );
}

export function Activity({ events, t, select }: Props) {
  return (
    <section className="card events">
      <header>
        <b>{t("Лента событий", "Event stream")}</b>
        <em>{events.length}</em>
      </header>
      {!events.length && <Empty t={t} />}
      <div className="eventlist">
        {events.map((x) => (
          <button
            className="event"
            key={x.event_id}
            onClick={() => x.task_id && select(x.task_id)}
          >
            <time>{clock(x.timestamp)}</time>
            <i className={"dot " + color(x.event_type)} />
            <div>
              <strong>
                {x.event_type === "COORDINATION_SENT"
                  ? t("Согласование отправлено", "Coordination sent")
                  : x.event_type === "COORDINATION_ACK"
                    ? t("Получение подтверждено", "Receipt acknowledged")
                    : x.event_type.replaceAll("_", " ")}
              </strong>
              <small>
                {x.project_id || "—"} · {x.agent_id}{" "}
                {x.source === "coordination" && x.sanitized_payload.category}
                {x.sanitized_payload.tool ||
                  x.sanitized_payload.action ||
                  x.sanitized_payload.reason}
              </small>
              {x.source === "codex" && x.event_type === "TURN_COMPLETED" && (
                <small className="codex-tokens">
                  {t("Токены Codex", "Codex tokens")} ·{" "}
                  <CodexTokens usage={x.sanitized_payload} t={t} />
                </small>
              )}
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
export function Trend({ events, t }: Props) {
  const now = Date.now() / 1000;
  const bins = Array.from({ length: 24 }, (_, i) => {
    const end = now - (23 - i) * 60;
    return {
      time: clock(end).slice(0, 5),
      events: events.filter((x) => x.timestamp > end - 60 && x.timestamp <= end)
        .length,
    };
  });
  return (
    <section className="card chart">
      <header>
        <b>{t("Активность", "Activity")}</b>
        <span>
          {t("События в выборке · 24 мин", "Sampled events · 24 min")}
        </span>
      </header>
      <ResponsiveContainer width="100%" height={185}>
        <AreaChart
          data={bins}
          margin={{ top: 8, right: 25, bottom: 0, left: -20 }}
        >
          <defs>
            <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#52d7ae" stopOpacity=".4" />
              <stop offset="100%" stopColor="#52d7ae" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="time"
            axisLine={false}
            tickLine={false}
            interval={5}
            fontSize={11}
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            allowDecimals={false}
            fontSize={11}
          />
          <CartesianGrid
            vertical={false}
            stroke="var(--line)"
            strokeDasharray="3 4"
          />
          <Tooltip
            contentStyle={{
              background: "var(--panel)",
              borderColor: "var(--line)",
            }}
          />
          <Area
            type="linear"
            dataKey="events"
            name={t("События", "Events")}
            stroke="#52d7ae"
            fill="url(#fill)"
            strokeWidth={2}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </section>
  );
}
export function Agents({ tasks, events, select, t, data }: Props) {
  const codex = [
    ...new Set(
      events.filter((e) => e.source === "codex").map((e) => e.agent_id),
    ),
  ];
  return (
    <div className="tiles">
      {codex.map((id) => {
        const es = events.filter((e) => e.agent_id === id),
          ev = es[0];
        return (
          <section className="card pad" key={id}>
            <b>{id}</b>
            <small>
              OpenAI · {ev.project_id} · {ev.session_id || "UNKNOWN"}
            </small>
            <h3>
              {Date.now() / 1000 - ev.timestamp > 120 ? "STALE" : ev.event_type}
            </h3>
            <span>
              {clock(ev.timestamp)} · {ev.sanitized_payload.tool} ·{" "}
              {t("Модель", "Model")} UNKNOWN
            </span>
          </section>
        );
      })}
      {tasks
        .filter((x) => x.source === "worker")
        .map((x) => {
          const es = events.filter(
            (e) => e.task_id === x.task_id && e.source !== "p100",
          );
          const start = x.history.findLast((h) => h[1] === "RUNNING")?.[0];
          const units = data.units.filter((u) => u.task === x.task_id);
          const cpu = units
            .filter((u) => typeof u.cpu === "number")
            .map((u) => u.cpu as number);
          const ram = units
            .filter((u) => typeof u.ram === "number")
            .map((u) => u.ram as number);
          return (
            <section
              className="card pad pointer"
              key={x.task_id}
              onClick={() => select(x.task_id)}
            >
              <div className="row">
                <b>
                  {x.owner} · {x.task_id.slice(0, 8)}
                </b>
                <Badge s={x.status} />
              </div>
              <p>{x.title}</p>
              <small>
                {x.project} / {x.model || "UNKNOWN"} · {x.session || "UNKNOWN"}
              </small>
              <small>
                {clock(start || 0)} → {clock(x.updated)} ·{" "}
                {duration(
                  x.status === "RUNNING" && start
                    ? Date.now() / 1000 - start
                    : x.execution_time,
                )}
              </small>
              <p>
                {es[0]?.event_type || "UNKNOWN"}{" "}
                {es[0]?.sanitized_payload.action ||
                  es[0]?.sanitized_payload.tool}{" "}
                {x.reason}
              </p>
              <small>
                {es.filter((v) => v.event_type === "TOOL_STARTED").length}{" "}
                {t("вызовов в ленте", "calls in feed")} · {x.changed.length}{" "}
                {t("файлов", "files")} · {x.tests.length}{" "}
                {t("проверок", "checks")}
              </small>
              <small>
                CPU ·{" "}
                {cpu.length
                  ? cpu.reduce((a, b) => a + b).toFixed(1) + "%"
                  : "UNKNOWN"}{" "}
                / RAM ·{" "}
                {ram.length
                  ? Math.round(ram.reduce((a, b) => a + b) / 1048576) + " MiB"
                  : "UNKNOWN"}
              </small>
            </section>
          );
        })}
      {!tasks.length && !codex.length && <Empty t={t} />}
    </div>
  );
}
export function Timeline({ tasks, t, select }: Props) {
  if (!tasks.length) return <Empty t={t} />;
  const now = Date.now() / 1000,
    min = Math.min(...tasks.map((x) => x.created)),
    max = Math.max(
      min + 1,
      ...tasks.map((x) =>
        finished(x) ? x.history.at(-1)?.[0] || x.updated : now,
      ),
    );
  return (
    <section className="card pad">
      <div className="row">
        <Clock3 size={16} />
        <b>
          {clock(min)} — {clock(max)}
        </b>
      </div>
      <div className="row wrap legend">
        {[
          "QUEUED",
          "WAITING_FOR_PROVIDER",
          "RUNNING",
          "REVIEW_PENDING",
          "APPROVED",
          "CHANGES_REQUESTED",
        ].map((x) => (
          <Badge key={x} s={x} />
        ))}
      </div>
      {tasks.map((x) => (
        <button
          key={x.task_id}
          className="lane"
          onClick={() => select(x.task_id)}
        >
          <b>
            {providerRoute(x).join(" → ")} · {x.task_id.slice(0, 6)}
          </b>
          <div>
            {segments(x, now).map((s, i) => (
              <span
                key={i}
                title={[
                  s.state,
                  x.attempts?.findLast(
                    ({ at, end }) => at <= s.start && (!end || end > s.start),
                  )?.provider,
                  duration(s.end - s.start),
                ]
                  .filter(Boolean)
                  .join(" · ")}
                className={color(s.state)}
                style={{
                  left: (100 * (s.start - min)) / (max - min) + "%",
                  width: (100 * (s.end - s.start)) / (max - min) + "%",
                }}
              />
            ))}
          </div>
        </button>
      ))}
    </section>
  );
}
export function Projects(
  props: React.ComponentProps<typeof ProjectCards> & {
    openTab: (id: string) => void;
  },
) {
  const { t, list, openTab, tasks } = props;
  const [mode, setMode] = useState(
    localStorage.projectLayout ||
      (props.data.projects.length > 6 ? "table" : "cards"),
  );
  const [expanded, expand] = useState("");
  const [only, filter] = useState(false);
  const [favorites, star] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.starredProjects || "[]"));
    } catch {
      return new Set();
    }
  });
  const items = list
    .filter((x) => !only || favorites.has(x.id))
    .sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
  const toggle = (id: string) => {
    const next = new Set(favorites);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    star(next);
    localStorage.starredProjects = JSON.stringify([...next]);
  };
  const groups = new Map<string, Project[]>();
  for (const item of items) {
    const key =
      mode === "groups"
        ? item.group || item.project_type || t("Без группы", "Ungrouped")
        : "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  }
  return (
    <>
      <div className="row wrap project-modes">
        {["table", "groups", "cards"].map((id, i) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() => {
              localStorage.projectLayout = id;
              setMode(id);
            }}
          >
            {
              [
                t("Таблица", "Table"),
                t("Группы", "Groups"),
                t("Карточки", "Cards"),
              ][i]
            }
          </button>
        ))}
        <button aria-pressed={only} onClick={() => filter(!only)}>
          <Star size={14} />
          {t("Избранное", "Favorites")}
        </button>
        <small>
          {items.length} / {list.length}
        </small>
      </div>
      {!items.length && (
        <small>
          {t("Нет избранных проектов в выборке", "No favorites in selection")}
        </small>
      )}
      {mode === "cards" ? (
        <ProjectCards
          {...props}
          list={items}
          favorite={favorites}
          toggle={toggle}
          openTab={openTab}
        />
      ) : (
        Array.from(groups, ([key, rows]) => (
          <section className="card project-grid" key={key}>
            {key && (
              <header>
                <b>
                  {key} · {rows.length}
                </b>
              </header>
            )}
            {rows.map((x) => {
              const counts = tasks.filter((y) => y.project === x.id);
              return (
                <div key={x.id}>
                  <div className="project-line">
                    <button
                      aria-pressed={favorites.has(x.id)}
                      aria-label={t("В избранное", "Favorite") + " " + x.name}
                      onClick={() => toggle(x.id)}
                    >
                      <Star size={15} />
                    </button>
                    <button
                      className="project-name"
                      title={x.root}
                      aria-expanded={expanded === x.id}
                      onClick={() => expand(expanded === x.id ? "" : x.id)}
                    >
                      <ChevronRight size={14} />
                      <b>{x.name}</b>
                    </button>
                    <small title={[x.stage, ...projectStack(x)].join(" · ")}>
                      {[x.stage, ...projectStack(x).slice(0, 3)].join(" · ")}
                    </small>
                    <small>{x.branch || "—"}</small>
                    <span>
                      {counts.filter((y) => y.status === "RUNNING").length}{" "}
                      {t("в работе", "running")} · {counts.length}{" "}
                      {t("всего", "total")}
                    </span>
                    <button
                      title={t("Репозитории", "Repositories")}
                      onClick={() => props.openRepositories?.(x.id)}
                    >
                      <GitBranch size={16} />
                    </button>
                    <button
                      title={t("Доска в новой вкладке", "Board in new tab")}
                      onClick={() => openTab(x.id)}
                    >
                      <PanelsTopLeft size={16} />
                    </button>
                  </div>
                  {expanded === x.id && <ProjectCards {...props} list={[x]} />}
                </div>
              );
            })}
          </section>
        ))
      )}
    </>
  );
}

function projectStack(project: Project) {
  return [
    ...new Set([
      ...(project.technology_stack || []),
      ...(project.evidence?.stack.map((item) => item.name) || []),
    ]),
  ];
}

function cloudProviders(project: Project) {
  if (!project.allowed || project.archived) return [];
  return (project.providers ?? ["kimi"]).filter(
    (id) => id === "codex" || (id === "kimi" && project.kimi_enabled !== false),
  );
}

function projectAccess(project: Project, t: T) {
  const providers = cloudProviders(project).map((provider) =>
    provider === "codex" ? "Codex" : "Kimi",
  );
  const cloud = providers.join(" + ");
  switch (project.cloud_reason) {
    case "REGISTERED_DEFAULT":
      return (
        t("Облачный допуск по умолчанию", "Default cloud access") +
        (cloud ? " · " + cloud : "")
      );
    case "PROFILE_RESTRICTED":
      return (
        t(
          "Облачный допуск ограничен профилем",
          "Cloud access restricted by profile",
        ) + (cloud ? " · " + cloud : "")
      );
    case "ARCHIVED":
      return t("Проект в архиве", "Project is archived");
    case "DENIED":
      return t("Облачный доступ отключён", "Cloud access denied");
    case "UNAVAILABLE":
      return t(
        "Требуется доступный Git-корень",
        "An available Git repository is required",
      );
    default:
      return cloud || t("Нет облачного допуска", "No cloud access");
  }
}

function ProjectFacts({ project, t }: { project: Project; t: T }) {
  const evidence = project.evidence;
  const inProfile = project.technology_stack ?? [];
  const markedStack = (evidence?.stack ?? []).filter(
    (item) => !inProfile.includes(item.name),
  );
  const activity = project.last_activity
    ? new Intl.DateTimeFormat(t("ru-RU", "en-US"), {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(project.last_activity * 1000)
    : t("Событий пока нет", "No recorded events");
  return (
    <dl className="project-facts">
      {inProfile.length > 0 && (
        <>
          <dt>{t("Стек в профиле", "Profile stack")}</dt>
          <dd>{inProfile.join(" · ")}</dd>
        </>
      )}
      {!project.vehicledemo && (
        <>
          <dt>{t("Маркеры стека", "Stack markers")}</dt>
          <dd className="project-fact-values">
            {markedStack.length > 0
              ? markedStack.map(({ name, markers }) => (
                  <span key={name} title={markers.join(", ")}>
                    {name}
                  </span>
                ))
              : evidence?.status === "ok"
                ? t("Дополнительных маркеров нет", "No additional markers")
                : t("Нет данных", "Unavailable")}
          </dd>
          {evidence?.components.length ? (
            <>
              <dt>{t("Компоненты", "Components")}</dt>
              <dd className="project-fact-values">
                {evidence.components.map((name) => (
                  <code key={name}>{name}/</code>
                ))}
              </dd>
            </>
          ) : null}
          <dt>{t("Документы в корне", "Root documents")}</dt>
          <dd className="project-fact-values">
            {evidence?.documents.length
              ? evidence.documents.map((name) => <code key={name}>{name}</code>)
              : evidence?.status === "ok"
                ? t("Известных файлов нет", "No known files")
                : t("Нет данных", "Unavailable")}
          </dd>
        </>
      )}
      <dt>{t("Профиль", "Profile")}</dt>
      <dd>
        {project.profile_version
          ? (project.project_type ?? "generic") +
            " · v" +
            project.profile_version
          : t(
              "Типовой, без настроек проекта",
              "Template with no project overrides",
            )}
        {project.milestones.length > 0 &&
          " · " + t("Этапы", "Milestones") + " " + project.milestones.length}
      </dd>
      <dt>{t("Активность", "Activity")}</dt>
      <dd>{activity}</dd>
      <dt>{t("Допуск", "Access")}</dt>
      <dd>
        {projectAccess(project, t)}
        {project.strata_allowed &&
          " · " + t("Strata читает локально", "Strata local read")}
      </dd>
      {project.test_configured !== undefined && (
        <>
          <dt>{t("Проверка", "Verification")}</dt>
          <dd>
            {project.test_configured
              ? t("Команда тестов задана", "Test command configured")
              : t(
                  "Для интеграции нужна команда тестов",
                  "Integration requires a test command",
                )}
          </dd>
        </>
      )}
    </dl>
  );
}

function ProjectCards({
  favorite,
  toggle,
  openTab,
  list,
  data,
  csrf,
  refresh,
  control,
  manage,
  t,
  tasks,
  openGame,
  openRepositories,
}: Props & {
  favorite?: Set<string>;
  toggle?: (id: string) => void;
  openTab?: (id: string) => void;
  list: Project[];
  csrf: string;
  refresh: () => Promise<void>;
  openGame?: () => void;
  openRepositories?: (pid: string) => void;
}) {
  return (
    <div className="tiles">
      {list.map((p) => {
        const q = tasks.filter((x) => x.project === p.id);
        const waiting = q.filter(awaitingDispatch).length;
        const unresolved = q.filter(
          (x) => x.status === "WAITING_FOR_PROVIDER" && replayBlocked(x),
        ).length;
        return (
          <section key={p.id} className="card pad">
            <div className="row">
              {toggle ? (
                <button
                  aria-label={t("В избранное", "Favorite") + " " + p.name}
                  aria-pressed={favorite?.has(p.id)}
                  onClick={() => toggle(p.id)}
                >
                  <Star size={15} />
                </button>
              ) : (
                <FolderGit2 size={18} />
              )}
              {openTab && (
                <button
                  title={t("Доска в новой вкладке", "Board in new tab")}
                  onClick={() => openTab(p.id)}
                >
                  <PanelsTopLeft size={16} />
                </button>
              )}
              <b>{p.name}</b>
              <span className="spacer" />
              {p.strata_allowed && <Badge s="STRATA" />}
              <Badge
                s={
                  p.archived
                    ? "ARCHIVED"
                    : cloudProviders(p).length
                      ? "CLOUD"
                      : p.strata_allowed
                        ? "LOCAL"
                        : "WATCH"
                }
              />
            </div>
            <p>{p.root}</p>
            <div className="row">
              <GitBranch size={15} />
              {p.branch} · {p.revision.slice(0, 9)}
            </div>
            <p>
              {p.stage} ·{" "}
              {
                q.filter((x) =>
                  ["APPLIED", "COMPLETED", "PROPOSAL_ACCEPTED"].includes(
                    x.status,
                  ),
                ).length
              }
              /{q.length} {t("задач выполнено", "tasks completed")}
            </p>
            <small>
              {
                q.filter((x) =>
                  ["RUNNING", "IN_PROGRESS", "APPLYING"].includes(x.status),
                ).length
              }{" "}
              {t("в работе", "running")}
              {waiting > 0 &&
                " · " + waiting + " " + t("ждут запуска", "waiting to start")}
              {unresolved > 0 &&
                " · " +
                  t("исход неизвестен", "outcome unknown") +
                  " · " +
                  unresolved}
              {p.safe && " · SAFE"}
            </small>
            {p.strata_reason && (
              <small>
                {p.strata_reason === "ARCHIVED"
                  ? t("Strata · архив", "Strata · archived")
                  : p.strata_reason === "INCOMPLETE_GIT"
                    ? t(
                        "Strata · неполный Git-каталог, проверьте HEAD и objects",
                        "Strata · incomplete Git directory, check HEAD and objects",
                      )
                    : p.strata_reason === "HEAD_UNAVAILABLE"
                      ? t(
                          "Strata · ревизия HEAD недоступна, проверьте наличие коммита",
                          "Strata · HEAD unavailable, check for a commit",
                        )
                      : t(
                          "Strata · проверьте допуск, профиль и Git-корень",
                          "Strata · check grant, profile and Git root",
                        )}
              </small>
            )}
            {p.id === "vehicledemo" && p.map_status === "invalid" && (
              <small role="alert">
                {t("Недоступна привязка карты", "Map binding unavailable")}
              </small>
            )}
            {p.id === "vehicledemo" && p.vehicledemo && openGame && (
              <button onClick={openGame}>
                {t("Представления VEHICLEDEMO", "VEHICLEDEMO views")}
              </button>
            )}
            <ProjectFacts project={p} t={t} />
            {openRepositories && (
              <button type="button" onClick={() => openRepositories(p.id)}>
                <GitBranch size={15} />
                {t("Репозитории", "Repositories")}
              </button>
            )}
            <ProjectProfile
              project={p}
              data={data}
              csrf={csrf}
              refresh={refresh}
              t={t}
              manage={manage}
              control={control}
            />
            <details key={p.profile_version}>
              <summary>{t("Цели и этапы", "Goals and milestones")}</summary>
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  const f = new FormData(ev.currentTarget);
                  control("project", null, p.id, {
                    version: p.profile_version || 0,
                    description: f.get("description"),
                    goals: f.get("goals"),
                    stage: p.stage,
                    milestones: String(f.get("milestones"))
                      .split("\n")
                      .filter(Boolean),
                  });
                }}
              >
                {(["description", "goals", "milestones"] as const).map((k) => (
                  <label key={k}>
                    {k}
                    <textarea
                      name={k}
                      defaultValue={
                        k === "milestones" ? p.milestones.join("\n") : p[k]
                      }
                      disabled={!manage}
                    />
                  </label>
                ))}
                {manage && <button>{t("Сохранить", "Save")}</button>}
              </form>
            </details>
            {manage && (
              <button
                onClick={() =>
                  control("archive", !p.archived, p.id, {
                    version: p.profile_version || 0,
                  })
                }
              >
                {p.archived ? t("Вернуть", "Restore") : t("В архив", "Archive")}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
export function Detail({
  select,
  item: x,
  close,
  t,
  manage,
  control,
  csrf,
  refresh,
}: {
  item: Task;
  select: (id: string) => void;
  close: () => void;
  t: T;
  manage: boolean;
  control: Control;
  csrf: string;
  refresh: () => Promise<unknown>;
}) {
  const [offset, page] = useState(0);
  const { data: details } = useSnapshot<{
    task: string;
    criteria: string[];
    history: [number, string, string][];
    claims: Record<string, unknown>;
    diff: string;
    next: number | null;
    tests: { at: number; exit: number; revision: string }[];
    workspace: string;
    files: ResultFileList;
    p100_diagnostic?: {
      kind: "check" | "command";
      number: number;
      lines: number[];
      label: string;
    };
    inspections?: {
      at: number;
      end?: number | null;
      provider: string;
      selected: string[];
      skills_read: string[];
      prompt_skills: string[];
      files_read: string[];
      static_read: boolean;
    }[];
  }>(
    "review/" +
      x.task_id +
      "?" +
      new URLSearchParams({
        offset: String(offset),
        revision: x.result_revision || "",
      }),
    x.updated,
  );
  const planPending =
    x.phase === "plan" && x.status === "REVIEW_PENDING" && !!x.plan;
  const proposalOnly = Boolean(
    x.partial_snapshot ||
    x.omitted_links ||
    x.omitted_sensitive ||
    x.test_configured === false,
  );
  return (
    <div className="shade worker-inspector" onClick={close}>
      <aside className="drawer" onClick={(ev) => ev.stopPropagation()}>
        <header>
          <FileCode2 size={18} />
          <b>
            {x.project} / {x.task_id.slice(0, 8)}
          </b>
          <span className="spacer" />
          <button onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="pad">
          <TaskStage task={x} t={t} />
          <h3>{details?.task || x.title}</h3>
          {!planPending && x.summary && <p>{x.summary}</p>}
          {details?.files && x.result_revision && (
            <ResultFiles
              key={x.project + "/" + x.task_id + "/" + x.result_revision}
              files={details.files}
              task={x.task_id}
              project={x.project}
              revision={x.result_revision}
              manage={manage}
              t={t}
            />
          )}
          <TaskActions
            key={x.task_id}
            task={{
              id: x.task_id,
              phase: x.phase,
              status: x.status,
              updated: x.updated,
              revision: x.result_revision,
              plan: x.plan,
              project: x.project,
              operator_ack: x.operator_ack,
              reviewed: x.reviewed,
              tested: x.tested,
              testConfigured: x.test_configured,
              proposalOnly,
              advisory: x.advisory,
            }}
            csrf={csrf}
            manage={manage}
            refresh={refresh}
            t={t}
          />
          {details?.p100_diagnostic && (
            <section className="inspection-evidence">
              <strong>
                {t(
                  "Подсказка P100 · не проверено",
                  "P100 suggestion · unverified",
                )}
              </strong>
              <p>
                {details.p100_diagnostic.kind === "check"
                  ? t("Проверка", "Test")
                  : t("Команда", "Command")}{" "}
                #{details.p100_diagnostic.number} ·{" "}
                {details.p100_diagnostic.label} · {t("Строки", "Lines")}{" "}
                {details.p100_diagnostic.lines.join(", ")}
              </p>
            </section>
          )}
          {details?.inspections?.map((row) => (
            <details key={row.at} className="inspection-evidence">
              <summary>
                {row.provider} ·{" "}
                {row.static_read
                  ? t("Статический анализ", "Static analysis")
                  : t("Навыки", "Skills")}{" "}
                · {clock(row.at)}
              </summary>
              <small>
                {t("Выбраны", "Selected")} · {row.selected.join(", ") || "—"}
              </small>
              {row.static_read ? (
                <>
                  <small>
                    {t("Получены через read_skill", "Fetched via read_skill")} ·{" "}
                    {row.skills_read.join(", ") || "—"}
                  </small>
                  <small>
                    {t("Файлы выданы полностью", "Complete files served")} ·{" "}
                    {row.files_read.join(", ") || "—"}
                  </small>
                </>
              ) : (
                <small>
                  {t("Включены в запрос", "Included in prompt")} ·{" "}
                  {row.prompt_skills.join(", ") || "—"}
                </small>
              )}
              <small>
                {t("Ревизия", "Revision")} · {x.base_revision}
              </small>
              <small>
                {t(
                  "Передача материала не подтверждает его применение.",
                  "Delivery does not establish use.",
                )}
              </small>
            </details>
          ))}
          {!!x.related_reads?.length && (
            <details className="related-tasks">
              <summary>
                {t("Похожие задачи", "Similar tasks")} ·{" "}
                {x.related_reads.length}
              </summary>
              <small>
                {t(
                  "Поиск при запуске и в фоне. Задачи выполняются отдельно.",
                  "Matches at dispatch and in the background. Tasks run independently.",
                )}
              </small>
              {x.related_reads.map((r) => (
                <p key={r.task_id}>
                  <button onClick={() => select(r.task_id)}>
                    {r.task_id.slice(0, 8)} ·{" "}
                    {r.classification === "POSSIBLE_DUPLICATE"
                      ? t("Возможный повтор", "Possible duplicate")
                      : r.classification === "STALE_RESULT"
                        ? t("Другая версия", "Different revision")
                        : t("Похожая задача", "Similar task")}
                  </button>
                  <small>
                    {t("Совпадение слов", "Lexical overlap")}{" "}
                    {r.lexical.toFixed(2)} · {t("Косинус", "Cosine")}{" "}
                    {r.cosine?.toFixed(2) ?? "—"}
                    {r.source === "NPU"
                      ? t(" · пакет NPU", " · NPU batch")
                      : r.source === "CACHE"
                        ? t(" · кеш векторов", " · vector cache")
                        : r.source === "TEXT"
                          ? t(" · текст", " · text")
                          : null}
                  </small>
                  {r.differences.length > 0 && (
                    <small>
                      {t("Отличаются", "Differences")} ·{" "}
                      {r.differences.join(", ")}
                    </small>
                  )}
                </p>
              ))}
            </details>
          )}
          {x.origin_turn && (
            <small>
              {t("Поручение из чата Codex", "Codex chat assignment")} ·{" "}
              {x.origin_turn}
            </small>
          )}
          {x.folder_scope && (
            <p>
              {t("Изолированная копия", "Isolated copy")} ·{" "}
              <code>{x.folder_scope.join(", ")}</code>
            </p>
          )}
          {x.partial_snapshot && !(x.omitted_links || x.omitted_sensitive) && (
            <p>
              {t(
                "Неполный снимок. Интеграция отключена.",
                "Partial snapshot. Integration disabled.",
              )}
            </p>
          )}
          {!!(x.omitted_links || x.omitted_sensitive) && (
            <p role="note">
              {t(
                "Неполный снимок. Пропущено ссылок",
                "Partial snapshot. Skipped links",
              )}{" "}
              · {x.omitted_links || 0}
              {" · "}
              {t(
                "файлов с признаками секретов",
                "files flagged as sensitive",
              )}{" "}
              · {x.omitted_sensitive || 0}.{" "}
              {t(
                "Для одобрения и интеграции нужна новая задача с полным снимком.",
                "Approval and integration require a fresh task with a complete snapshot.",
              )}
            </p>
          )}
          {x.strata_route && x.strata_route !== "TASK_UNSUITABLE" && (
            <p>Strata · {strataStatus(x.strata_route, t)}</p>
          )}
          {x.routing_reason && x.status !== "FAILED" && (
            <p>
              {t("Маршрут", "Routing")} · {x.category} → {x.owner} ·{" "}
              {x.routing_reason} · {t("Профиль", "Profile")} v
              {x.profile_version} {x.module} {x.milestone}
            </p>
          )}
          <small>
            {x.mode} · {x.owner} · {x.kind} · {duration(x.execution_time)} ·{" "}
            {taskIssue(x.reason, t)}
          </small>
          {(x.rollback || x.pending_rollback) && (
            <p style={{ overflowWrap: "anywhere" }}>
              {x.rollback
                ? t("Коммит отката", "Rollback commit")
                : t("Ожидаемый коммит отката", "Expected rollback commit")}{" "}
              · <code>{x.rollback || x.pending_rollback}</code>
            </p>
          )}
          {x.delivery && (
            <p>
              {t("Последняя попытка", "Last attempt")} ·{" "}
              {x.attempts?.at(-1)?.provider ?? x.owner} ·{" "}
              {deliveryLabel(x.delivery, t)}
            </p>
          )}
          {x.kimi_diagnostic && (
            <p data-kimi-diagnostic>{diagnosticLabel(x.kimi_diagnostic, t)}</p>
          )}
          {x.attempts?.some((a) => a.attribution) && (
            <details>
              <summary>
                {t(
                  "Модели и токены последних попыток",
                  "Recent attempts and tokens",
                )}{" "}
                · {x.attempts.length}
              </summary>
              <ol style={{ overflowWrap: "anywhere" }}>
                {x.attempts.map((a, i) => (
                  <li key={i}>
                    <b>{a.provider}</b> ·{" "}
                    {a.delivery && deliveryLabel(a.delivery, t)}
                    {a.kimi_diagnostic && i !== x.attempts!.length - 1 && (
                      <div>{diagnosticLabel(a.kimi_diagnostic, t)}</div>
                    )}
                    <div>
                      <small>{attemptMeter(a, t)}</small>
                    </div>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {replayBlocked(x) && (
            <p role="status" className="center-note">
              {replayWarning(t)}
            </p>
          )}
          {manage && (
            <div className="row wrap tools">
              {["QUEUED", "RUNNING", "WAITING_FOR_PROVIDER"].includes(
                x.status,
              ) && (
                <button
                  onClick={() =>
                    confirm(t("Отменить задачу?", "Cancel task?")) &&
                    control("cancel", null, x.task_id)
                  }
                >
                  {t("Отмена", "Cancel")}
                </button>
              )}
              {x.status === "QUEUED" &&
                [-1, 1].map((n) => (
                  <button
                    key={n}
                    onClick={() =>
                      control("priority", x.priority + n, x.task_id)
                    }
                  >
                    {t("Приоритет", "Priority")} {x.priority + n}
                  </button>
                ))}
              {["FAILED", "CANCELLED"].includes(x.status) &&
                !x.retry &&
                !replayBlocked(x) && (
                  <button onClick={() => control("retry", null, x.task_id)}>
                    {t("Повторить", "Retry")}
                  </button>
                )}
            </div>
          )}
          {details && (
            <>
              <h4>{t("Критерии приёмки", "Acceptance criteria")}</h4>
              {details.criteria.map((s: string, i: number) => (
                <p key={i}>• {s}</p>
              ))}
              {x.phase === "task" && (
                <>
                  <h4>
                    {t("Результат проверки", "Review gate")} · {x.iterations}
                  </h4>
                  {Object.entries({
                    Base: x.base_revision,
                    Result: x.result_revision,
                    Reviewed: x.reviewed,
                    Approved: x.approval,
                    Commit: x.commit,
                    Workspace: details.workspace,
                  }).map(([k, v]) => (
                    <small key={k}>
                      {k} · {String(v || "—")}
                    </small>
                  ))}
                  <h4>
                    Git diff · {x.artifacts} {t("артефактов", "artifacts")}
                  </h4>
                  <pre>{details.diff || "—"}</pre>
                  <div className="row">
                    <button
                      disabled={!offset}
                      onClick={() => page(offset - 1000)}
                    >
                      <ArrowLeft size={14} />
                    </button>
                    <button
                      disabled={details.next === null}
                      onClick={() => page(details.next ?? offset)}
                    >
                      <ArrowRight size={14} />
                    </button>
                  </div>
                  <h4>{t("Независимые проверки", "Independent checks")}</h4>
                  {details.tests.map((v, i) => (
                    <p key={i}>
                      {clock(v.at)} · exit {v.exit} · {v.revision.slice(0, 12)}
                    </p>
                  ))}
                </>
              )}
              <details>
                <summary>
                  {t(
                    "Отчёт исполнителя · заявления не проверены",
                    "Worker report · unverified claims",
                  )}
                </summary>
                {Object.entries(details.claims).map(([k, v]) => (
                  <p key={k}>
                    {k} · {String(v)}
                  </p>
                ))}
              </details>
              <h4>{t("История решений", "Decision history")}</h4>
              {details.history.map(
                ([at, state, note]: [number, string, string], i: number) => (
                  <p key={i}>
                    {clock(at)} · {state}{" "}
                    {state === "FAILED" ? taskIssue(note, t) : note}
                  </p>
                ),
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

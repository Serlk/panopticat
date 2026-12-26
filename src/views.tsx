import { ProjectProfile } from "./Profiles";
import { useEffect, useState } from "react";
import {
  ChevronRight,
  Clock3,
  FolderGit2,
  ShieldCheck,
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
import { segments } from "./segments";
import type { Task } from "./types";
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
export function TaskTable({ tasks, t, select, data }: Props) {
  return (
    <section className="card">
      <header>
        <b>{t("Задачи", "Tasks")}</b>
        <em>{tasks.length}</em>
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
              <tr key={x.task_id} onClick={() => select(x.task_id)}>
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
                  {x.owner}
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
              <strong>{x.event_type.replaceAll("_", " ")}</strong>
              <small>
                {x.project_id || "—"} · {x.agent_id}{" "}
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
          const es = events.filter((e) => e.task_id === x.task_id);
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
                {x.project} /{" "}
                {x.owner === "kimi" ? x.model : "OpenAI · UNKNOWN"} ·{" "}
                {x.session || "UNKNOWN"}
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
                {es[0]?.event_type || "UNKNOWN"} {es[0]?.sanitized_payload.tool}{" "}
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
            {x.source === "worker" && x.reason && x.owner === "codex"
              ? "kimi → "
              : ""}
            {x.owner} · {x.task_id.slice(0, 6)}
          </b>
          <div>
            {segments(x, now).map((s, i) => (
              <span
                key={i}
                title={s.state + " · " + duration(s.end - s.start)}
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
export function Projects({
  list,
  data,
  csrf,
  refresh,
  control,
  manage,
  t,
  tasks,
  openGame,
}: Props & {
  list: Project[];
  csrf: string;
  refresh: () => Promise<void>;
  openGame?: () => void;
}) {
  return (
    <div className="tiles">
      {list.map((p) => {
        const q = tasks.filter((x) => x.project === p.id);
        return (
          <section key={p.id} className="card pad">
            <div className="row">
              <FolderGit2 size={18} />
              <b>{p.name}</b>
              <span className="spacer" />
              <Badge
                s={
                  !p.allowed
                    ? "WATCH"
                    : p.kimi_enabled === false
                      ? "CODEX"
                      : "KIMI"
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
                q.filter((x) => ["APPLIED", "COMPLETED"].includes(x.status))
                  .length
              }
              /{q.length} {t("задач выполнено", "tasks completed")}
            </p>
            <small>
              {!p.allowed
                ? t("Наблюдение", "Observation only")
                : p.kimi_enabled === false
                  ? t("Kimi отключена в профиле", "Kimi disabled in profile")
                  : p.safe
                    ? "SAFE"
                    : t("Kimi разрешена", "Kimi enabled")}{" "}
              · {q.filter((x) => x.status === "RUNNING").length}{" "}
              {t("в работе", "running")}
            </small>
            {p.id === "locomote" && p.map_status === "invalid" && (
              <small role="alert">
                {t("Недоступна привязка карты", "Map binding unavailable")}
              </small>
            )}
            {p.id === "locomote" && p.locomote && openGame && (
              <button onClick={openGame}>
                {t("Представления LOCOMOTE", "LOCOMOTE views")}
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
  item: x,
  close,
  t,
  manage,
  control,
}: {
  item: Task;
  close: () => void;
  t: T;
  manage: boolean;
  control: Control;
}) {
  const [details, set] = useState<any>(),
    [offset, page] = useState(0);
  useEffect(() => {
    let alive = true;
    api("review/" + x.task_id + "?offset=" + offset)
      .then((v) => alive && set(v))
      .catch(() => alive && set(null));
    return () => {
      alive = false;
    };
  }, [x.task_id, offset, x.updated]);
  return (
    <div className="shade" onClick={close}>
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
          <Badge s={x.status} />
          <h3>{details?.task || x.title}</h3>
          <p>{x.summary}</p>
          {x.routing_reason && (
            <p>
              {t("Маршрут", "Routing")} · {x.category} → {x.owner} ·{" "}
              {x.routing_reason} · {t("Профиль", "Profile")} v
              {x.profile_version} {x.module} {x.milestone}
            </p>
          )}
          <small>
            {x.mode} · {x.owner} · {x.kind} · {duration(x.execution_time)} ·{" "}
            {x.reason}
          </small>
          {manage && (
            <div className="row wrap tools">
              {["QUEUED", "RUNNING"].includes(x.status) && (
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
              {["FAILED", "CANCELLED"].includes(x.status) && !x.retry && (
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
              <p>
                <ShieldCheck size={16} />{" "}
                {t(
                  "Одобрение и интеграция доступны только в Codex. Подтверждение SAFE выполняется в терминале.",
                  "Approval and integration require Codex. Confirm SAFE in your terminal.",
                )}
              </p>
              <h4>
                Git diff · {x.artifacts} {t("артефактов", "artifacts")}
              </h4>
              {Object.entries(details.files as Record<string, string[]>).map(
                ([k, v]) =>
                  v.length ? (
                    <small key={k}>
                      {k} · {v.join(", ")}
                    </small>
                  ) : null,
              )}
              <pre>{details.diff || "—"}</pre>
              <div className="row">
                <button disabled={!offset} onClick={() => page(offset - 1000)}>
                  <ArrowLeft size={14} />
                </button>
                <button
                  disabled={details.next === null}
                  onClick={() => page(details.next)}
                >
                  <ArrowRight size={14} />
                </button>
              </div>
              <h4>{t("Независимые проверки", "Independent checks")}</h4>
              {details.tests.map((v: any, i: number) => (
                <p key={i}>
                  {clock(v.at)} · exit {v.exit} · {v.revision.slice(0, 12)}
                </p>
              ))}
              <details>
                <summary>
                  {t("Отчёт Kimi · не проверен", "Kimi report · unverified")}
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
                    {clock(at)} · {state} {note}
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

import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { api, type T } from "./api";
import { useSnapshot } from "./centerApi";
import {
  historySegments,
  series,
  settingsIssue,
  visibleMemoryRows,
  type HistoryPoint,
  type MemoryRow,
  type MemorySnapshot,
  type Metrics,
  type Range,
  type Settings,
} from "./codexMemoryModel";
import "./codexMemory.css";

const interval = 30_000;

function number(value: number, t: T, maximumFractionDigits = 1) {
  return value.toLocaleString(t("ru-RU", "en-US"), { maximumFractionDigits });
}

function memory(kib: number | null, t: T) {
  if (kib === null) return "—";
  if (kib === 0) return `0 ${t("МиБ", "MiB")}`;
  if (kib < 1024) return `${number(kib, t)} ${t("КиБ", "KiB")}`;
  return kib >= 1024 ** 2
    ? `${number(kib / 1024 ** 2, t, 2)} ${t("ГиБ", "GiB")}`
    : `${number(kib / 1024, t)} ${t("МиБ", "MiB")}`;
}

function timestamp(at: number | null, t: T) {
  return at === null
    ? "—"
    : new Date(at * 1000).toLocaleString(t("ru-RU", "en-GB"));
}

function uptime(seconds: number | null, t: T) {
  if (seconds === null) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours > 0) return `${hours} ${t("ч", "h")} ${minutes} ${t("мин", "m")}`;
  if (minutes > 0) return `${minutes} ${t("мин", "m")}`;
  return `${Math.floor(seconds)} ${t("с", "s")}`;
}

function trend(value: number | null, t: T) {
  if (value === null) return "—";
  return `${value > 0 ? "+" : ""}${number(value, t)} ${t("МиБ/ч", "MiB/h")}`;
}

function alertText(code: string, t: T, consumer?: string) {
  switch (code) {
    case "high":
      return t("Высокий PSS клиента", "High client PSS");
    case "critical":
      return t(
        "Высокий PSS клиента. После завершения работы сохраните состояние и перезапустите клиент.",
        "High client PSS. Save your state and restart the client after finishing your work.",
      );
    case "growth":
      return t(
        "Расход памяти растёт в простое. Проверьте динамику клиента.",
        "Memory use is growing while idle. Review the client’s history.",
      );
    case "children":
      return [
        t("Высокий расход у потомков", "High child process usage"),
        consumer,
      ]
        .filter(Boolean)
        .join(" · ");
    default:
      return code;
  }
}

function Metric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: ReactNode;
}) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </dd>
    </div>
  );
}

function SystemMetrics({ data, t }: { data: MemorySnapshot; t: T }) {
  const system = data.system;
  const percent = (value: number | null) =>
    value === null ? "—" : `${number(value, t, 2)}%`;
  return (
    <dl
      className="codex-memory-metrics"
      aria-label={t("Память системы", "Host memory")}
    >
      <Metric
        label={t("Доступная RAM", "Available RAM")}
        value={memory(system.available, t)}
      />
      <Metric
        label={t("Свободный swap", "Free swap")}
        value={memory(system.swap_free, t)}
        detail={`${t("Всего", "Total")} ${memory(system.swap_total, t)}`}
      />
      <Metric
        label={t("Физический расход zram", "Physical zram usage")}
        value={memory(system.zram_used, t)}
        detail={`${t("Логическая ёмкость", "Logical capacity")} ${memory(system.zram_capacity, t)}`}
      />
      <Metric
        label={t("Давление памяти · PSI avg10", "Memory pressure · PSI avg10")}
        value={`some ${percent(system.psi_some)}`}
        detail={`full ${percent(system.psi_full)}`}
      />
      <Metric
        label={t("Срабатывания OOM", "OOM kills")}
        value={system.oom_delta === null ? "—" : number(system.oom_delta, t, 0)}
        detail={system.oom_scope}
      />
    </dl>
  );
}

function QueuePolicy({
  data,
  offline,
  t,
}: {
  data: MemorySnapshot;
  offline: boolean;
  t: T;
}) {
  const { policy, settings } = data;
  const restricted = policy.applied && policy.level > 0;
  const current =
    policy.level === 2
      ? t(
          "Тяжёлые запуски отложены. Новые вычислительные задания допускаются по одному.",
          "Heavy launches are deferred. New compute jobs are admitted one at a time.",
        )
      : t("Тяжёлые запуски отложены.", "Heavy launches are deferred.");
  const threshold =
    policy.level === 2 ? settings.release_mib : settings.recover_mib;
  return (
    <section
      className="codex-memory-policy"
      aria-label={t("Очередь Panopticat", "Panopticat queue")}
    >
      <div>
        <strong>{t("Очередь Panopticat", "Panopticat queue")}</strong>
        <span
          className={restricted && !offline ? "codex-memory-warn" : "muted"}
        >
          {offline
            ? t("Текущий режим неизвестен", "Current mode unknown")
            : !settings.guard
              ? policy.level > 0
                ? t(
                    "Мало памяти. Рекомендуется отложить тяжёлые задачи.",
                    "Low memory. Consider deferring heavy jobs.",
                  )
                : t("Режим наблюдения", "Observation mode")
              : restricted
                ? current
                : t(
                    "Дополнительных ограничений нет",
                    "No additional restrictions",
                  )}
        </span>
      </div>
      {policy.paused && (
        <p>{t("Очередь приостановлена вручную", "Queue manually paused")}</p>
      )}
      {!offline && !policy.paused && (
        <small>
          {t("Под ограничением памяти", "Subject to memory limits")} ·{" "}
          {number(policy.waiting, t, 0)}
        </small>
      )}
      {!offline && restricted && (
        <small>
          {t("Доступно", "Available")} {memory(data.system.available, t)} ·{" "}
          {t("Следующее снятие ограничения при", "Next restriction lifts at")}{" "}
          {memory(threshold * 1024, t)} {t("в течение", "for")}{" "}
          {number(settings.exit_s, t, 0)} {t("с", "s")}
          {policy.recover_since !== null && (
            <>
              {" "}
              · {t("С", "Since")} {timestamp(policy.recover_since, t)}
            </>
          )}
        </small>
      )}
      {!offline && policy.blocked.length > 0 && (
        <details>
          <summary>
            {t("Условия запуска заданий", "Job launch conditions")}
          </summary>
          <ul>
            {policy.blocked.map(({ project, task, reason }) => (
              <li key={task}>
                {project} · {task} ·{" "}
                {reason === "heavy"
                  ? t(
                      "Высокий расход RAM. Требуется",
                      "High RAM use. Requires",
                    ) +
                    " " +
                    memory(settings.recover_mib * 1024, t) +
                    " / " +
                    settings.exit_s +
                    t(" с", " s")
                  : t(
                      "Ожидает свободного слота или снятия ограничения параллелизма",
                      "Waiting for an idle slot or the concurrency limit to lift",
                    )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {data.stale && (
        <small>
          {t(
            "При устаревании замеров дополнительные ограничения по памяти снимаются.",
            "As measurements become stale, the service lifts additional memory restrictions.",
          )}
        </small>
      )}
    </section>
  );
}

const ranges: Range[] = ["hour", "day", "week"];

function HistoryChart({
  points,
  label,
  t,
}: {
  points: HistoryPoint[];
  label: string;
  t: T;
}) {
  const sorted = [...points].sort((a, b) => a.at - b.at);
  const first = sorted[0].at;
  const last = sorted[sorted.length - 1].at;
  const latest = sorted[sorted.length - 1];
  const metrics = {
    pss: t("PSS клиента", "Client PSS"),
    swap: "SwapPss",
    total: "PSS + SwapPss",
  };
  const tracks = series.map((key) => ({
    key,
    segments: historySegments(sorted, key),
  }));
  const maximum = tracks.reduce(
    (high, track) =>
      track.segments.reduce(
        (top, segment) =>
          segment.reduce((peak, point) => Math.max(peak, point.value), top),
        high,
      ),
    1,
  );
  const left = 96;
  const right = 744;
  const top = 20;
  const bottom = 158;
  const x = (at: number) =>
    first === last
      ? (left + right) / 2
      : left + ((at - first) / (last - first)) * (right - left);
  const y = (value: number) => bottom - (value / maximum) * (bottom - top);
  const events = sorted.filter(
    (point) => point.gap || point.ended || point.alerts.length,
  );
  const eventText = (point: HistoryPoint) =>
    [
      point.gap && t("Пропуск данных", "Data gap"),
      point.ended && t("Сессия завершена", "Session ended"),
      ...point.alerts.map((code) => alertText(code, t)),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <figure className="codex-memory-chart">
      <svg viewBox="0 0 760 177" role="img" aria-label={label}>
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction} className="codex-memory-gridline">
            <line
              x1={left}
              x2={right}
              y1={y(maximum * fraction)}
              y2={y(maximum * fraction)}
            />
            <text x={left - 8} y={y(maximum * fraction) + 4} textAnchor="end">
              {memory(maximum * fraction, t)}
            </text>
          </g>
        ))}
        {events.map((point, index) => (
          <line
            key={index}
            className={`codex-memory-marker ${point.ended ? "ended" : point.gap ? "gap" : "alert"}`}
            x1={x(point.at)}
            x2={x(point.at)}
            y1={top}
            y2={bottom}
          >
            <title>
              {timestamp(point.at, t)} · {eventText(point)}
            </title>
          </line>
        ))}
        {tracks.map(({ key, segments }) => (
          <g key={key} className={`codex-memory-series ${key}`}>
            {segments.map((segment, index) =>
              segment.length === 1 ? (
                <circle
                  key={index}
                  cx={x(segment[0].at)}
                  cy={y(segment[0].value)}
                  r={3}
                >
                  <title>
                    {timestamp(segment[0].at, t)} · {metrics[key]}{" "}
                    {memory(segment[0].value, t)}
                  </title>
                </circle>
              ) : (
                <polyline
                  key={index}
                  points={segment
                    .map(({ at, value }) => `${x(at)},${y(value)}`)
                    .join(" ")}
                />
              ),
            )}
          </g>
        ))}
      </svg>
      <div className="codex-memory-time-axis">
        <time>{timestamp(first, t)}</time>
        {last !== first && <time>{timestamp(last, t)}</time>}
      </div>
      <figcaption className="codex-memory-legend">
        {series.map((key) => (
          <span key={key} className={`codex-memory-series ${key}`}>
            <span className="codex-memory-swatch" />
            {metrics[key]}{" "}
            <strong>{memory(latest.gap ? null : latest[key], t)}</strong>
          </span>
        ))}
      </figcaption>
      {events.length > 0 && (
        <details className="codex-memory-events">
          <summary>
            {t("События на графике", "Chart events")} · {events.length}
          </summary>
          <ul>
            {events.map((point, index) => (
              <li key={index}>
                <time>{timestamp(point.at, t)}</time> · {eventText(point)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </figure>
  );
}

function History({ row, t }: { row: MemoryRow; t: T }) {
  const [range, setRange] = useState<Range>("hour");
  const history = useSnapshot<{ points: HistoryPoint[] }>(
    `codex-memory/history/${encodeURIComponent(row.id)}?range=${range}`,
    0,
    row.ended === null ? interval : 0,
  );
  const label = t("История памяти клиента", "Client memory history");
  const names = {
    hour: t("Час", "Hour"),
    day: t("Сутки", "Day"),
    week: t("Неделя", "Week"),
  };
  return (
    <section className="codex-memory-history">
      <div className="codex-memory-heading">
        <h4>{label}</h4>
        <div
          className="codex-memory-ranges"
          role="group"
          aria-label={t("Диапазон истории", "History range")}
        >
          {ranges.map((key) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === range}
              onClick={() => setRange(key)}
            >
              {names[key]}
            </button>
          ))}
        </div>
      </div>
      {history.error && (
        <div className="codex-memory-message" role="status">
          {history.error === "404"
            ? t("История сессии недоступна.", "Session history is unavailable.")
            : t("Не удалось обновить историю.", "Could not refresh history.")}
          <button type="button" onClick={history.refresh}>
            {t("Повторить", "Retry")}
          </button>
        </div>
      )}
      {history.data?.points.length ? (
        <HistoryChart points={history.data.points} t={t} label={label} />
      ) : (
        !history.error && (
          <p className="muted" role="status">
            {history.data
              ? t(
                  "В этом диапазоне нет замеров.",
                  "No measurements in this range.",
                )
              : t("Загрузка истории…", "Loading history…")}
          </p>
        )
      )}
    </section>
  );
}

function RowDetails({ row, t }: { row: MemoryRow; t: T }) {
  const childPss = row.children.pss;
  const metrics: [keyof Metrics, string][] = [
    ["pss", "PSS"],
    ["anon", t("Анонимная", "Anonymous")],
    ["file", t("Файловая", "File-backed")],
    ["swap", "SwapPss"],
    ["dirty", "Private_Dirty"],
  ];
  const groups = [
    { label: t("Клиент", "Client"), values: row.client },
    { label: t("Потомки", "Children"), values: row.children },
    { label: t("Дерево", "Tree"), values: row.tree },
  ];
  return (
    <div className="codex-memory-detail-grid">
      <div>
        <div className="codex-memory-table-scroll">
          <table className="codex-memory-data-table">
            <thead>
              <tr>
                <th scope="col">{t("Память", "Memory")}</th>
                {groups.map(({ label }) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map(([key, label]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  {groups.map(({ label, values }) => (
                    <td key={label}>{memory(values[key], t)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {row.session && (
          <small>
            {t("Сессия", "Session")} · {row.session}
          </small>
        )}
        {row.task && (
          <small>
            {t("Задание", "Task")} · {row.task}
          </small>
        )}
        {row.last_ok !== null && (
          <small>
            {t("Последний успешный замер", "Last successful measurement")} ·{" "}
            {timestamp(row.last_ok, t)}
          </small>
        )}
        {row.ended !== null && (
          <small>
            {t("Сессия завершена", "Session ended")} · {timestamp(row.ended, t)}
          </small>
        )}
        <h4>{t("Крупнейшие дочерние процессы", "Largest child processes")}</h4>
        {row.top.length ? (
          <ul className="codex-memory-processes">
            {row.top.map((process) => (
              <li key={process.pid}>
                <span>
                  {process.name} <small>PID {process.pid}</small>
                </span>
                <span>
                  <strong>{memory(process.pss, t)}</strong>
                  {process.pss !== null &&
                    childPss !== null &&
                    childPss > 0 && (
                      <small>
                        {number((process.pss / childPss) * 100, t)}%
                      </small>
                    )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <small>
            {t(
              "Нет данных о дочерних процессах.",
              "No child process measurements.",
            )}
          </small>
        )}
      </div>
      <History row={row} t={t} />
    </div>
  );
}

function Sessions({
  data,
  project,
  t,
}: {
  data: MemorySnapshot;
  project?: string;
  t: T;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const rows = visibleMemoryRows(data.rows, project);
  const instances = new Map<number, Set<string>>();
  const liveInstances = new Set(
    rows.filter((row) => row.ended === null).map((row) => row.process_id),
  );
  for (const row of rows) {
    const ids = instances.get(row.pid) ?? new Set<string>();
    ids.add(row.process_id);
    instances.set(row.pid, ids);
  }
  const states = {
    active: t("Активна", "Active"),
    idle: t("Простой", "Idle"),
    unknown: t("Неизвестно", "Unknown"),
  };
  return (
    <section className="codex-memory-sessions">
      <div className="codex-memory-heading">
        <h3>
          {t("Сессии Codex", "Codex sessions")}
          {project !== undefined && <> · {project}</>}
        </h3>
        <small>
          {t("PSS активных деревьев", "Total live tree PSS")} ·{" "}
          <strong>
            {memory(
              project === undefined
                ? data.total_pss
                : rows
                    .filter((row) => row.ended === null)
                    .reduce<number | null>(
                      (sum, row) =>
                        sum === null || row.tree.pss === null
                          ? null
                          : sum + row.tree.pss,
                      0,
                    ),
              t,
            )}
          </strong>
          {data.partial && <> · {t("Частичные данные", "Partial data")}</>}
        </small>
      </div>
      {rows.length ? (
        <div
          className="codex-memory-table-scroll"
          tabIndex={0}
          role="region"
          aria-label={t("Таблица сессий Codex", "Codex sessions table")}
        >
          <table className="codex-memory-data-table codex-memory-sessions-table">
            <thead>
              <tr>
                <th scope="col">{t("Процесс", "Process")}</th>
                <th scope="col">{t("Время работы", "Uptime")}</th>
                <th scope="col">{t("Активность", "Activity")}</th>
                <th scope="col">{t("PSS клиента", "Client PSS")}</th>
                <th scope="col">{t("PSS потомков", "Child PSS")}</th>
                <th scope="col" aria-sort="descending">
                  {t("PSS дерева", "Tree PSS")} ↓
                </th>
                <th scope="col">{t("SwapPss дерева", "Tree SwapPss")}</th>
                <th scope="col">{t("Тренд клиента", "Client trend")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const open = expanded === row.id;
                return (
                  <Fragment key={row.id}>
                    <tr className={open ? "codex-memory-row-open" : undefined}>
                      <th scope="row">
                        <button
                          className="codex-memory-row-toggle"
                          type="button"
                          aria-expanded={open}
                          onClick={() => setExpanded(open ? null : row.id)}
                        >
                          <ChevronRight size={14} aria-hidden="true" />
                          <span>
                            <strong>{row.project ?? `PID ${row.pid}`}</strong>
                            <small>
                              {[
                                row.project ? `PID ${row.pid}` : null,
                                row.tty,
                                (instances.get(row.pid)?.size ?? 0) > 1
                                  ? t("PID использован повторно", "PID reused")
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </small>
                          </span>
                        </button>
                      </th>
                      <td>{uptime(row.uptime, t)}</td>
                      <td>
                        {row.ended === null
                          ? states[row.activity]
                          : liveInstances.has(row.process_id)
                            ? t("Сменился контекст", "Context changed")
                            : t("Завершена", "Ended")}
                      </td>
                      <td>{memory(row.client.pss, t)}</td>
                      <td>{memory(row.children.pss, t)}</td>
                      <td>
                        <strong>{memory(row.tree.pss, t)}</strong>
                      </td>
                      <td>{memory(row.tree.swap, t)}</td>
                      <td>
                        <small>RAM {trend(row.trend_ram, t)}</small>
                        <small>PSS + SwapPss {trend(row.trend_total, t)}</small>
                      </td>
                    </tr>
                    {(row.error || row.alerts.length > 0) && (
                      <tr className="codex-memory-row-notes">
                        <td colSpan={8}>
                          {row.error && (
                            <small>
                              {t("Замер недоступен", "Measurement unavailable")}{" "}
                              · {row.error} ·{" "}
                              {t(
                                "Последний успешный замер",
                                "Last successful measurement",
                              )}{" "}
                              {timestamp(row.last_ok, t)}
                            </small>
                          )}
                          {row.alerts.map((code) => (
                            <small
                              key={code}
                              className={
                                code === "critical"
                                  ? "codex-memory-critical"
                                  : "codex-memory-warn"
                              }
                            >
                              {alertText(code, t, row.top[0]?.name)}
                            </small>
                          ))}
                        </td>
                      </tr>
                    )}
                    {open && (
                      <tr>
                        <td className="codex-memory-details" colSpan={8}>
                          <RowDetails row={row} t={t} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">
          {t("Нет сессий в сводке.", "No sessions in this snapshot.")}
        </p>
      )}
    </section>
  );
}

function SettingsForm({
  settings,
  csrf,
  refresh,
  t,
}: {
  settings: Settings;
  csrf: string;
  refresh: () => void;
  t: T;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const toggles = [
    ["enabled", t("Собирать замеры", "Collect measurements")],
    ["notify", t("Предупреждения", "Warnings")],
    [
      "guard",
      t(
        "Ограничивать новые запуски при нехватке памяти",
        "Restrict new launches when memory is low",
      ),
    ],
  ] as const;
  const alerts = [
    ["warn_mib", t("Высокий PSS (МиБ)", "High PSS (MiB)")],
    ["critical_mib", t("Критический PSS (МиБ)", "Critical PSS (MiB)")],
    ["growth_mib_h", t("Рост в простое (МиБ/ч)", "Idle growth (MiB/h)")],
  ] as const;
  const guard = [
    [
      "severe_mib",
      t("Ограничить параллелизм (МиБ)", "Limit concurrency (MiB)"),
    ],
    [
      "release_mib",
      t("Восстановить параллелизм (МиБ)", "Restore concurrency (MiB)"),
    ],
    ["low_mib", t("Отложить тяжёлые задачи (МиБ)", "Defer heavy jobs (MiB)")],
    [
      "recover_mib",
      t("Разрешить тяжёлые задачи (МиБ)", "Allow heavy jobs (MiB)"),
    ],
    ["enter_s", t("Выдержка перед ограничением (с)", "Restriction delay (s)")],
    ["exit_s", t("Выдержка перед снятием (с)", "Recovery delay (s)")],
  ] as const;
  const numericFields = [...alerts, ...guard];

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const next = { ...settings };
    for (const [key] of toggles) next[key] = values.has(key);
    for (const [key] of numericFields) next[key] = Number(values.get(key));
    const problem = settingsIssue(next);
    if (problem) {
      setMessage(
        problem === "alerts"
          ? t(
              "Критический PSS должен быть больше порога предупреждения.",
              "Critical PSS must exceed the warning threshold.",
            )
          : problem === "guard"
            ? t(
                "Порог восстановления параллелизма должен быть между порогами ограничения и отсрочки. Порог разрешения тяжёлых задач должен быть самым высоким.",
                "Concurrency recovery must fall between the concurrency limit and the heavy job delay thresholds. Heavy job recovery must be highest.",
              )
            : t(
                "Введите целые положительные значения.",
                "Enter positive whole numbers.",
              ),
      );
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      await api("codex-memory/settings", next, csrf);
      setMessage(t("Настройки сохранены.", "Settings saved."));
      refresh();
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === "404"
          ? t(
              "Настройки мониторинга недоступны.",
              "Monitoring settings are unavailable.",
            )
          : t("Не удалось сохранить настройки.", "Could not save settings."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="codex-memory-form"
      onSubmit={save}
      key={JSON.stringify(settings)}
    >
      <fieldset disabled={busy}>
        <legend>{t("Режим", "Mode")}</legend>
        {toggles.map(([key, label]) => (
          <label key={key}>
            <input type="checkbox" name={key} defaultChecked={settings[key]} />
            {label}
          </label>
        ))}
      </fieldset>
      {[
        {
          label: t("Пороги предупреждений", "Warning thresholds"),
          fields: alerts,
        },
        { label: t("Условия очереди", "Queue conditions"), fields: guard },
      ].map(({ label, fields }) => (
        <fieldset
          key={label}
          className="codex-memory-numeric-fields"
          disabled={busy}
        >
          <legend>{label}</legend>
          {fields.map(([key, name]) => (
            <label key={key}>
              {name}
              <input
                name={key}
                type="number"
                step={1}
                min={1}
                required
                defaultValue={settings[key]}
              />
            </label>
          ))}
        </fieldset>
      ))}
      <div className="codex-memory-form-actions">
        <button type="submit" disabled={busy}>
          {busy
            ? t("Сохранение…", "Saving…")
            : t("Сохранить настройки", "Save settings")}
        </button>
        {message && <small role="status">{message}</small>}
      </div>
    </form>
  );
}

export default function CodexMemory({
  t,
  manage,
  csrf,
  project,
}: {
  t: T;
  manage: boolean;
  csrf: string;
  project?: string;
}) {
  const snapshot = useSnapshot<MemorySnapshot>("codex-memory", 0, interval);
  const { data, error } = snapshot;
  const versionMismatch = data !== undefined && data.version !== 1;
  return (
    <section className="codex-memory">
      <div className="codex-memory-heading">
        <div>
          <h1>{t("Память Codex", "Codex memory")}</h1>
          {data && !versionMismatch && (
            <small>
              {t("Последний замер", "Last measurement")} ·{" "}
              {timestamp(data.at, t)}
            </small>
          )}
        </div>
        <button type="button" onClick={snapshot.refresh}>
          <RefreshCw size={15} aria-hidden="true" />
          {t("Обновить", "Refresh")}
        </button>
      </div>
      {(error || versionMismatch) && (
        <p className="codex-memory-message" role="status">
          {error === "404"
            ? t(
                "Мониторинг памяти недоступен на этом сервере.",
                "Memory monitoring is unavailable on this server.",
              )
            : versionMismatch
              ? t(
                  "Версия сводки памяти не поддерживается.",
                  "Unsupported memory snapshot version.",
                )
              : t(
                  "Не удалось обновить сводку памяти.",
                  "Could not refresh the memory snapshot.",
                )}
        </p>
      )}
      {!data && !error && (
        <p className="muted" role="status">
          {t("Загрузка сводки…", "Loading memory snapshot…")}
        </p>
      )}
      {data && !versionMismatch && (
        <>
          {(!data.settings.enabled || data.stale || data.error) && (
            <p className="codex-memory-message" role="status">
              {!data.settings.enabled
                ? t(
                    "Сбор замеров выключен.",
                    "Measurement collection is disabled.",
                  )
                : data.stale
                  ? t("Замеры устарели.", "Measurements are stale.")
                  : t(
                      "Часть замеров недоступна.",
                      "Some measurements are unavailable.",
                    )}
              {data.error && <> · {data.error}</>}
            </p>
          )}
          <SystemMetrics data={data} t={t} />
          <QueuePolicy data={data} offline={Boolean(error)} t={t} />
          <Sessions data={data} t={t} project={project} />
          {manage && !error && (
            <details className="codex-memory-settings">
              <summary>
                {t(
                  "Настройки мониторинга и очереди",
                  "Monitoring and queue settings",
                )}
              </summary>
              <SettingsForm
                settings={data.settings}
                t={t}
                csrf={csrf}
                refresh={snapshot.refresh}
              />
            </details>
          )}
        </>
      )}
    </section>
  );
}

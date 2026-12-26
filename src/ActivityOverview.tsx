import { useState } from "react";
import { FolderOpen, MessageSquare } from "lucide-react";
import type { Project, T } from "./api";
import type { Task } from "./types";
import { TaskStage } from "./TaskActions";
import "./activityOverview.css";

export default function ActivityOverview({
  tasks,
  projects,
  project,
  t,
  select,
  open,
}: {
  tasks: Task[];
  projects: Project[];
  project: string;
  t: T;
  select: (id: string) => void;
  open: (id: string, page: number) => void;
}) {
  const [limit, setLimit] = useState(5);
  const recent = new Map<
    string,
    { chat?: Task; work?: Task; count: number; at: number }
  >();
  const names = new Map(
    projects.filter((p) => project || !p.archived).map((p) => [p.id, p.name]),
  );
  for (const x of tasks) {
    if (x.retry || !names.has(x.project)) continue;
    const r = recent.get(x.project) ?? { count: 0, at: 0 };
    const chat = x.source === "codex";
    const field = chat ? "chat" : "work";
    const ongoing = (item: Task) =>
      ![
        "APPLIED",
        "COMPLETED",
        "PROPOSAL_ACCEPTED",
        "REJECTED",
        "CANCELLED",
        "FAILED",
      ].includes(item.status);
    const prev = r[field];
    if (!chat && ongoing(x)) r.count++;
    if (
      !prev ||
      (!chat && ongoing(prev) !== ongoing(x)
        ? ongoing(x)
        : x.updated > prev.updated)
    )
      r[field] = x;
    r.at = Math.max(r.at, x.updated);
    recent.set(x.project, r);
  }
  const rows = [...recent].sort((a, b) => b[1].at - a[1].at);
  const when = (x: Task) =>
    new Date(x.updated * 1000).toLocaleString(undefined, {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <section className="card activity-overview">
      <div className="row">
        <h3>{t("Работа по проектам", "Project activity")}</h3>
        <small>
          {t(
            "Текущая или последняя задача · активность чата отдельно",
            "Current or latest task · chat activity shown separately",
          )}
        </small>
      </div>
      {!rows.length && (
        <p>
          {t(
            "Нет данных об активности в этой выборке.",
            "No activity reported for this selection.",
          )}
        </p>
      )}
      {rows.slice(0, limit).map(([id, { chat, work, count }]) => (
        <div key={id} className="activity-project">
          <button onClick={() => open(id, 1)} title={names.get(id)}>
            <FolderOpen size={16} />
            <strong>{names.get(id)}</strong>
          </button>
          {work ? (
            <button onClick={() => select(work.task_id)} title={work.title}>
              <TaskStage task={work} t={t} />
              <strong>{work.title}</strong>
              <small>{when(work)}</small>
            </button>
          ) : (
            <small>{t("Нет отмеченных задач", "No reported tasks")}</small>
          )}
          {count > 1 ? (
            <button onClick={() => open(id, 4)}>
              {t("Открыто", "Open")} · {count}
            </button>
          ) : (
            <span />
          )}
          {chat ? (
            <button
              onClick={() => select(chat.task_id)}
              title={t(
                "Состояние последнего хода чата",
                "Latest chat turn status",
              )}
            >
              <MessageSquare size={14} />
              {chat.status === "RUNNING"
                ? t("Чат активен", "Active chat")
                : t("Чат", "Chat")}
              <small>{when(chat)}</small>
            </button>
          ) : (
            <small>{t("Нет данных чата", "No chat data")}</small>
          )}
        </div>
      ))}
      {rows.length > limit && (
        <button onClick={() => setLimit(limit + 10)}>
          {t("Ещё проекты", "More projects")} · {rows.length - limit}
        </button>
      )}
      {limit > 5 && (
        <button onClick={() => setLimit(5)}>{t("Свернуть", "Collapse")}</button>
      )}
    </section>
  );
}

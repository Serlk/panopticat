import type { ReactNode } from "react";
import type { T } from "./api";

export function dateTime(seconds: number | null | undefined) {
  return seconds ? new Date(seconds * 1000).toLocaleString() : "—";
}
export const shortRevision = (revision: string | null | undefined) =>
  revision ? revision.slice(0, 12) : "—";

export function rollbackFields(
  task: Pick<import("./types").Task, "rollback" | "pending_rollback">,
  t: T,
): [string, ReactNode][] {
  const oid = task.rollback || task.pending_rollback;
  if (!oid) return [];
  return [
    [
      task.rollback
        ? t("Коммит отката", "Rollback commit")
        : t("Ожидаемый коммит отката", "Expected rollback commit"),
      <code title={oid}>{shortRevision(oid)}</code>,
    ],
  ];
}

export function CenterMessage({
  pending,
  error,
  refresh,
  t,
}: {
  pending?: boolean;
  error?: string;
  refresh?: () => void;
  t: T;
}) {
  if (error)
    return (
      <div className="center-note row wrap" role="alert">
        {error === "404" || error === "501"
          ? t(
              "Модуль недоступен в текущей версии службы",
              "This module is unavailable in the current service",
            )
          : /^[A-Z_]{4,32}$/.test(error)
            ? error
            : t(
                "Запрос отклонён или служба недоступна",
                "Request refused or service unavailable",
              )}
        {refresh && (
          <button type="button" onClick={refresh}>
            {t("Повторить", "Retry")}
          </button>
        )}
      </div>
    );
  return pending ? (
    <p className="empty" role="status">
      {t("Загрузка…", "Loading…")}
    </p>
  ) : null;
}

export function CenterFields({ entries }: { entries: [string, ReactNode][] }) {
  return (
    <dl className="center-fields">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CenterPages({
  offset,
  next,
  back,
  advance,
  t,
}: {
  offset: number;
  next?: number | null;
  back: () => void;
  advance: (offset: number) => void;
  t: T;
}) {
  if (!offset && next == null) return null;
  return (
    <div className="row wrap center-actions">
      <button type="button" disabled={!offset} onClick={back}>
        {t("Предыдущая страница", "Previous page")}
      </button>
      <button
        type="button"
        disabled={next == null || next <= offset}
        onClick={() => {
          if (next != null && next > offset) advance(next);
        }}
      >
        {t("Следующая страница", "Next page")}
      </button>
    </div>
  );
}

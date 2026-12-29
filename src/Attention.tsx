import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleAlert, X } from "lucide-react";
import { Picker } from "./Picker";
import { taskIssue } from "./taskIssues";
import type { AttentionItem, AttentionKind } from "./attentionModel";
import { api, type T } from "./api";
import { useSnapshot } from "./centerApi";
import "./attention.css";

const categories = [
  "plan",
  "review",
  "integration",
  "blocked",
  "failed",
] as const;

const labels: Record<AttentionKind, [string, string]> = {
  plan: ["Планы", "Plans"],
  review: ["Ревью", "Reviews"],
  integration: ["Интеграция", "Integration"],
  blocked: ["Блокировки", "Blockers"],
  failed: ["Ошибки", "Failures"],
};

const descriptions: Record<AttentionItem["detail"], [string, string]> = {
  plan: ["Согласовать план", "Review the plan"],
  review: ["Проверить изменения", "Review the changes"],
  integration: ["Готово к интеграции", "Ready to integrate"],
  independent: [
    "Без замечаний · нужно независимое ревью",
    "No objections · independent review needed",
  ],
  partial: [
    "Для интеграции нужен полный снимок",
    "Integration requires a complete snapshot",
  ],
  tests_missing: ["Настроить команду тестов", "Configure a test command"],
  tests_failed: ["Последний тест завершился с ошибкой", "The last test failed"],
  provider: ["Ожидает исполнителя", "Waiting for a provider"],
  uncertain: [
    "Проверьте попытку · повтор заблокирован",
    "Check attempt · retry blocked",
  ],
  dependency: ["Проверить зависимость", "Check the dependency"],
  project_paused: ["Проект на паузе", "Project is paused"],
  queue_paused: ["Очередь на паузе", "Queue is paused"],
  blocked: ["Задача заблокирована", "Task is blocked"],
  changes_requested: ["Ожидает доработки", "Waiting for changes"],
  stale: ["Давно не было обновлений", "No recent updates"],
  failed: ["Запуск завершился с ошибкой", "Run failed"],
};

export function Attention({
  items,
  csrf,
  drafts,
  projects,
  project,
  locked,
  t,
  close,
  select,
}: {
  items: AttentionItem[];
  csrf: string;
  drafts: Record<string, number>;
  projects: Map<string, string>;
  project: string;
  locked: boolean;
  t: T;
  close: () => void;
  select: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [receipt, setReceipt] = useState<{ scope: string; text: string }>();
  const [scope, setScope] = useState(project);
  const [kind, setKind] = useState<AttentionKind | "">("");
  const projectId = scope && projects.has(scope) ? scope : "";
  const count = Object.entries(drafts).reduce(
    (n, [id, k]) => n + (!projectId || id === projectId ? k : 0),
    0,
  );
  const scoped = items.filter((x) => !projectId || x.project === projectId);
  const counts = new Map<AttentionKind, number>();
  for (const x of scoped) counts.set(x.kind, (counts.get(x.kind) ?? 0) + 1);
  const visible = kind ? scoped.filter((x) => x.kind === kind) : scoped;

  useLayoutEffect(() => {
    const box = dialog.current;
    box?.showModal();
    return () => box?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="attention-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.currentTarget === event.target) {
          const box = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < box.left ||
            event.clientX > box.right ||
            event.clientY < box.top ||
            event.clientY > box.bottom
          )
            close();
        }
      }}
    >
      <header className="attention-header">
        <CircleAlert size={20} />
        <h2 id={titleId}>{t("Требует внимания", "Needs attention")}</h2>
        <button
          type="button"
          className="attention-close"
          onClick={close}
          aria-label={t("Закрыть", "Close")}
        >
          <X size={18} />
        </button>
      </header>
      <div className="attention-filter">
        {!locked && (
          <Picker
            label={t("Проект для проверки", "Attention project")}
            options={[
              { value: "", label: t("Все проекты", "All projects") },
              ...Array.from(projects, ([value, label]) => ({ value, label })),
            ]}
            value={projectId}
            onChange={(value) => {
              setScope(value);
              setKind("");
            }}
            t={t}
          />
        )}
        <div
          className="attention-kinds"
          aria-label={t("Тип задачи", "Attention type")}
        >
          {(["", ...categories] as const).map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={kind === value}
              onClick={() => setKind(value)}
            >
              {value ? t(...labels[value]) : t("Все", "All")}
              {" · "}
              {value ? (counts.get(value) ?? 0) : scoped.length + count}
            </button>
          ))}
        </div>
      </div>
      <div className="attention-list">
        {csrf && !kind && receipt?.scope === projectId && (
          <p role="status" className="attention-receipt">
            {receipt.text}
          </p>
        )}
        {csrf && !kind && count > 0 && (
          <Handoffs
            key={projectId}
            project={projectId}
            csrf={csrf}
            projects={projects}
            count={count}
            report={(text) => setReceipt({ scope: projectId, text })}
            t={t}
          />
        )}
        {visible.length
          ? visible.map((item) => (
              <button
                type="button"
                className="attention-row"
                data-kind={item.kind}
                key={item.id}
                onClick={() => {
                  close();
                  select(item.id);
                }}
              >
                <span className="attention-row-body">
                  <strong>{item.title}</strong>
                  <small>
                    {projects.get(item.project) || item.project}
                    {" · "}
                    {t(...descriptions[item.detail])}
                  </small>
                  {item.reason && <small>{taskIssue(item.reason, t)}</small>}
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            ))
          : (!count || kind) && (
              <p className="attention-empty" role="status">
                <CheckCircle2 size={20} />
                {t(
                  "В этом списке пока нет задач.",
                  "No tasks match this view.",
                )}
              </p>
            )}
      </div>
    </dialog>
  );
}

type Note = {
  id: string;
  project: string;
  target: string;
  note?: string;
  expires: number;
  revision: string;
  origin: string;
  recipients: { destination: string; revision: string; turn: string }[];
};

function Handoffs({
  project,
  csrf,
  projects,
  count,
  report,
  t,
}: {
  project: string;
  csrf: string;
  projects: Map<string, string>;
  count: number;
  report: (text: string) => void;
  t: T;
}) {
  const { data, error, refresh } = useSnapshot<{ drafts: Note[] }>(
    "coordination/drafts",
    count,
  );
  const [busy, lock] = useState(false);
  const [finished, hide] = useState<string[]>([]);
  async function decide(id: string, destination?: string) {
    if (busy) return;
    lock(true);
    try {
      const response = await api<{ seq: number | null }>(
        "coordination/decision",
        { id, action: destination ? "send" : "reject", destination },
        csrf,
      );
      report(
        response.seq
          ? t("В почте получателя", "In recipient inbox") +
              " · #" +
              response.seq
          : t("Отправка отменена", "Delivery declined"),
      );
      hide((prev) => [...prev, id]);
    } catch {
      report(
        t(
          "Адресат или условия изменились. Сверьте черновик.",
          "Recipient or scope changed. Review the draft.",
        ),
      );
    } finally {
      lock(false);
      refresh();
    }
  }
  return (
    <section className="attention-handoffs">
      <div className="row wrap">
        <strong>
          {t("Передача между проектами", "Cross-project messages")}
        </strong>
        <button disabled={busy} onClick={refresh}>
          {t("Обновить", "Refresh")}
        </button>
      </div>
      {error ? (
        <p>
          {t("Не удалось проверить адресатов", "Could not check recipients")}
        </p>
      ) : !data ? (
        <small>{t("Проверка адресатов…", "Checking recipients…")}</small>
      ) : (
        data.drafts
          .filter(
            (x) =>
              (!project || x.project === project) && !finished.includes(x.id),
          )
          .map((x) => (
            <article key={x.id}>
              <strong>
                {projects.get(x.project) || x.project} →{" "}
                {projects.get(x.target) || x.target}
              </strong>
              <small>
                {x.project} · {x.revision.slice(0, 9)} · {x.origin} → {x.target}
              </small>
              <small>
                {t("Действует до", "Expires")}{" "}
                {new Date(x.expires * 1000).toLocaleTimeString()}
              </small>
              {x.note && <blockquote>{x.note}</blockquote>}
              {x.recipients.length ? (
                <small>
                  {t(
                    "Будет отправлен только этот текст. Выберите чат получателя.",
                    "Only this text will be sent. Choose a recipient chat.",
                  )}
                </small>
              ) : (
                <small>
                  {t(
                    "Нет подходящего чата или сменилась ревизия. Передача запрещена.",
                    "No eligible chat or revision changed. Delivery blocked.",
                  )}
                </small>
              )}
              <div className="row wrap">
                {x.recipients.map((r) => (
                  <button
                    key={r.destination}
                    disabled={busy}
                    onClick={() => decide(x.id, r.destination)}
                  >
                    {t("Передать", "Send")} · {r.turn} ·{" "}
                    {r.revision.slice(0, 9)}
                  </button>
                ))}
                <button disabled={busy} onClick={() => decide(x.id)}>
                  {t("Отклонить", "Reject")}
                </button>
              </div>
            </article>
          ))
      )}
    </section>
  );
}

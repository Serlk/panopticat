import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight, CheckCircle2, CircleAlert, X } from "lucide-react";
import { Picker } from "./Picker";
import { taskIssue } from "./taskIssues";
import type { AttentionItem, AttentionKind } from "./attentionModel";
import type { T } from "./api";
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
  projects,
  project,
  locked,
  t,
  close,
  select,
}: {
  items: AttentionItem[];
  projects: Map<string, string>;
  project: string;
  locked: boolean;
  t: T;
  close: () => void;
  select: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [scope, setScope] = useState(project);
  const [kind, setKind] = useState<AttentionKind | "">("");
  const projectId = scope && projects.has(scope) ? scope : "";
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
              {value ? (counts.get(value) ?? 0) : scoped.length}
            </button>
          ))}
        </div>
      </div>
      <div className="attention-list">
        {visible.length ? (
          visible.map((item) => (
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
        ) : (
          <p className="attention-empty" role="status">
            <CheckCircle2 size={20} />
            {t("В этом списке пока нет задач.", "No tasks match this view.")}
          </p>
        )}
      </div>
    </dialog>
  );
}

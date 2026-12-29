import { replayBlocked, type DeliveryStatus } from "./delivery";
import { useRef, useState } from "react";
import {
  CheckCircle2,
  ClipboardList,
  FlaskConical,
  MessageSquare,
} from "lucide-react";
import { api, color, type T } from "./api";
import type { ProviderResult } from "./providerModel";
import { taskIssue } from "./taskIssues";
import "./taskActions.css";

export type Readiness = {
  level: "controlled" | "independent" | "autopilot";
  allowed: boolean;
  tests: boolean;
  partial: boolean;
  proposal_only: boolean;
  links: number;
  sensitive: number;
  reason: string | null;
  head: string;
  policy_safe: boolean;
};

type Stage = DeliveryStatus & {
  reason?: string | null;
  rollback?: string | null;
  pending_rollback?: string | null;
  source?: string;
  status: string;
  phase?: string;
  advisory?: boolean;
};

export function taskStageLabel(task: Stage, t: T) {
  if (task.rollback) return t("Интеграция отменена", "Rolled back");
  if (task.pending_rollback)
    return task.status === "FAILED"
      ? t("Проверьте откат в Git", "Check rollback in Git")
      : t("Проверяется откат", "Checking rollback");
  if (task.source === "progress") {
    const labels: Record<string, string> = {
      planning: t("Планирование", "Planning"),
      implementation: t("Реализация", "Implementing"),
      testing: t("Тестирование", "Testing"),
      review: t("Ревью в чате", "Chat review"),
      blocked: t("Блокировка", "Blocked"),
      done: t("Готово", "Done"),
      cancelled: t("Отменено", "Cancelled"),
    };
    return labels[task.phase ?? ""] ?? null;
  }
  if (task.status === "WAITING_FOR_PROVIDER" && replayBlocked(task))
    return t("Исход запроса неизвестен", "Request outcome unknown");
  switch (task.status) {
    case "REVIEW_PENDING":
      if (task.phase === "plan")
        return t("Согласование плана", "Plan approval");
      if (task.phase === "task")
        return t("Проверка изменений", "Change review");
      return t("Ожидает проверки", "Awaiting review");
    case "RUNNING":
      if (task.phase === "plan") return t("Планирование", "Planning");
      if (task.phase === "task") return t("Реализация", "Implementing");
      if (task.advisory) return t("Фоновое ревью", "Background review");
      return null;
    case "PROPOSAL_ACCEPTED":
      return t("Предложение принято", "Proposal accepted");
    case "APPROVED":
      return t("Одобрено к интеграции", "Approved for integration");
    case "APPLIED":
      return t("Интегрировано", "Integrated");
    default:
      return null;
  }
}

export function TaskStage({ task, t }: { task: Stage; t: T }) {
  const label = taskStageLabel(task, t);
  return (
    <span
      className={"badge " + (task.rollback ? "gold" : color(task.status))}
      title={task.rollback ? "ROLLED_BACK" : task.status}
    >
      {label ?? task.status.replaceAll("_", " ")}
    </span>
  );
}

export function ReadinessNote({
  readiness,
  error,
  localAnalysis,
  t,
}: {
  readiness?: Readiness;
  error?: string;
  localAnalysis?: boolean;
  t: T;
}) {
  if (localAnalysis)
    return (
      <div className="task-workflow task-readiness">
        <b>{t("Локальный анализ", "Local analysis")}</b>
        <p>
          {t(
            "Strata получает задачу на чтение.",
            "Strata receives a read-only task.",
          )}
        </p>
      </div>
    );
  if (!readiness)
    return (
      <div className="task-workflow task-readiness" role="status">
        {error
          ? t(
              "Не удалось проверить готовность проекта. При запуске служба проверит допуски.",
              "Readiness check unavailable. The service will verify access at launch.",
            )
          : t("Проверка готовности проекта…", "Checking project readiness…")}
      </div>
    );
  const {
    level,
    allowed,
    tests,
    partial,
    proposal_only,
    links,
    sensitive,
    reason,
    policy_safe,
  } = readiness;
  const title =
    policy_safe || level === "controlled"
      ? t("Под моим контролем", "Under my control")
      : level === "independent"
        ? t("Самостоятельная разработка", "Independent development")
        : t("Автопилот", "Autopilot");
  return (
    <div className="task-workflow task-readiness" role="status">
      <b>{title}</b>
      {reason ? (
        <p>{taskIssue(reason, t)}</p>
      ) : !allowed ? (
        <p>
          {t(
            "Оформите допуск проекта к фоновому исполнению.",
            "Grant background execution access for this project.",
          )}
        </p>
      ) : partial || proposal_only || !tests ? (
        <p>
          {t(
            "Можно подготовить план и предложить изменения. Интеграция заблокирована.",
            "The worker can plan and propose changes. Integration is blocked.",
          )}{" "}
          {partial && (
            <>
              {t("Исключения из снимка", "Snapshot exclusions")} ·{" "}
              {t("ссылки", "links")} {links} ·{" "}
              {t("возможные секреты", "possible secrets")} {sensitive}.{" "}
            </>
          )}
          {!tests &&
            t(
              "Команда независимых тестов отсутствует.",
              "No independent test command is configured.",
            )}
        </p>
      ) : (
        <p>
          {policy_safe || level === "controlled"
            ? t(
                "Реализация начнётся после согласования плана.",
                "Implementation begins after plan approval.",
              )
            : t(
                "Агент планирует и реализует задачу. Ревью и тесты обязательны.",
                "The agent plans and implements the work. Review and tests are required.",
              )}
        </p>
      )}
    </div>
  );
}

type ReviewTask = Stage & {
  project: string;
  operator_ack?: string | null;
  id: string;
  updated: number;
  revision: string | null;
  plan?: string | null;
  reviewed?: string | null;
  tested?: string | null;
  testConfigured?: boolean;
  proposalOnly?: boolean;
};

type Action = "acknowledge" | "accept_plan" | "feedback" | "test";

export function TaskActions({
  task,
  csrf,
  manage,
  refresh,
  t,
}: {
  task: ReviewTask;
  csrf: string;
  manage: boolean;
  refresh: () => void | Promise<unknown>;
  t: T;
}) {
  const [notes, setNotes] = useState("");
  const [confirmVersion, setConfirmVersion] = useState<string>();
  const [busy, setBusy] = useState<Action>();
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const writing = useRef(false);
  const review = task.status === "REVIEW_PENDING" && !task.advisory;
  const planning = review && task.phase === "plan" && !!task.plan?.trim();
  const implementation = review && task.phase === "task";
  const revision = task.revision;
  const currentReview = !!revision && task.reviewed === revision;
  const passed = !!revision && task.tested === revision;
  const canAct =
    manage && !!csrf && !!revision && Number.isFinite(task.updated);
  const canTest = implementation && task.testConfigured && !task.proposalOnly;
  const pending = !!busy;
  const acknowledged = !!revision && task.operator_ack === revision;
  const version = [task.id, revision, task.updated].join("/");
  const confirming = task.proposalOnly && confirmVersion === version;
  const canAcknowledge =
    implementation && !notes.trim() && (!acknowledged || task.proposalOnly);

  async function submit(action: Action) {
    if (
      writing.current ||
      !canAct ||
      (action === "acknowledge" &&
        (!canAcknowledge || (task.proposalOnly && !confirming))) ||
      (action === "accept_plan" && !planning) ||
      (action === "feedback" &&
        (!(planning || implementation) || !notes.trim())) ||
      (action === "test" && !canTest)
    )
      return;

    writing.current = true;
    setBusy(action);
    setMessage(undefined);
    try {
      if (action === "acknowledge") {
        await api(
          "review/" + task.id + "/acknowledge",
          {
            project: task.project,
            expected_revision: revision,
            expected_updated: task.updated,
            proposal_only: Boolean(task.proposalOnly),
          },
          csrf,
        );
        setConfirmVersion(undefined);
        return;
      }
      const result = await api<ProviderResult>(
        "providers",
        {
          action,
          task_id: task.id,
          expected_revision: revision,
          expected_updated: task.updated,
          ...(action === "feedback" ? { notes: notes.trim() } : {}),
        },
        csrf,
      );
      if (!result.ok) throw new Error("409");
      if (action === "feedback") setNotes("");
      setMessage({
        text:
          action === "test"
            ? t("Проверки завершены", "Checks complete") +
              " · " +
              result.message
            : action === "accept_plan"
              ? t(
                  "План принят. Реализация поставлена в очередь.",
                  "Plan accepted. Implementation queued.",
                )
              : t(
                  "Замечания отправлены на доработку.",
                  "Feedback sent for revision.",
                ),
        error: false,
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setMessage({
        text:
          code === "409"
            ? t(
                "Задача изменилась или действие недоступно. Проверьте обновлённую карточку.",
                "The task changed or this action is unavailable. Check the refreshed card.",
              )
            : code === "403"
              ? t("Нужен управляющий доступ.", "Control access is required.")
              : t("Не удалось выполнить действие.", "The action failed."),
        error: true,
      });
    } finally {
      try {
        await refresh();
      } catch {
        // The enclosing view reports connection failures and will refresh via SSE.
      } finally {
        writing.current = false;
        setBusy(undefined);
      }
    }
  }

  if (task.status === "PROPOSAL_ACCEPTED")
    return (
      <section className="task-workflow" role="status">
        <h4>
          <CheckCircle2 size={16} />
          {t("Принято без замечаний", "Accepted without comments")}
        </h4>
        <p>
          {t(
            "Задача закрыта. Файлы остались в Panopticat. Проект не изменён.",
            "Task closed. Files remain in Panopticat. The project is unchanged.",
          )}
        </p>
      </section>
    );
  if (!planning && !implementation && !message) return null;

  return (
    <section
      className="task-workflow"
      aria-label={t("Следующий шаг", "Next step")}
    >
      {planning && (
        <>
          <h4>
            <ClipboardList size={16} />{" "}
            {t("План готов к согласованию", "Plan ready for approval")}
          </h4>
          <p className="task-plan">{task.plan}</p>
          <p>
            {t(
              "После согласования начнётся реализация в изолированной копии.",
              "Approval starts implementation in an isolated copy.",
            )}{" "}
            {task.proposalOnly &&
              t(
                "Результат останется предложением без интеграции.",
                "The result will remain a proposal without integration.",
              )}
          </p>
        </>
      )}
      {implementation && (
        <>
          <h4>
            <CheckCircle2 size={16} />{" "}
            {t("Изменения готовы к проверке", "Changes ready for review")}
          </h4>
          {acknowledged && (
            <p role="status">
              {t(
                "Вы отметили, что замечаний нет. Осталась независимая проверка.",
                "You have no objections. Independent review is still required.",
              )}
            </p>
          )}
          {!task.proposalOnly && (
            <div className="task-review-state">
              <span className={"badge " + (currentReview ? "green" : "")}>
                {currentReview
                  ? t("Версия просмотрена", "Revision inspected")
                  : t("Ожидает ревью", "Review pending")}
              </span>
              <span className={"badge " + (passed ? "green" : "")}>
                {passed
                  ? t("Проверки пройдены", "Checks passed")
                  : t(
                      "Нет успешных проверок этой версии",
                      "No successful checks for this revision",
                    )}
              </span>
            </div>
          )}
          <p>
            {task.proposalOnly
              ? t(
                  "Это предложение. Если замечаний нет, задачу можно закрыть. Файлы останутся в Panopticat без переноса в проект.",
                  "This is a proposal. Close the task if you have no comments. Files stay in Panopticat without changing the project.",
                )
              : acknowledged
                ? t(
                    "Для переноса нужны успешные тесты и одобрение независимого рецензента через CLI или MCP.",
                    "Integration requires passing checks and independent approval via CLI or MCP.",
                  )
                : t(
                    "«Всё ок» сохранит ваше мнение об этой версии. Для переноса нужны тесты и независимое ревью через CLI или MCP.",
                    "“Looks good” records your feedback on this revision. Integration requires tests and independent review via CLI or MCP.",
                  )}
          </p>
        </>
      )}
      {review && !canAct && (
        <p>
          {manage && csrf
            ? t(
                "Обновите карточку перед действием.",
                "Refresh the card before taking action.",
              )
            : t(
                "Для согласования и замечаний нужен управляющий доступ.",
                "Control access is required for approval and feedback.",
              )}
        </p>
      )}
      {canAct && (planning || implementation) && (
        <>
          <div className="row wrap">
            {planning && (
              <button
                type="button"
                className="accent"
                disabled={pending}
                onClick={() => void submit("accept_plan")}
              >
                <CheckCircle2 size={15} /> {t("Принять план", "Accept plan")}
              </button>
            )}
            {implementation &&
              (!acknowledged || task.proposalOnly) &&
              (confirming ? (
                <>
                  <p>
                    {t(
                      "Закрыть задачу без интеграции? После этого отправить её на доработку будет нельзя.",
                      "Close without integration? You won’t be able to request further changes on this task.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="accent"
                    disabled={pending || !canAcknowledge}
                    onClick={() => void submit("acknowledge")}
                  >
                    {t("Принять предложение", "Accept proposal")}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setConfirmVersion(undefined)}
                  >
                    {t("Отмена", "Cancel")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="accent"
                  disabled={pending || !canAcknowledge}
                  onClick={() =>
                    task.proposalOnly
                      ? setConfirmVersion(version)
                      : void submit("acknowledge")
                  }
                >
                  <CheckCircle2 size={15} />
                  {t("Всё ок", "Looks good")}
                </button>
              ))}
            {canTest && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void submit("test")}
              >
                <FlaskConical size={15} />{" "}
                {busy === "test"
                  ? t("Проверяем…", "Running checks…")
                  : t("Запустить тесты", "Run tests")}
              </button>
            )}
          </div>
          <label className="task-feedback">
            {t("Замечания к задаче", "Task feedback")}
            <textarea
              maxLength={4096}
              rows={2}
              value={notes}
              onChange={(event) => {
                setConfirmVersion(undefined);
                setNotes(event.target.value);
              }}
              disabled={pending}
            />
          </label>
          <div className="row wrap">
            <button
              type="button"
              disabled={pending || !notes.trim()}
              onClick={() => void submit("feedback")}
            >
              <MessageSquare size={15} />{" "}
              {t("Передать замечания", "Send feedback")}
            </button>
          </div>
        </>
      )}
      {message && (
        <p role={message.error ? "alert" : "status"}>{message.text}</p>
      )}
    </section>
  );
}

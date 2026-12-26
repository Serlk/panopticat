import { strataStatus } from "./strataStatus";
import { useRef, useState } from "react";
import { X } from "lucide-react";
import { Picker, numbers, projectOptions } from "./Picker";
import { api, type Data, type T } from "./api";
import { useSnapshot, requestId } from "./centerApi";
import { CenterMessage } from "./centerParts";
import type { ProviderResult, ProvidersSnapshot } from "./providerModel";
import { ReadinessNote, type Readiness } from "./TaskActions";
import type { TaskDraft } from "./taskDrafts";
import "./centers.css";

const option = (value: string) => ({ value, label: value });

export default function TaskAdvanced({
  data,
  project: target,
  fixedProject,
  draft,
  update,
  changeProject,
  csrf,
  readiness,
  readinessError,
  pending,
  started,
  finished,
  t,
}: {
  data: Data;
  project: string;
  fixedProject?: string;
  draft: TaskDraft;
  update: (next: TaskDraft) => void;
  changeProject: (id: string) => void;
  csrf: string;
  readiness?: Readiness;
  readinessError?: string;
  pending: boolean;
  started: () => void;
  finished: (ok: boolean) => void;
  t: T;
}) {
  const change = data.events[0]?.event_id;
  const snapshot = useSnapshot<ProvidersSnapshot>("providers", change, 12_000);
  const idempotency = useRef<{ key: string; id: string } | undefined>(
    undefined,
  );
  const submitting = useRef(false);
  const [problem, setProblem] = useState("");
  const current = snapshot.data;
  if (!current)
    return (
      <CenterMessage
        t={t}
        pending={!snapshot.error}
        error={snapshot.error}
        refresh={snapshot.refresh}
      />
    );

  const eligible = data.projects.filter(
    (p) =>
      (p.allowed || p.strata_allowed) &&
      !p.archived &&
      (!fixedProject || p.id === fixedProject),
  );
  const controls = !pending && !!csrf && !snapshot.error;
  const {
    card: { title: task, criteria, priority },
    dependencies,
    provider,
    paths,
    localOnly,
    risk,
    kind,
  } = draft;
  const role = current.roles.includes(draft.role)
    ? draft.role
    : current.roles.includes("developer")
      ? "developer"
      : (current.roles[0] ?? "");
  const selectedProject = eligible.find((p) => p.id === target);
  const strata = current.providers.find((p) => p.id === "strata");
  const strataOnly =
    !!selectedProject?.strata_allowed && !selectedProject?.allowed;
  const isStrata = strataOnly || provider === "strata";
  const strataPermitted =
    selectedProject?.strata_allowed === true &&
    !selectedProject.strata_reason &&
    selectedProject.stage !== "PAUSED";
  const strataAvailableForDispatch =
    !!strata?.enabled &&
    !strata.paused &&
    !strata.draining &&
    !data.controls.paused &&
    !data.controls.force_codex &&
    !["PAUSED", "DISABLED", "DRAINING", "UNSUPPORTED"].includes(
      data.strata?.health ?? strata.health,
    );
  const strataDispatchReady =
    strataPermitted &&
    strataAvailableForDispatch &&
    strata.roles.includes("researcher") &&
    current.roles.includes("researcher");
  const selectedRole = isStrata ? "researcher" : role;
  const script = isStrata && kind === "script";
  const selectedKind = script
    ? "script"
    : kind === "script" || (isStrata && kind !== "research")
      ? "analyze"
      : kind;
  const scriptName = draft.scriptName.trim();
  const validName =
    !/(credential|secret|token)/i.test(scriptName) &&
    /^[A-Za-z][A-Za-z0-9_-]{0,62}\.(py|sh|ps1)$/.test(scriptName);
  const parsedCriteria = lines(criteria);
  const parsedPaths = lines(paths);
  const incompatible =
    !!draft.card.milestone || !["READY", "CREATED"].includes(draft.card.status);
  const valid =
    !incompatible &&
    !!selectedProject &&
    (isStrata
      ? strataDispatchReady &&
        risk === "normal" &&
        (script
          ? validName &&
            !dependencies.length &&
            parsedPaths.length <= 2 &&
            !parsedPaths.includes(".")
          : draft.complexity !== "large")
      : !readiness?.reason) &&
    Boolean(selectedRole && task.trim() && parsedCriteria.length) &&
    parsedCriteria.length <= 24 &&
    parsedPaths.length <= 64;
  return (
    <form
      className="center-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid || !controls || submitting.current) return;
        const body = {
          action: "submit",
          project: target,
          task: task.trim(),
          criteria: parsedCriteria,
          paths: parsedPaths,
          provider: isStrata ? "strata" : provider,
          role: selectedRole,
          kind: script ? "task" : selectedKind,
          ...(script ? { script_name: scriptName } : {}),
          complexity: script ? "small" : draft.complexity,
          risk,
          priority,
          local_only: isStrata || localOnly,
          depends_on: dependencies,
        };
        const key = JSON.stringify(body);
        if (idempotency.current?.key !== key)
          idempotency.current = { key, id: requestId() };
        submitting.current = true;
        setProblem("");
        started();
        void api<ProviderResult>(
          "providers",
          { ...body, request_id: idempotency.current.id },
          csrf,
        )
          .then((result) => {
            if (!result.ok) throw new Error("409");
            finished(true);
          })
          .catch((error: unknown) => {
            setProblem(
              error instanceof Error && error.message === "413"
                ? t(
                    "Запрос превышает лимит службы. Сократите требования, критерии или область работ.",
                    "The request exceeds the service limit. Shorten the requirements, criteria, or scope.",
                  )
                : t(
                    "Запуск отклонён. Проверьте проект, допуски и состояние очереди.",
                    "Launch refused. Check the project, access and queue state.",
                  ),
            );
            finished(false);
          })
          .finally(() => {
            submitting.current = false;
          });
      }}
    >
      <fieldset disabled={!controls}>
        {script ? (
          <div className="task-workflow task-readiness">
            <b>{t("Черновик скрипта · Strata", "Script draft · Strata")}</b>
            <p>
              {t(
                "Сначала согласуйте план. Затем проверьте один файл до 8 КиБ. Скрипт останется в карточке. Запуск и перенос в проект отключены.",
                "Accept the plan first, then review one file up to 8 KiB. It stays in the task. Execution and integration are disabled.",
              )}
            </p>
          </div>
        ) : (
          <ReadinessNote
            readiness={readiness}
            error={readinessError}
            localAnalysis={isStrata}
            t={t}
          />
        )}
        <div className="center-form-fields">
          <label>
            {t("Проект", "Project")}
            <Picker
              t={t}
              value={target}
              disabled={!controls || !!fixedProject}
              onChange={changeProject}
              options={[
                {
                  value: "",
                  label: t("Выбрать проект", "Select project"),
                  disabled: true,
                },
                ...projectOptions(eligible),
              ]}
            />
          </label>
          <label>
            {t("Роль", "Role")}
            <Picker
              t={t}
              value={selectedRole}
              disabled={!controls || isStrata}
              onChange={(role) =>
                update({
                  ...draft,
                  role,
                  provider: "auto",
                  card: { ...draft.card, owner: "auto" },
                })
              }
              options={current.roles.map(option)}
            />
          </label>
          <label>
            {t("Предпочтительный провайдер", "Preferred provider")}
            <Picker
              t={t}
              value={isStrata ? "strata" : provider}
              disabled={!controls || strataOnly}
              onChange={(provider) =>
                update({
                  ...draft,
                  provider,
                  kind: script && provider !== "strata" ? "analyze" : kind,
                  card: { ...draft.card, owner: provider },
                })
              }
              options={[
                { value: "auto", label: "AUTO" },
                ...current.providers
                  .filter((p) => p.id === "strata" || p.roles.includes(role))
                  .map((p) => ({
                    value: p.id,
                    label: p.name,
                    disabled: p.id === "strata" && !strataDispatchReady,
                  })),
              ]}
            />
          </label>
          <label>
            {t("Вид работы", "Work type")}
            <Picker
              t={t}
              value={selectedKind}
              disabled={!controls}
              onChange={(kind) => update({ ...draft, kind })}
              options={
                isStrata
                  ? [
                      option("analyze"),
                      option("research"),
                      {
                        value: "script",
                        label: t("Черновик скрипта", "Script draft"),
                      },
                    ]
                  : ["task", "analyze", "plan", "research"].map(option)
              }
            />
          </label>
          <label>
            {t("Приоритет", "Priority")}
            <Picker
              t={t}
              value={priority}
              disabled={!controls}
              onChange={(v) =>
                update({
                  ...draft,
                  card: { ...draft.card, priority: Number(v) },
                })
              }
              options={numbers(-5, 5)}
            />
          </label>
          <label>
            {t("Сложность", "Complexity")}
            <Picker
              t={t}
              value={script ? "small" : draft.complexity}
              disabled={!controls || script}
              onChange={(complexity) => update({ ...draft, complexity })}
              options={["small", "normal", "large"].map(option)}
            />
          </label>
          <label>
            {t("Риск", "Risk")}
            <Picker
              t={t}
              value={risk}
              disabled={!controls}
              onChange={(risk) => update({ ...draft, risk })}
              options={["normal", "critical"].map(option)}
            />
          </label>
        </div>
        {script && (
          <label>
            {t("Имя файла скрипта", "Script filename")}
            <input
              required
              maxLength={67}
              placeholder="example.py"
              value={draft.scriptName}
              onChange={(event) =>
                update({ ...draft, scriptName: event.target.value })
              }
            />
            <small>
              {t(
                "Латинское имя без каталога с расширением .py, .sh или .ps1. Область можно оставить пустой или указать до двух текстовых файлов по 4 КиБ. Зависимости не поддерживаются.",
                "Use a simple filename ending in .py, .sh or .ps1. Leave scope empty or choose up to two text files of 4 KiB each. No dependencies.",
              )}
            </small>
          </label>
        )}
        {selectedProject?.test_configured === false &&
          selectedKind === "task" && (
            <small>
              {t(
                "Для интеграции потребуется настроить независимую проверку проекта.",
                "Configure an independent project test before integration.",
              )}
            </small>
          )}
        {provider === "auto" &&
          !isStrata &&
          selectedRole === "researcher" &&
          ["analyze", "research"].includes(kind) &&
          draft.complexity === "small" && (
            <small>
              {t(
                "Для пробы Strata укажите один или два файла. После выполнения оцените результат в разделе «Порядок».",
                "Specify one or two files for a Strata trial. Rate the result in Housekeeping.",
              )}
            </small>
          )}
        {isStrata && risk === "critical" && (
          <small>
            {t(
              "Критические задачи не передаются Strata",
              "Critical jobs cannot use Strata",
            )}
          </small>
        )}
        <label>
          {t("Требования", "Requirements")}
          <textarea
            required
            aria-label={t("Требования", "Requirements")}
            rows={3}
            maxLength={8192}
            value={task}
            onChange={(e) =>
              update({
                ...draft,
                card: { ...draft.card, title: e.target.value },
              })
            }
          />
        </label>
        <label>
          {t(
            "Критерии приёмки · по одному на строку",
            "Acceptance criteria · one per line",
          )}
          <textarea
            required
            aria-label={t(
              "Критерии приёмки · по одному на строку",
              "Acceptance criteria · one per line",
            )}
            rows={2}
            maxLength={4096}
            value={criteria}
            onChange={(e) =>
              update({
                ...draft,
                card: { ...draft.card, criteria: e.target.value },
              })
            }
          />
        </label>
        <label>
          {t(
            "Область работ · относительные пути по одному на строку",
            "Scope · one relative path per line",
          )}
          <textarea
            rows={2}
            maxLength={4096}
            value={paths}
            onChange={(e) => update({ ...draft, paths: e.target.value })}
          />
        </label>
        <div className="row wrap center-actions">
          <label className="row">
            <input
              type="checkbox"
              checked={isStrata || localOnly}
              disabled={isStrata}
              onChange={(event) =>
                update({ ...draft, localOnly: event.target.checked })
              }
            />
            {t("Только локальные провайдеры", "Local providers only")}
          </label>
          {!!target && (
            <Picker
              t={t}
              label={t("Добавить зависимость", "Add dependency")}
              value=""
              disabled={script || !controls || dependencies.length >= 32}
              options={[
                {
                  value: "",
                  label: t("Добавить зависимость", "Add dependency"),
                  disabled: true,
                },
                ...current.jobs
                  .filter(
                    (job) =>
                      job.project === target &&
                      !dependencies.includes(job.task_id),
                  )
                  .map((job) => ({ value: job.task_id, label: job.task })),
              ]}
              onChange={(value) =>
                update({ ...draft, dependencies: [...dependencies, value] })
              }
            />
          )}
        </div>
        {dependencies.length > 0 && (
          <ul className="center-list">
            {dependencies.map((id) => (
              <li className="row" key={id}>
                <span>
                  {current.jobs.find((job) => job.task_id === id)?.task ?? id}
                </span>
                <button
                  type="button"
                  aria-label={t("Удалить зависимость", "Remove dependency")}
                  disabled={!controls}
                  onClick={() =>
                    update({
                      ...draft,
                      dependencies: dependencies.filter(
                        (dependency) => dependency !== id,
                      ),
                    })
                  }
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {isStrata && (
          <p className="center-note">
            Strata ·{" "}
            {strataStatus(
              !selectedProject?.strata_allowed
                ? "ACCESS_DENIED"
                : !strataPermitted || !strataAvailableForDispatch
                  ? "PAUSED"
                  : risk !== "normal" ||
                      (!script && draft.complexity === "large")
                    ? "TASK_UNSUITABLE"
                    : (data.strata?.health ?? strata?.health ?? "UNKNOWN"),
              t,
            )}
          </p>
        )}
        <small>
          {eligible.length
            ? t(
                "Служба проверит допуск провайдера к проекту. Используйте данные без секретов.",
                "The service verifies provider access to the project. Use content without secrets.",
              )
            : t(
                "Нет проектов с допуском к выполнению",
                "No projects are approved for execution",
              )}
        </small>
        {!isStrata && !!selectedProject && (
          <small>
            {provider === "auto"
              ? t(
                  "AUTO выбирает разрешённого исполнителя. Если подходящих нет, задача ждёт.",
                  "AUTO picks an eligible provider. The task waits if none qualify.",
                )
              : t(
                  "Выбран предпочтительный исполнитель. Действуют допуски проекта и цепочка резерва.",
                  "The preferred provider is subject to project access and its fallback chain.",
                )}{" "}
            {localOnly &&
              t(
                "Доступны только локальные исполнители.",
                "Only local providers are eligible.",
              )}
          </small>
        )}
        {incompatible && (
          <p role="alert">
            {t(
              "Расширенный запуск создаёт новую задачу без вехи. Вернитесь в карточку, снимите веху и выберите «Планы» или «Готовы», либо сохраните карточку.",
              "Advanced launch creates a new task without a milestone. Clear the milestone and choose Backlog or Ready in Card, or save the card.",
            )}
          </p>
        )}
        {problem && <p role="alert">{problem}</p>}
        <button type="submit" className="accent" disabled={!controls || !valid}>
          {t("Поставить в очередь", "Submit task")}
        </button>
      </fieldset>
    </form>
  );
}

const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

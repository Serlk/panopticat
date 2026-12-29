import {
  attemptMeter,
  deliveryLabel,
  diagnosticLabel,
  deliverySummary,
  replayBlocked,
  replayWarning,
} from "./delivery";
import { strataStatus } from "./strataStatus";
import { TaskActions, TaskStage } from "./TaskActions";
import { StrataNodePanel } from "./StrataNodePanel";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Server, X } from "lucide-react";
import { Picker, numbers } from "./Picker";
import { Editor } from "./Board";
import { api, type Control, type Data, type T } from "./api";
import { useSnapshot, requestId } from "./centerApi";
import {
  CenterFields,
  rollbackFields,
  CenterMessage,
  dateTime,
  shortRevision,
} from "./centerParts";
import { searchMatcher } from "./filter";
import { Badge, Empty } from "./views";
import {
  providerEvents,
  type Provider,
  type ProviderJob,
  type ProviderResult,
  type ProvidersSnapshot,
} from "./providerModel";
import "./centers.css";

type Props = {
  data: Data;
  csrf: string;
  manage: boolean;
  project: string;
  query: string;
  tab: "providers" | "command";
  fixedProject?: string;
  control: Control;
  select: (id: string) => void;
  t: T;
};

type Write = (body: object) => Promise<ProviderResult | undefined>;

function option(value: string) {
  return { value, label: value };
}

export default function ProvidersCenter({
  data,
  csrf,
  manage,
  project,
  query,
  tab,
  fixedProject,
  control,
  select,
  t,
}: Props) {
  const change = data.events.find(
    (event) =>
      providerEvents.includes(event.event_type) ||
      event.event_type.startsWith("TASK_") ||
      event.event_type === "FALLBACK_ACTIVATED" ||
      event.event_type === "REVIEW_REQUESTED" ||
      event.event_type === "ROLLBACK_STARTED" ||
      event.event_type === "INTEGRATION_ROLLED_BACK" ||
      event.event_type === "INTEGRATION_COMPLETED",
  )?.event_id;
  const snapshot = useSnapshot<ProvidersSnapshot>("providers", change, 12_000);
  const [notice, setNotice] = useState<{ message: string; error: boolean }>();
  const [creating, createTask] = useState(false);
  const [busy, setBusy] = useState(false);
  const writeActive = useRef(false);

  const write: Write = async (body) => {
    if (!manage || !csrf || writeActive.current) return;
    writeActive.current = true;
    setBusy(true);
    setNotice(undefined);
    try {
      const result = await api<ProviderResult>("providers", body, csrf);
      setNotice({
        message:
          result.message ||
          (result.ok
            ? t("Сохранено", "Saved")
            : t("Операция отклонена", "Request refused")),
        error: !result.ok,
      });
      snapshot.refresh();
      return result.ok ? result : undefined;
    } catch (error) {
      const code = error instanceof Error ? error.message : "OFFLINE";
      const message =
        code === "403"
          ? t(
              "Служба отклонила операцию по политике доступа",
              "The service refused this action under its access policy",
            )
          : code === "409"
            ? t(
                "Операция недоступна для текущего состояния",
                "This action is unavailable in the current state",
              )
            : code === "413"
              ? t(
                  "Запрос превышает лимит службы. Сократите требования, критерии или область работ.",
                  "The request exceeds the service limit. Shorten the requirements, criteria, or scope.",
                )
              : t("Не удалось выполнить операцию", "The action failed");
      setNotice({ message, error: true });
    } finally {
      writeActive.current = false;
      setBusy(false);
    }
  };

  const current = snapshot.data;
  const matches = searchMatcher(query);
  const providers = current?.providers.filter((provider) =>
    matches(
      provider.name,
      provider.id,
      provider.adapter,
      provider.pool,
      provider.health,
      provider.models.join(" "),
      provider.roles.join(" "),
      provider.capabilities.join(" "),
    ),
  );
  const jobs = current?.jobs.filter(
    (job) =>
      (!project || job.project === project) &&
      matches(
        job.task_id,
        job.project,
        job.task,
        job.owner,
        job.status,
        job.role,
        job.reason,
        diagnosticLabel(job.kimi_diagnostic, t),
        job.delivery ? deliveryLabel(job.delivery, t) : "",
        data.projects.find((item) => item.id === job.project)?.name,
      ),
  );
  const controls = manage && !busy && !snapshot.error;
  return (
    <div className="stack center-view">
      <CenterMessage
        pending={!current}
        error={snapshot.error}
        refresh={snapshot.refresh}
        t={t}
      />
      {notice && (
        <p className="center-note" role={notice.error ? "alert" : "status"}>
          {notice.message}
        </p>
      )}
      {data.strata && matches("Strata", data.strata.health) && (
        <section className="card center-summary">
          <div className="row wrap">
            <b>Strata</b>
            <Badge s={data.strata.health} />
            <span>{strataStatus(data.strata.health, t)}</span>
            <small>
              {t("Активные", "Active")} · {data.strata.active}
            </small>
            <small>
              {t("В очереди", "Queued")} · {data.strata.queued}
            </small>
          </div>
          {data.strata.node && (
            <StrataNodePanel
              node={data.strata.node}
              t={t}
              control={!!controls}
              csrf={csrf}
            />
          )}
          {Object.keys(data.strata.metrics).length > 0 && (
            <details>
              <summary>
                {t("Метрики локальной службы", "Local service metrics")}
              </summary>
              <CenterFields entries={Object.entries(data.strata.metrics)} />
            </details>
          )}
        </section>
      )}
      {current && (
        <>
          <section className="card center-summary">
            <Server size={20} />
            <div>
              <strong>{t("Ведущий агент", "Lead agent")}</strong>
              <p>
                {current.providers.find(({ id }) => id === current.lead)
                  ?.name ??
                  current.lead ??
                  t("Ожидает исполнителя", "Waiting for a provider")}
              </p>
            </div>
            <div>
              <small>{t("Предпочтительный", "Preferred")}</small>
              <p>{current.preferred_lead}</p>
              {current.lead !== current.preferred_lead && (
                <small>
                  {current.preferred_lead === "codex" &&
                  current.providers.find((p) => p.id === "codex")?.health ===
                    "SECURITY_BLOCKED"
                    ? t(
                        "Для фонового Codex не подтверждён режим без платных кредитов. Квота чата учитывается отдельно.",
                        "Background Codex requires verification of included-only usage. Chat quota is tracked separately.",
                      )
                    : t(
                        "Проверьте доступность и назначьте предпочтительного агента после восстановления.",
                        "Check availability and reassign the preferred lead when ready.",
                      )}
                </small>
              )}
            </div>
            <span className="spacer" />
            <small>
              {current.providers.filter((p) => p.enabled).length} /{" "}
              {current.providers.length} {t("подключено", "enabled")}
            </small>
            <button type="button" onClick={snapshot.refresh}>
              {t("Обновить", "Refresh")}
            </button>
          </section>
          {tab === "providers" ? (
            <>
              <div className="tiles center-grid">
                {providers?.map((provider) => (
                  <ProviderCard
                    key={provider.id}
                    item={provider}
                    lead={current.lead}
                    controls={controls}
                    manage={manage}
                    write={write}
                    t={t}
                  />
                ))}
              </div>
              {!providers?.length && <Empty t={t} />}
              <RoleChains
                key={JSON.stringify(current.chains)}
                current={current}
                controls={controls}
                write={write}
                t={t}
              />
              <FailoverHistory data={data} t={t} />
            </>
          ) : (
            <>
              {manage && (
                <button
                  className="accent"
                  type="button"
                  disabled={!controls}
                  onClick={() => createTask(true)}
                >
                  <Plus size={16} />
                  {t("Новая задача", "New task")}
                </button>
              )}
              {creating && controls && (
                <Editor
                  initial={project}
                  fixedProject={fixedProject}
                  advanced
                  data={data}
                  t={t}
                  manage={manage}
                  control={control}
                  select={select}
                  csrf={csrf}
                  close={() => createTask(false)}
                  onQueued={snapshot.refresh}
                />
              )}
              <section className="card">
                <header>
                  <b>{t("Задачи оркестратора", "Orchestrator tasks")}</b>
                  <em>{jobs?.length ?? 0}</em>
                </header>
                <div className="center-job-list">
                  {jobs?.map((job) => (
                    <JobRow
                      key={job.task_id}
                      job={job}
                      data={data}
                      manage={manage}
                      controls={controls}
                      csrf={csrf}
                      refresh={snapshot.refresh}
                      write={write}
                      t={t}
                    />
                  ))}
                  {!jobs?.length && <Empty t={t} />}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

function FailoverHistory({ data, t }: { data: Data; t: T }) {
  const events = data.events
    .filter((event) =>
      [...providerEvents, "FALLBACK_ACTIVATED", "FALLBACK_RECOVERED"].includes(
        event.event_type,
      ),
    )
    .slice(0, 20);
  if (!events.length) return null;
  return (
    <section className="card">
      <header>
        <b>{t("Смена исполнителей", "Failover history")}</b>
      </header>
      <div className="pad">
        <ul className="center-list">
          {events.map((event) => (
            <li className="row wrap" key={event.event_id}>
              <Badge s={event.event_type} />
              <small>{dateTime(event.timestamp)}</small>
              <span>
                {[
                  event.sanitized_payload.previous,
                  event.sanitized_payload.provider,
                  event.sanitized_payload.reason,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {event.task_id && <code>{shortRevision(event.task_id)}</code>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function ProviderCard({
  item,
  lead,
  manage,
  controls,
  write,
  t,
}: {
  item: Provider;
  lead: string | null;
  manage: boolean;
  controls: boolean;
  write: Write;
  t: T;
}) {
  const queueFields: [string, number][] =
    item.id === "strata" && item.queued != null
      ? [[t("В очереди", "Queued"), item.queued]]
      : [];
  const mutate = (action: string, value?: number) => {
    void write({ action, provider: item.id, value });
  };
  return (
    <section className="card center-provider">
      <header className="wrap">
        <b>{item.name}</b>
        <small>{item.adapter}</small>
        <span className="spacer" />
        <Badge s={item.enabled ? item.health : "DISABLED"} />
        {item.paused && <Badge s="PAUSED" />}
        {item.draining && <Badge s="DRAINING" />}
      </header>
      <div className="pad">
        {item.id === "p100" && (
          <section className="center-note" data-p100-status>
            <strong>
              {item.auto_diagnostics
                ? t(
                    "Авторазбор ошибок разрешён · один слот",
                    "Automatic failure triage allowed · one slot",
                  )
                : t(
                    "Только по запросу · один слот",
                    "On request only · one slot",
                  )}
            </strong>
            <p>
              {t(
                "Классификация, извлечение и отбор строк через p100_brief. Без доступа к файлам и командам.",
                "Classification, extraction and line selection via p100_brief. No file or command access.",
              )}
            </p>
            {item.auto_diagnostics && (
              <p>
                {t(
                  "При сбое теста или команды служба может передать номера строк и типы ошибок. Подсказка не заменяет ревью.",
                  "After a failed test or command, the service may send line numbers and error types. Suggestions require independent review.",
                )}
              </p>
            )}
            <small>
              {t("Защита на сервере", "Server guard")} · {item.health} · 125 W ·
              12 s · 70 → 60 °C · {t("стоп", "stop")} 74 °C
            </small>
            {item.health === "GUARD_REQUIRED" && (
              <p>
                {t(
                  "Нет подключения к защите P100. Генерация заблокирована.",
                  "No P100 guard connection. Generation is blocked.",
                )}
              </p>
            )}
          </section>
        )}
        {item.id === "strata" && item.auth === "AUTH_REQUIRED" && (
          <p className="center-note" role="status">
            {t(
              "Не удалось подтвердить вход в Strata. Восстановите доступ на узле и нажмите «Проверить». Задачи с потерянным ответом автоматически не повторяются.",
              "Strata authentication failed. Restore access on the node, then select Probe. Tasks with a lost response will not be replayed automatically.",
            )}
          </p>
        )}
        <CenterFields
          entries={[
            [t("Вход", "Authentication"), item.auth],
            [t("Оплата", "Billing"), item.billing],
            [t("Состояние", "Breaker"), item.breaker],
            [t("Общий пул квоты", "Shared quota pool"), item.pool],
            [t("Квота", "Quota"), item.quota],
            [
              t("Активные сессии", "Active sessions"),
              item.active_sessions ?? "—",
            ],
            [
              t("Активные задачи", "Active tasks"),
              item.active + " / " + item.limit,
            ],
            ...queueFields,
            [t("Последний успех", "Last success"), dateTime(item.last_success)],
            [t("Последний сбой", "Last failure"), dateTime(item.last_failure)],
            [t("Следующая проверка", "Next probe"), dateTime(item.next_probe)],
            [
              t(
                "Итоги попыток · все проекты",
                "Attempt outcomes · all projects",
              ),
              item.completed +
                " " +
                t("готово", "completed") +
                " / " +
                item.failed +
                " " +
                t("ошибки", "failed"),
            ],
            [t("Модели", "Models"), item.models.join(", ") || "—"],
            [t("Роли", "Roles"), item.roles.join(", ") || "—"],
            [
              t("Возможности", "Capabilities"),
              item.capabilities.join(", ") || "—",
            ],
          ]}
        />
        {item.delivery_counts &&
          Object.keys(item.delivery_counts).length > 0 && (
            <details className="delivery-counts">
              <summary>
                {t(
                  "Попытки по статусам · все проекты",
                  "Attempt states · all projects",
                )}
              </summary>
              <p>{deliverySummary(item.delivery_counts, t)}</p>
              <small>
                {t(
                  "Одна попытка может включать несколько запросов или завершиться до отправки.",
                  "An attempt can span multiple requests or stop before dispatch.",
                )}
              </small>
            </details>
          )}
        {item.id === "strata" &&
          item.metrics &&
          Object.keys(item.metrics).length > 0 && (
            <details>
              <summary>{t("Метрики Strata", "Strata metrics")}</summary>
              <CenterFields entries={Object.entries(item.metrics)} />
            </details>
          )}
        {!!item.windows?.length && (
          <ul className="center-list center-actions">
            {item.windows.map((window, index) => {
              const remaining =
                window.remaining ??
                (window.usedPercent == null ? null : 100 - window.usedPercent);
              return (
                <li key={index}>
                  <small>{window.window ?? window.period ?? "—"}</small>{" "}
                  {remaining == null ? "UNKNOWN" : remaining.toFixed(1) + "%"} ·{" "}
                  {dateTime(window.resetsAt)}
                </li>
              );
            })}
          </ul>
        )}
        {item.reason && <p className="center-note">{item.reason}</p>}
        {manage && (
          <>
            <div className="row wrap center-actions">
              <label>
                {t("Приоритет", "Priority")}{" "}
                <Picker
                  t={t}
                  label={t("Приоритет", "Priority") + " " + item.name}
                  value={item.priority}
                  options={numbers(-5, 5)}
                  disabled={!controls}
                  onChange={(v) => mutate("priority", +v)}
                />
              </label>
              <label>
                {t("Лимит", "Concurrency")}{" "}
                <Picker
                  t={t}
                  label={t("Лимит", "Concurrency") + " " + item.name}
                  value={item.limit}
                  options={numbers(1, 8)}
                  disabled={
                    !controls || item.id === "p100" || item.id === "strata"
                  }
                  onChange={(v) => mutate("limit", +v)}
                />
              </label>
            </div>
            <div className="row wrap center-actions">
              {!item.enabled && (
                <button
                  disabled={
                    !controls ||
                    item.health === "UNSUPPORTED" ||
                    (item.id === "p100" && item.health !== "READY")
                  }
                  type="button"
                  onClick={() => mutate("enable")}
                >
                  {t("Подключить", "Enable")}
                </button>
              )}
              {item.enabled && (
                <>
                  <button
                    disabled={!controls || item.draining}
                    type="button"
                    onClick={() => mutate(item.paused ? "resume" : "pause")}
                  >
                    {item.paused
                      ? t("Возобновить", "Resume")
                      : t("Пауза", "Pause")}
                  </button>
                  <button
                    disabled={!controls || item.draining}
                    type="button"
                    onClick={() =>
                      mutate(item.active > 0 ? "drain" : "disable")
                    }
                  >
                    {item.active > 0
                      ? t("Завершить задачи и отключить", "Drain and disable")
                      : t("Отключить", "Disable")}
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={!controls}
                onClick={() => mutate("probe")}
              >
                {t("Проверить", "Probe")}
              </button>
              <button
                type="button"
                disabled={!controls}
                onClick={() => mutate("auth")}
              >
                {t("Как войти", "Sign-in help")}
              </button>
              {item.roles.includes("lead") && (
                <button
                  type="button"
                  disabled={!controls || !item.enabled || item.id === lead}
                  onClick={() => mutate("lead")}
                >
                  {t("Назначить ведущим", "Assign lead")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function RoleChains({
  current,
  controls,
  write,
  t,
}: {
  current: ProvidersSnapshot;
  controls: boolean;
  write: Write;
  t: T;
}) {
  const [role, setRole] = useState(current.roles[0] ?? "");
  const [drafts, setDrafts] = useState<Record<string, string[]>>({});
  const chain = drafts[role] ?? current.chains[role] ?? [];
  const remaining = current.providers.filter(
    (p) => p.roles.includes(role) && !chain.includes(p.id),
  );
  const update = (value: string[]) => setDrafts({ ...drafts, [role]: value });
  return (
    <section className="card">
      <header>
        <b>{t("Порядок резервирования", "Fallback order")}</b>
      </header>
      <div className="pad stack">
        <div className="row wrap center-actions">
          <Picker
            t={t}
            label={t("Роль", "Role")}
            value={role}
            onChange={setRole}
            options={current.roles.map(option)}
          />
          {controls && (
            <Picker
              t={t}
              label={t("Добавить провайдера", "Add provider")}
              value=""
              onChange={(v) => update([...chain, v])}
              options={[
                {
                  value: "",
                  label: t("Добавить провайдера", "Add provider"),
                  disabled: true,
                },
                ...remaining.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          )}
        </div>
        {chain.length > 0 ? (
          <ol className="center-list">
            {chain.map((id, i) => (
              <li key={id} className="row wrap">
                <span>
                  {i + 1}.{" "}
                  {current.providers.find((p) => p.id === id)?.name ?? id}
                </span>
                {controls && (
                  <>
                    {[-1, 1].map((direction) => (
                      <button
                        type="button"
                        key={direction}
                        disabled={!chain[i + direction]}
                        aria-label={
                          direction < 0
                            ? t("Выше", "Move up")
                            : t("Ниже", "Move down")
                        }
                        onClick={() => {
                          const next = [...chain];
                          [next[i], next[i + direction]] = [
                            next[i + direction],
                            next[i],
                          ];
                          update(next);
                        }}
                      >
                        {direction < 0 ? (
                          <ArrowUp size={14} />
                        ) : (
                          <ArrowDown size={14} />
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label={t("Удалить", "Remove")}
                      onClick={() =>
                        update(chain.filter((item) => item !== id))
                      }
                    >
                      <X size={14} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
        ) : (
          <small>
            {t("Цепочка не задана", "No fallback chain configured")}
          </small>
        )}
        {controls && drafts[role] && (
          <button
            type="button"
            onClick={() => void write({ action: "chain", role, chain })}
          >
            {t("Сохранить порядок", "Save fallback order")}
          </button>
        )}
      </div>
    </section>
  );
}

function JobRow({
  job,
  data,
  manage,
  controls,
  csrf,
  refresh,
  write,
  t,
}: {
  job: ProviderJob;
  data: Data;
  manage: boolean;
  controls: boolean;
  csrf: string;
  refresh: () => void;
  write: Write;
  t: T;
}) {
  const planning =
    job.status === "REVIEW_PENDING" && job.phase === "plan" && !!job.plan;
  const proposalOnly = Boolean(
    job.partial_snapshot ||
    job.omitted_links ||
    job.omitted_sensitive ||
    job.test_configured === false,
  );
  const active = ["QUEUED", "RUNNING", "WAITING_FOR_PROVIDER"].includes(
    job.status,
  );
  return (
    <details className="center-job">
      <summary>
        <span>
          <strong>{job.task}</strong>
          <small>
            {data.projects.find((p) => p.id === job.project)?.name ??
              job.project}{" "}
            · {job.role} · {job.owner ?? "—"}
          </small>
        </span>
        <TaskStage task={job} t={t} />
      </summary>
      <div className="pad stack">
        <CenterFields
          entries={[
            ["ID", <code>{job.task_id}</code>],
            [t("Основание маршрутизации", "Routing reason"), job.reason],
            ...(job.strata_route && job.strata_route !== "TASK_UNSUITABLE"
              ? [
                  ["Strata · AUTO", strataStatus(job.strata_route, t)] as [
                    string,
                    string,
                  ],
                ]
              : []),
            [
              t("Базовая ревизия", "Base revision"),
              <code title={job.base_revision}>
                {shortRevision(job.base_revision)}
              </code>,
            ],
            [
              t("Ревизия изменений", "Change revision"),
              <code title={job.revision ?? ""}>
                {shortRevision(job.revision)}
              </code>,
            ],
            ...rollbackFields(job, t),
            [t("Ревью", "Reviewer"), job.reviewer],
            [
              t("Одобрение", "Approval"),
              <code title={job.approval ?? ""}>
                {shortRevision(job.approval)}
              </code>,
            ],
            [
              t("Тесты", "Tests"),
              job.tests.length
                ? job.tests.map((test) => "exit " + test.exit).join(", ")
                : "—",
            ],
          ]}
        />
        <div>
          <h3>{t("Критерии приёмки", "Acceptance criteria")}</h3>
          <ul>
            {job.criteria.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </div>
        {job.plan && !planning && (
          <div>
            <h3>{t("План", "Plan")}</h3>
            <p className="center-prewrap">{job.plan}</p>
          </div>
        )}
        {job.summary && !planning && (
          <div>
            <h3>{t("Результат", "Result")}</h3>
            <p className="center-prewrap">{job.summary}</p>
          </div>
        )}
        {job.changed.length > 0 && (
          <div>
            <h3>{t("Изменения", "Changed files")}</h3>
            <ul>
              {job.changed.map((path) => (
                <li key={path}>
                  <code>{path}</code>
                </li>
              ))}
            </ul>
          </div>
        )}
        {replayBlocked(job) && (
          <p role="status" className="center-note">
            {replayWarning(t)}
          </p>
        )}
        {job.attempts.length > 0 && (
          <div>
            <h3>{t("История назначений", "Assignment history")}</h3>
            <ol>
              {job.attempts.map(
                ({ provider, at, end, reason, delivery }, index) => (
                  <li key={index}>
                    {dateTime(at)}
                    {end ? " – " + dateTime(end) : ""} · {provider}
                    {reason ? " · " + reason : ""}
                    {delivery && " · " + deliveryLabel(delivery, t)}
                    {job.attempts[index].kimi_diagnostic && (
                      <div data-kimi-diagnostic>
                        {diagnosticLabel(
                          job.attempts[index].kimi_diagnostic,
                          t,
                        )}
                      </div>
                    )}
                    {job.attempts[index].attribution && (
                      <div>
                        <small data-attempt-meter>
                          {attemptMeter(job.attempts[index], t)}
                        </small>
                      </div>
                    )}
                  </li>
                ),
              )}
            </ol>
          </div>
        )}
        {job.requires_confirmation && (
          <p className="center-note">
            {t(
              "Подтверждение требуется в локальном CLI.",
              "Confirm this action in the local CLI.",
            )}
          </p>
        )}
        <TaskActions
          task={{
            id: job.task_id,
            phase: job.phase,
            status: job.status,
            revision: job.revision,
            updated: job.updated,
            plan: job.plan,
            advisory: job.advisory,
            project: job.project,
            operator_ack: job.operator_ack,
            reviewed: job.reviewed,
            tested: job.tested,
            testConfigured: job.test_configured,
            proposalOnly,
          }}
          csrf={csrf}
          manage={manage}
          refresh={refresh}
          t={t}
        />
        {manage && active && (
          <button
            type="button"
            disabled={!controls}
            onClick={() =>
              void write({ action: "cancel", task_id: job.task_id })
            }
          >
            {t("Остановить", "Cancel")}
          </button>
        )}
      </div>
    </details>
  );
}

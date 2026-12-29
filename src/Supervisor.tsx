import { deliveryLabel, replayBlocked } from "./delivery";
import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, clock, type Control, type Data, type T } from "./api";
import "./supervisor.css";

export type Supervision = {
  enabled: boolean;
  adaptive: boolean;
  period: number;
  minimum: number;
  window: number;
  rate: number;
  last: number | null;
  state: string;
  reports: {
    source: string;
    digest: string;
    task: string;
    project: string;
    status: string;
    at: number;
    stale: boolean;
    analysis?: boolean;
  }[];
  samples: {
    project: string;
    category: string;
    kind: string;
    provider: string;
    role: string;
    good: number;
    total: number;
    ready: boolean;
    recent_failure: boolean;
    concern: boolean;
  }[];
};

export function Supervisor({
  data,
  project,
  query,
  t,
  select,
  compact,
  manage,
}: {
  data: Data;
  project: string;
  query: string;
  t: T;
  select: (id: string) => void;
  manage: boolean;
  control: Control;
  compact: boolean;
}) {
  const s = data.supervision;
  if (!s) return null;
  const matches = (pid: string) => !project || pid === project;
  const title = (pid: string) =>
    data.projects.find((x) => x.id === pid)?.name ?? pid;
  const search = (...text: string[]) =>
    text.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const reports = s.reports.filter((x) => matches(x.project));
  const live = reports.find((x) => x.status === "RUNNING");
  const latest = reports.find(
    (x) => x.status === "QUEUED" || x.status === "WAITING_FOR_PROVIDER",
  );
  const pending =
    latest && data.tasks.find((task) => task.task_id === latest.task);
  const state = !s.enabled
    ? t("Отключено", "Disabled")
    : !s.last
      ? t("Запуск", "Starting")
      : Date.now() / 1000 - s.last > s.period * 3
        ? t("Нет свежих данных", "Stale")
        : live
          ? live.analysis
            ? t("Codex проверяет анализ", "Codex reviewing analysis")
            : t("Codex проверяет изменения", "Codex reviewing changes")
          : data.controls.paused
            ? t("Очередь на паузе", "Queue paused")
            : pending && replayBlocked(pending)
              ? t("Исход проверки неизвестен", "Review outcome unknown")
              : latest
                ? t("Ожидает запуска", "Waiting to start")
                : s.state === "error"
                  ? t("Ошибка проверки", "Check failed")
                  : s.state === "waiting" && !project
                    ? t("Ожидает условий ревью", "Review deferred")
                    : t("Наблюдение", "Monitoring");
  const samples = s.samples.filter(
    (x) =>
      matches(x.project) &&
      search(x.category, x.provider, title(x.project), x.role),
  );
  const jobs = data.tasks.filter(
    (x) =>
      matches(x.project) &&
      search(x.title, x.owner, title(x.project), x.category ?? ""),
  );
  const codexJobs = jobs
    .filter(
      (x) =>
        x.source === "worker" &&
        (x.owner === "codex" ||
          x.attempts?.some((a) => a.provider === "codex")),
    )
    .sort((a, b) => b.updated - a.updated);
  const running = codexJobs.filter(
    (x) => x.owner === "codex" && x.status === "RUNNING",
  );
  const rated = jobs.filter((x) => x.result_stamp);
  const choices = jobs.filter(
    (x) =>
      x.routing_reason?.startsWith("adaptive") || x.strata_route === "TRIAL",
  );
  return (
    <section className="card pad supervisor">
      <div className="row wrap">
        <ShieldCheck size={18} />
        <strong>{t("Фоновый контроль", "Background supervision")}</strong>
        <span className="super-state">{state}</span>
        <span className="spacer" />
        <small>
          {t("Проверка очереди", "Queue check")} · {clock(s.last ?? 0)}
        </small>
      </div>
      {!compact && (
        <p>
          {!s.enabled ? (
            t(
              "Автоматическое ревью Codex выключено. Локальные проверки доски доступны.",
              "Automatic Codex review is disabled. Local board checks are available.",
            )
          ) : live ? (
            <button onClick={() => select(live.task)}>
              Codex · {title(live.project)} · {live.digest.slice(0, 10)}
            </button>
          ) : (
            t(
              "Оркестратор следит за очередью. Codex проверяет изменения Kimi и отчёты других агентов при наличии доступа. Правки на доске подтверждаете вы.",
              "The service watches the queue. Codex reviews Kimi changes and eligible reports by other agents. You confirm board edits.",
            )
          )}
        </p>
      )}
      {codexJobs.length > 0 && (
        <details open={running.length > 0}>
          <summary>
            {t("Запуски Codex", "Codex worker jobs")} · {running.length}{" "}
            {t("в работе", "running")} / {codexJobs.length}
          </summary>
          {[
            ...running,
            ...codexJobs.filter((x) => !running.includes(x)).slice(0, 10),
          ].map((x) => {
            const event = data.events.find(
              (v) =>
                v.task_id === x.task_id &&
                v.source !== "p100" &&
                (v.event_type === "TASK_PROGRESS" ||
                  v.event_type === "TOOL_STARTED" ||
                  v.event_type === "TOOL_COMPLETED"),
            );
            const action =
              event?.sanitized_payload.action || event?.sanitized_payload.tool;
            const attempt = x.attempts?.findLast((a) => a.provider === "codex");
            return (
              <div key={x.task_id} className="super-line">
                <button onClick={() => select(x.task_id)}>
                  {title(x.project)} · {x.title}
                </button>
                <span>{x.status}</span>
                <small>
                  {clock(attempt?.at ?? x.created)} · {attempt?.reason}{" "}
                  {attempt?.delivery &&
                    deliveryLabel(attempt.delivery, t) + " "}
                  {action === "connection.timeout"
                    ? t("Истекло время подключения", "Connection timed out")
                    : action === "connection.https"
                      ? t("Переход на HTTPS", "Switching to HTTPS")
                      : action}
                </small>
              </div>
            );
          })}
        </details>
      )}
      <details>
        <summary>
          {t("Правила и история проверок", "Rules and review history")} ·{" "}
          {reports.length}
        </summary>
        <p>
          {t(
            `Каждые ${s.period} с сервис проверяет очередь локально. Для реализации Kimi в ожидании ревью создаётся одна фоновая задача Codex на версию. Она расходует квоту Codex, читает снимок и ограниченный diff. У неё нет прав на одобрение и интеграцию.`,
            `The service checks the queue locally every ${s.period}s. One Codex job per pending Kimi revision uses Codex quota to inspect a read-only snapshot and bounded diff. It cannot approve or integrate changes.`,
          )}
        </p>
        <p>
          {t(
            "Дубликаты, зависшие карточки и пустые поля проверяются локально. Разбор карточек Strata запускается отдельно. В простое запросов к моделям нет.",
            "Local checks flag duplicates, stalled cards and missing fields. Strata triage is separate. Idle monitoring makes no model requests.",
          )}
        </p>
        {reports.length === 0 && (
          <small>
            {t(
              "Фоновых ревью в этой выборке ещё нет.",
              "No background reviews in this selection yet.",
            )}
          </small>
        )}
        {reports.map((x) => {
          const task = data.tasks.find((j) => j.task_id === x.task);
          return (
            <div key={x.task} className="super-line">
              <button onClick={() => select(x.source)}>
                {title(x.project)} · {x.digest.slice(0, 10)}
              </button>
              <button onClick={() => select(x.task)}>Codex · {x.status}</button>
              <small>{new Date(x.at * 1000).toLocaleString()}</small>
              {x.stale ? (
                <strong>{t("Другая версия", "Stale revision")}</strong>
              ) : (
                <span>{task?.summary}</span>
              )}
            </div>
          );
        })}
      </details>
      <details>
        <summary>
          {t("Адаптивное распределение", "Adaptive routing")} ·{" "}
          {s.adaptive ? t("включено", "on") : t("выключено", "off")}
        </summary>
        <p>
          {t(
            `Для AUTO сравниваем последние ${s.window} оценок в пределах одной привязки проекта, режима доступа, категории, роли и типа работы. Для повышения приоритета нужно минимум ${s.minimum} результата, ${s.rate}% успешных и положительный последний. При равном качестве сохраняется обычный порядок. Критичные задачи исключены.`,
            `AUTO compares up to ${s.window} ratings for the same project registration, access mode, category, role and kind. Promotion requires ${s.minimum} results, ${s.rate}% success and a positive latest result. Ties keep normal priority. Critical work is excluded.`,
          )}
        </p>
        <p>
          {t(
            "Успех кода требует интеграции с независимым ревью и тестами с первого раза. Отказ, доработка или откат снижают оценку. Замечание ISSUES от Codex приостанавливает повышение приоритета до решения. Codex автоматически проверяет анализ по исходным файлам. Локальные отчёты остаются на устройстве. Без подтверждения оценка не учитывается.",
            "Successful code needs integration, independent review and first-pass tests. Rejection, rework or rollback count against it. Codex ISSUES is provisional pending a decision. Codex checks analyses against their source files. Local-only reports stay on the device. Unverified results do not affect scoring.",
          )}
        </p>
        {manage && project ? (
          <ScopeRatings
            key={project}
            project={project}
            minimum={s.minimum}
            t={t}
            query={query}
          />
        ) : manage ? (
          <p>
            {t(
              "Выберите проект, чтобы проверить оценки текущей привязки.",
              "Select a project to inspect ratings for its current registration.",
            )}
          </p>
        ) : null}
        {!!samples.length && (
          <details>
            <summary>
              {t(
                "История оценок по всем привязкам",
                "Ratings across all registrations",
              )}{" "}
              · {samples.length}
            </summary>
            <p>
              {t(
                "В истории объединены разные рабочие каталоги и режимы доступа. Порог AUTO проверяется отдельно при назначении.",
                "Historical samples may mix working copies and access modes. AUTO checks its threshold separately at assignment.",
              )}
            </p>
            {samples.map((x) => (
              <div className="super-line" key={JSON.stringify(x)}>
                <span>
                  {title(x.project)} · {x.provider}
                </span>
                <span>
                  {x.category} · {x.role} · {x.kind}
                </span>
                <strong>
                  {x.good}/{x.total}
                </strong>
              </div>
            ))}
          </details>
        )}
        {choices.slice(0, 10).map((x) => (
          <div className="super-line" key={x.task_id}>
            <button onClick={() => select(x.task_id)}>{x.title}</button>
            <span>{x.routing_reason}</span>
          </div>
        ))}
      </details>
      {rated.length > 0 && (
        <details>
          <summary>
            {t("Проверка анализа · Codex", "Analysis review · Codex")} ·{" "}
            {rated.filter((x) => x.assessment === "CODEX").length}/
            {rated.length}
          </summary>
          <p>
            {t(
              "Счётчик показывает число оценок Codex среди всех отчётов. Проверка расходует квоту Codex и не даёт разрешения на интеграцию.",
              "The counter shows Codex ratings out of all reports. Review uses Codex quota and never grants integration approval.",
            )}
          </p>
          {rated.map((x) => {
            const report = reports.find(
              (r) => r.analysis && r.source === x.task_id && !r.stale,
            );
            const review =
              report && data.tasks.find((row) => row.task_id === report.task);
            const reason = x.rating
              ? (x.assessment === "OPERATOR"
                  ? t("Ранее оценено вручную", "Prior operator rating")
                  : "Codex") +
                " · " +
                (x.rating === 1
                  ? t("Подтверждено", "Verified")
                  : t("Есть замечания", "Issues found"))
              : x.assessment === "LOCAL"
                ? t(
                    "Только локально · нет доступа Codex",
                    "Local only · no Codex access",
                  )
                : x.assessment === "SELF"
                  ? t(
                      "Codex участвовал · нет независимой оценки",
                      "Codex participated · no independent rating",
                    )
                  : x.assessment === "UNSUPPORTED"
                    ? t(
                        "Нет проверяемого набора файлов",
                        "No verifiable file set",
                      )
                    : !s.enabled
                      ? t("Автопроверка отключена", "Review disabled")
                      : report
                        ? "Codex · " + report.status
                        : t(
                            "Нет оценки · нужны доступ, слот и актуальный снимок",
                            "Unrated · requires access, capacity and a current snapshot",
                          );
            return (
              <div className="super-line" key={x.task_id}>
                <button onClick={() => select(x.task_id)}>
                  {title(x.project)} · {x.owner} · {x.title}
                </button>
                <span className="spacer" />
                {report ? (
                  <button onClick={() => select(report.task)}>{reason}</button>
                ) : (
                  <span>{reason}</span>
                )}
                <small>{review?.summary || x.summary}</small>
              </div>
            );
          })}
        </details>
      )}
    </section>
  );
}

type RatingSnapshot = {
  indexes?: "READY" | "DEFERRED" | "CONFLICT";
  project: string;
  at: number;
  samples: (Supervision["samples"][number] & { shared: boolean })[];
};

function ScopeRatings({
  project,
  minimum,
  query,
  t,
}: {
  project: string;
  minimum: number;
  query: string;
  t: T;
}) {
  const [snapshot, setSnapshot] = useState<RatingSnapshot>();
  const [state, setState] = useState<"idle" | "pending" | "error">("idle");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const refresh = async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setState("pending");
    setSnapshot(undefined);
    try {
      const result = await api<RatingSnapshot>(
        "providers/ratings/" + encodeURIComponent(project),
        undefined,
        "",
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.project !== project || !Array.isArray(result.samples))
        throw new Error();
      setSnapshot(result);
      setState("idle");
    } catch {
      if (!controller.signal.aborted) setState("error");
    }
  };
  const samples = (snapshot?.samples ?? []).filter((row) =>
    [
      row.category,
      row.provider,
      row.kind,
      row.role,
      row.shared ? t("Из чата", "Chat handoff") : t("Прямой", "Direct"),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div data-current-ratings>
      <button type="button" onClick={refresh} disabled={state === "pending"}>
        {state === "pending"
          ? t("Проверяем…", "Checking…")
          : t("Проверить оценки проекта", "Check project ratings")}
      </button>
      {state === "error" && (
        <p role="alert">
          {t(
            "Не удалось подтвердить привязку или прочитать оценки. Проверьте доступ и версию службы.",
            "Could not verify access or read ratings. Check permissions and service version.",
          )}
        </p>
      )}
      {snapshot && (
        <>
          <p>
            {t("Снимок на", "Snapshot at")}{" "}
            {new Date(snapshot.at * 1000).toLocaleString()}.{" "}
            {t(
              "Порог относится к оценкам. При назначении дополнительно проверяются правила, квоты и свободные слоты.",
              "Thresholds apply to ratings. Policy, quotas and slots are checked separately at assignment.",
            )}
          </p>
          {snapshot.indexes === "DEFERRED" && (
            <p role="status">
              {t(
                "Ускорение поиска по истории отложено. Правила выбора прежние. При плановом обслуживании остановите службу и выполните",
                "History indexing is deferred. Routing rules still apply. During maintenance, stop the service and run",
              )}{" "}
              <code>panopticat routing-indexes build</code>.
            </p>
          )}
          {snapshot.indexes === "CONFLICT" && (
            <p role="alert">
              {t(
                "Не удалось подтвердить схему индексов. Проверьте версию службы и резервную копию перед обслуживанием.",
                "Could not verify the index schema. Check the service version and backup before maintenance.",
              )}
            </p>
          )}
          {samples.length ? (
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      t("Доступ", "Scope"),
                      t("Работа", "Work"),
                      t("Исполнитель", "Provider"),
                      t("Успехи", "Passed"),
                      t("Оценка", "Evidence"),
                    ].map((label) => (
                      <th key={label}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {samples.map((x) => (
                    <tr key={JSON.stringify(x)}>
                      <td>
                        {x.shared
                          ? t("Из чата", "Chat handoff")
                          : t("Прямой", "Direct")}
                      </td>
                      <td>
                        {x.category} · {x.kind}
                        <small>{x.role}</small>
                      </td>
                      <td>{x.provider}</td>
                      <td>
                        {x.good}/{x.total}
                      </td>
                      <td>
                        {x.ready
                          ? t("Порог пройден", "Threshold met")
                          : x.concern
                            ? t("Замечание Codex", "Codex concern")
                            : x.recent_failure
                              ? t("Последняя неудача", "Last failed")
                              : x.total < minimum
                                ? t("Мало данных", "More data needed")
                                : t("Ниже порога", "Below threshold")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <small>
              {t(
                query
                  ? "Нет совпадений по фильтру."
                  : "Для этой привязки нет подтверждённых оценок.",
                query
                  ? "No matching rows."
                  : "No confirmed ratings for this registration.",
              )}
            </small>
          )}
        </>
      )}
    </div>
  );
}

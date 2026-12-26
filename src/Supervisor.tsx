import { ShieldCheck } from "lucide-react";
import { clock, type Control, type Data, type T } from "./api";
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
  manage,
  control,
  compact,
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
  const state = !s.enabled
    ? t("Отключено", "Disabled")
    : !s.last
      ? t("Запуск", "Starting")
      : Date.now() / 1000 - s.last > s.period * 3
        ? t("Нет свежих данных", "Stale")
        : live
          ? t("Codex проверяет изменения", "Codex reviewing changes")
          : data.controls.paused
            ? t("Очередь на паузе", "Queue paused")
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
              "Оркестратор следит за очередью. Codex подключается к ревью новых изменений Kimi. Правки на доске подтверждаете вы.",
              "The service watches the queue. Codex reviews new Kimi changes. You confirm board edits.",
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
            `Для AUTO сравниваем последние ${s.window} оценок в том же проекте, категории, роли и типе работы. Для повышения приоритета нужно минимум ${s.minimum} результата, ${s.rate}% успешных и положительный последний. При равном качестве сохраняется обычный порядок. Критичные задачи исключены.`,
            `AUTO compares up to ${s.window} ratings for the same project, category, role and kind. Promotion requires ${s.minimum} results, ${s.rate}% success and a positive latest result. Ties keep normal priority. Critical work is excluded.`,
          )}
        </p>
        <p>
          {t(
            "Успех кода требует интеграции с независимым ревью и тестами с первого раза. Отказ, доработка или откат снижают оценку. Замечание ISSUES от Codex приостанавливает повышение приоритета до решения. Анализ оцениваете вы. Strata может начать с пробного чтения 1–2 файлов. Оцените результат перед следующей пробой той же категории.",
            "Successful code needs integration, independent review and first-pass tests. Rejection, rework or rollback count against it. Codex ISSUES is provisional pending a decision. You rate analyses. Strata can start with a trial reading 1–2 files. Rate it before another trial in the same category.",
          )}
        </p>
        {samples.length ? (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    t("Проект", "Project"),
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
                    <td>{title(x.project)}</td>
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
                            : x.total < s.minimum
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
              "Проверенных оценок пока нет. Возможны пробные назначения Strata.",
              "No ratings yet. Strata trials may be assigned.",
            )}
          </small>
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
            {t("Оценить результаты анализа", "Rate analysis results")} ·{" "}
            {rated.filter((x) => !x.rating).length}
          </summary>
          {rated.map((x) => (
            <div className="super-line" key={x.task_id}>
              <button onClick={() => select(x.task_id)}>
                {title(x.project)} · {x.owner} · {x.title}
              </button>
              <span className="spacer" />
              {[1, -1].map((n) => (
                <button
                  key={n}
                  disabled={!manage}
                  aria-pressed={x.rating === n}
                  onClick={() =>
                    control("operator_rating", n, x.task_id, {
                      result_stamp: x.result_stamp,
                    })
                  }
                >
                  {n === 1 ? t("Полезно", "Useful") : t("Ошибки", "Needs work")}
                </button>
              ))}
              <small>{x.summary}</small>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

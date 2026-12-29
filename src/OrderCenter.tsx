import { useState } from "react";
import {
  ShieldCheck,
  ArrowRight,
  History,
  Undo2,
  ScanSearch,
  Check,
  AlertTriangle,
} from "lucide-react";
import { api, type Data, type T } from "./api";
import { useSnapshot, requestId } from "./centerApi";
import { CenterMessage, dateTime } from "./centerParts";
import { searchMatcher } from "./filter";
import { observations, type Observation } from "./orderModel";
import LocalOrder, { type LocalReport } from "./LocalOrder";
import "./order.css";

type Finding = {
  execution?: boolean;
  card: string;
  kind: string;
  version: number;
  updated: number;
  related?: string;
  related_version?: number;
  before?: string;
  after?: string;
  digest: string;
  marked: boolean;
};
type Decision = {
  card: string;
  id: string;
  at: number;
  kind: string;
  digest: string;
  inverse?: string;
  undone: number;
  can_undo: boolean;
  previous?: string;
  replacement?: string;
};
type Report = {
  local?: LocalReport;
  items: Finding[];
  truncated: boolean;
  history: Decision[];
  signature: string;
  advice?: {
    status: string;
    task: string;
    at: number;
    recommendations: string[];
  };
};
type Row = Observation & { proposal?: Finding; rank?: number };
type Params = {
  data: Data;
  project: string;
  query: string;
  t: T;
  select: (id: string) => void;
  open: (id: string, page: number) => void;
  manage: boolean;
  csrf: string;
  reload: () => Promise<void>;
};

export default function OrderCenter({
  data,
  project,
  query,
  t,
  select,
  open,
  manage,
  csrf,
  reload,
}: Params) {
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [tab, show] = useState("all");
  const p = data.projects.find((x) => x.id === project);
  const snapshot = useSnapshot<Report>(
    p && !p.archived ? "order/" + encodeURIComponent(p.id) : "",
    data.events[0]?.event_id,
    30000,
  );
  const local = useSnapshot<LocalReport>(
    !project ? "order/local/status" : "",
    data.events[0]?.event_id,
    30000,
  );
  const report = snapshot.data,
    advice = report?.advice;
  const tasks = new Map(data.tasks.map((x) => [x.task_id, x]));
  const names = new Map(data.projects.map((x) => [x.id, x.name]));
  const labels: Record<string, string> = {
    criteria: t("Нет критериев приёмки", "Missing acceptance criteria"),
    owner: t("Не выбран исполнитель", "No assignee"),
    duplicate: t("Совпадают заголовки", "Matching titles"),
    title: t("Лишние пробелы в заголовке", "Extra whitespace in title"),
    blocked: t("Карточка заблокирована", "Blocked card"),
    stale: t(
      "Нет событий больше пяти минут",
      "No events for over five minutes",
    ),
    failed: t("Запуск завершился ошибкой", "Run failed"),
    review: t("Ожидает независимого ревью", "Awaiting independent review"),
    waiting: t("Нет доступного исполнителя", "Waiting for a provider"),
    uncertain: t(
      "Исход запроса неизвестен · повтор заблокирован",
      "Request outcome unknown · retry blocked",
    ),
    dependency: t("Ожидает зависимость", "Waiting for dependency"),
    unknown: t("Связанная задача вне снимка", "Dependency outside snapshot"),
    git: t(
      "Нет проверенной ревизии для Strata",
      "No verified revision for Strata",
    ),
    quota: t("Проверьте свежесть лимита", "Check quota freshness"),
  };
  const now = Date.now() / 1000;
  const rows: Row[] = observations(data, project, now);
  for (const x of report?.items || []) {
    const rank = advice?.recommendations.indexOf(x.digest) ?? -1;
    if (x.execution || x.kind === "blocked") {
      const existing = rows.find(
        (y) => y.kind === x.kind && y.card === x.card && y.at === x.updated,
      );
      if (existing) {
        existing.rank = rank < 0 ? undefined : rank + 1;
        continue;
      }
      if (x.execution) continue;
    }
    rows.push({
      kind: x.kind,
      at: x.updated,
      project,
      card: x.card,
      related: x.related,
      urgent: x.kind === "blocked",
      evidence: "v" + x.version,
      proposal: x,
      rank: rank < 0 ? undefined : rank + 1,
    });
  }
  const match = searchMatcher(query);
  const found = rows.filter((x) =>
    match(
      x.project,
      names.get(x.project),
      labels[x.kind],
      x.card,
      x.card && tasks.get(x.card)?.title,
      x.evidence,
      x.related && tasks.get(x.related)?.title,
    ),
  );
  const groups = [
    ["all", t("Все", "All")],
    ["urgent", t("Требуют внимания", "Needs attention")],
    ["plan", t("Планирование", "Planning")],
    ["history", t("История", "History")],
  ];
  const planning = (x: Row) =>
    ["title", "duplicate", "owner", "criteria", "blocked"].includes(x.kind);
  const visible = found
    .filter(
      (x) =>
        tab === "all" ||
        (tab === "urgent" && x.urgent) ||
        (tab === "plan" && planning(x)),
    )
    .sort(
      (a, b) =>
        (a.rank ?? 100) - (b.rank ?? 100) ||
        Number(b.urgent) - Number(a.urgent),
    );
  const editable =
    manage && p && !p.archived && p.stage !== "PAUSED" && !snapshot.error;
  const history = (report?.history || []).filter((x) =>
    match(
      x.card,
      labels[x.kind],
      tasks.get(x.card)?.title,
      x.previous,
      x.replacement,
    ),
  );
  async function decide(
    action: "accept" | "undo" | "triage",
    digest: string,
    decision_id?: string,
  ) {
    if (pending || !editable) return;
    if (
      action === "triage" &&
      !confirm(
        t(
          "Отправить на Strata GPU только номера в списке, типы замечаний, стадии и возраст до 40 наблюдений?",
          "Send only list positions, issue types, stages and ages of up to 40 observations to Strata GPU?",
        ),
      )
    )
      return;
    setPending(true);
    setError("");
    try {
      await api(
        "order",
        { action, project, digest, decision_id, request_id: requestId() },
        csrf,
      );
      await reload();
      if (action === "undo") show("all");
    } catch {
      setError(
        t(
          "Операция не подтверждена. Сверьте версии и историю перед повтором.",
          "Operation not confirmed. Check versions and history before retrying.",
        ),
      );
    } finally {
      snapshot.refresh();
      setPending(false);
    }
  }
  return (
    <div className="order-center stack">
      <section className="card pad order-intro">
        <div className="row wrap">
          <ShieldCheck size={21} />
          <strong>
            {p?.name || t("Все активные проекты", "All active projects")}
          </strong>
          <span className="spacer" />
          <small>{t("Без автоматических правок", "No automatic edits")}</small>
        </div>
        <p>
          {p
            ? t(
                "Сверяйте данные перед изменением. Отметка дубля сохраняет обе карточки.",
                "Check the evidence before editing. A duplicate flag preserves both cards.",
              )
            : t(
                "Выберите проект, чтобы проверить карточки, получить рекомендации Strata и посмотреть историю изменений.",
                "Choose a project to inspect cards, ask Strata and view change history.",
              )}
        </p>
        <div className="row wrap order-tabs">
          {groups.map(
            ([id, label]) =>
              (id !== "history" || p) && (
                <button
                  key={id}
                  aria-pressed={tab === id}
                  onClick={() => show(id)}
                >
                  {id === "history" && <History size={15} />}
                  {label}{" "}
                  <b>
                    {id === "all"
                      ? found.length
                      : id === "urgent"
                        ? found.filter((x) => x.urgent).length
                        : id === "plan"
                          ? found.filter(planning).length
                          : history.length}
                  </b>
                </button>
              ),
          )}
        </div>
      </section>
      {p?.archived && <p>{t("Проект в архиве", "Archived project")}</p>}
      {p && !p.archived && (
        <CenterMessage
          pending={!report}
          error={snapshot.error}
          refresh={snapshot.refresh}
          t={t}
        />
      )}
      {tab !== "history" &&
        !p?.archived &&
        (project ? report?.local : local.data) && (
          <LocalOrder
            report={(project ? report?.local : local.data)!}
            tasks={tasks}
            t={t}
            project={project}
            select={select}
            query={query}
          />
        )}
      {error && <p role="alert">{error}</p>}
      {report?.truncated && (
        <small>
          {t(
            "Проверены первые 500 активных ручных карточек.",
            "Checked the first 500 active manual cards.",
          )}
        </small>
      )}
      {report && tab !== "history" && report.items.some((x) => !x.marked) && (
        <section className="card pad row wrap">
          <ScanSearch size={18} />
          <div className="spacer">
            <strong>Strata · Strata GPU</strong>
            <br />
            <small>
              {t(
                "До 40 замечаний. Без названий, исходников и облачных моделей.",
                "Up to 40 observations. No titles, sources or cloud models.",
              )}
            </small>
          </div>
          {advice && (
            <button
              disabled={!tasks.has(advice.task)}
              onClick={() => select(advice.task)}
            >
              {advice.status} · {dateTime(advice.at)}
            </button>
          )}
          {!p?.strata_allowed ? (
            <small>{t("Нет допуска Strata", "Strata not authorized")}</small>
          ) : (
            editable &&
            (!advice || ["FAILED", "CANCELLED"].includes(advice.status)) && (
              <button
                disabled={pending}
                onClick={() => decide("triage", report.signature)}
              >
                {t("Что проверить сначала?", "What to check first?")}
              </button>
            )
          )}
        </section>
      )}
      {tab === "history" ? (
        <section className="card">
          {history.map((x) => (
            <div key={x.id} className="order-line">
              <History size={16} />
              <div>
                <strong>
                  {x.inverse ? t("Отмена", "Undo") : labels[x.kind]} ·{" "}
                  {tasks.get(x.card)?.title || x.card}
                </strong>
                {x.previous && (
                  <div className="order-diff">
                    <del>{x.previous}</del> → <ins>{x.replacement}</ins>
                  </div>
                )}
                <small>
                  {dateTime(x.at)} · {x.id.slice(0, 8)}
                  {x.undone ? t(" · отменено", " · undone") : ""}
                </small>
              </div>
              {editable && x.can_undo && (
                <button
                  disabled={pending}
                  onClick={() => decide("undo", x.digest, x.id)}
                >
                  <Undo2 size={15} />
                  {t("Отменить правку", "Undo edit")}
                </button>
              )}
            </div>
          ))}
          {!history.length && (
            <p className="pad">{t("Нет записей", "No entries")}</p>
          )}
        </section>
      ) : (
        <section className="card">
          {visible.slice(0, 100).map((x, i) => {
            const f = x.proposal,
              task = x.card ? tasks.get(x.card) : undefined;
            return (
              <article className="order-line" key={f?.digest || i}>
                {x.urgent ? (
                  <AlertTriangle className="order-alert" size={17} />
                ) : (
                  <ScanSearch size={17} />
                )}
                <div>
                  <small>
                    {names.get(x.project) ||
                      x.project ||
                      t("Служба", "Service")}{" "}
                    · {x.evidence} {x.at > 0 && " · " + dateTime(x.at)}
                  </small>
                  <div>
                    <strong>{labels[x.kind]}</strong>
                    {x.rank && <b className="order-rank">Strata #{x.rank}</b>}
                  </div>
                  {task && (
                    <button
                      className="order-link"
                      onClick={() => select(task.task_id)}
                    >
                      {task.title} ↗
                    </button>
                  )}
                  {x.related && tasks.has(x.related) && (
                    <button
                      className="order-link"
                      onClick={() => select(x.related!)}
                    >
                      {tasks.get(x.related)?.title} · {x.related.slice(-6)} ↗
                    </button>
                  )}
                  {f?.before && (
                    <div className="order-diff">
                      <del>{f.before}</del> → <ins>{f.after}</ins>
                    </div>
                  )}
                </div>
                {!project ? (
                  <button
                    onClick={() => open(x.project, x.kind === "quota" ? 7 : 13)}
                  >
                    {t("Проверить", "Inspect")}
                    <ArrowRight size={14} />
                  </button>
                ) : f?.marked ? (
                  <small>
                    <Check size={14} />
                    {t("Отмечено", "Flagged")}
                  </small>
                ) : editable && f && ["title", "duplicate"].includes(f.kind) ? (
                  <button
                    disabled={
                      pending ||
                      task?.version !== f.version ||
                      (!!f.related &&
                        tasks.get(f.related)?.version !== f.related_version)
                    }
                    onClick={() => decide("accept", f.digest)}
                  >
                    {f.kind === "title"
                      ? t("Исправить пробелы", "Fix whitespace")
                      : t("Отметить сходство", "Flag match")}
                  </button>
                ) : x.kind === "git" ? (
                  <button onClick={() => open(project, 12)}>Git ↗</button>
                ) : null}
              </article>
            );
          })}
          {!visible.length && !snapshot.error && (!project || report) && (
            <p className="pad">
              {t(
                "По текущим фильтрам замечаний нет.",
                "No findings for this selection.",
              )}
            </p>
          )}
          {visible.length > 100 && (
            <small className="pad">
              {t(
                "Показаны первые 100. Уточните поиск.",
                "Showing the first 100. Narrow your search.",
              )}
            </small>
          )}
        </section>
      )}
    </div>
  );
}

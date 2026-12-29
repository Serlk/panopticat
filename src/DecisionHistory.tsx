import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";
import { useSnapshot } from "./centerApi";
import { dateTime } from "./centerParts";
import { EventOutput, type OutputLink } from "./labReplay";
import { searchMatcher } from "./filter";

const sections = {
  context: ["Контекст", "Context"],
  decision: ["Решение", "Decision"],
  rationale: ["Обоснование", "Rationale"],
  alternatives: ["Альтернативы", "Alternatives"],
  constraints: ["Ограничения", "Constraints"],
  consequences: ["Последствия", "Consequences"],
  revision: ["Пересмотр", "Revisions"],
} as const;
type Span = { kind: keyof typeof sections; line: number; end: number };
export type DecisionSource = {
  path: string;
  decision_cursor?: string;
  revision: string;
  digest: string;
  profile_version: number;
  status: "INDEXED" | "TOO_LARGE" | "LIMITED" | "UNAVAILABLE";
  freshness: string;
  preview: boolean;
  sections?: Span[];
  limited?: boolean;
};
export type DecisionPin = Pick<
  DecisionSource,
  "path" | "profile_version" | "revision"
> & { reference: string };
type PinProps = { pin?: DecisionPin; onPin: (pin?: DecisionPin) => void };
const changes = {
  CHANGED: ["Изменён", "Changed"],
  UNCHANGED: ["Без изменений", "Unchanged"],
  ADDED: ["Добавлен", "Added"],
  REMOVED: ["Удалён", "Removed"],
  AMBIGUOUS: ["Повтор заголовка", "Repeated heading"],
} as const;
type Publication = {
  version: number;
  revision: string;
  evidence?: {
    task_id: string;
    result_digest: string;
    reviewer: string;
    reviewed_at: number;
    integrated_at: number;
    test_at: number;
    review_event: number;
    integration_event: number;
    output: OutputLink;
  };
};

function ChangeEvidence({
  point,
  project,
  t,
}: {
  point: Publication;
  project: string;
  t: T;
}) {
  const proof = point.evidence;
  if (!proof)
    return (
      <small>
        v{point.version} ·{" "}
        {t("Нет подтверждённой связи с ревью", "No verified review link")}
      </small>
    );
  return (
    <section
      className="lab-history-copy"
      aria-label={
        t("Проверка изменения v", "Change evidence v") + point.version
      }
    >
      <strong>
        v{point.version} ·{" "}
        {t(
          "Изменение документа входило в проверенную задачу",
          "Document change included in a reviewed task",
        )}
      </strong>
      <small>
        {t("Задача ", "Task ")}
        <code title={proof.task_id}>{proof.task_id.slice(0, 8)}</code>
        {" · "}
        {t("Результат ", "Result ")}
        <code title={proof.result_digest}>
          {proof.result_digest.slice(0, 10)}
        </code>
      </small>
      <small>
        {t("Тест пройден", "Test passed")} · {dateTime(proof.test_at)}
      </small>
      <small>
        {t("Ревью", "Review")} #{proof.review_event} · {proof.reviewer} ·{" "}
        {dateTime(proof.reviewed_at)}
      </small>
      <small>
        {t("Интеграция", "Integration")} #{proof.integration_event} ·{" "}
        {dateTime(proof.integrated_at)}
      </small>
      <EventOutput project={project} link={proof.output} t={t} />
    </section>
  );
}

type Pair = {
  before: Publication;
  after: Publication;
  identical: boolean;
  limited: boolean;
  sections: Array<{
    kind: Span["kind"];
    change: keyof typeof changes;
    before: number[][];
    after: number[][];
  }>;
};
function ranges(points: number[][]) {
  return (
    points
      .map(([start, end]) => "L" + start + (start === end ? "" : "–" + end))
      .join(", ") || "—"
  );
}

function Comparison({
  project,
  doc,
  pin,
  onPin,
  t,
}: PinProps & { project: string; doc: DecisionSource; t: T }) {
  const active = useRef<AbortController | null>(null);
  const [data, setData] = useState<Pair>();
  const [state, setState] = useState<"idle" | "pending" | "open" | "error">(
    "idle",
  );
  useEffect(() => () => active.current?.abort(), []);
  const own = pin?.profile_version === doc.profile_version;
  const other = own ? undefined : pin;
  const ref = doc.decision_cursor;
  if (!ref) return null;
  async function compare() {
    active.current?.abort();
    setData(undefined);
    if (!ref || state === "open" || state === "pending") {
      setState("idle");
      return;
    }
    const request = new AbortController();
    active.current = request;
    setState("pending");
    try {
      const result = await api<Pair>(
        "lab/" + encodeURIComponent(project) + "/decision-comparison",
        undefined,
        "",
        request.signal,
        {
          "X-Decision-Reference": ref,
          ...(other ? { "X-Decision-Baseline": other.reference } : {}),
        },
      );
      if (request.signal.aborted) return;
      const [first, second] =
        other && other.profile_version > doc.profile_version
          ? [doc, other]
          : [other, doc];
      if (
        result.after.version !== second.profile_version ||
        result.after.revision !== second.revision ||
        result.before.version !==
          (first?.profile_version ?? doc.profile_version - 1) ||
        (first && result.before.revision !== first.revision)
      )
        throw Error();
      setData(result);
      setState("open");
    } catch {
      if (!request.signal.aborted) setState("error");
    }
  }
  return (
    <div className="lab-history-copy">
      <div className="row wrap">
        {(other || doc.profile_version > 1) && (
          <button
            type="button"
            onClick={compare}
            aria-expanded={state === "open"}
          >
            {state === "pending"
              ? t("Отменить сравнение", "Cancel comparison")
              : state === "open"
                ? t("Скрыть сравнение", "Hide comparison")
                : other
                  ? t("Сравнить с v", "Compare with v") + other.profile_version
                  : t(
                      "Сравнить с предыдущим профилем",
                      "Compare with previous profile",
                    )}
          </button>
        )}
        <button
          type="button"
          aria-pressed={own}
          onClick={() =>
            onPin(
              own
                ? undefined
                : {
                    path: doc.path,
                    profile_version: doc.profile_version,
                    revision: doc.revision,
                    reference: ref,
                  },
            )
          }
        >
          {own
            ? t("Снять закрепление", "Unpin")
            : t("Закрепить для сравнения", "Pin for comparison")}
        </button>
      </div>
      {state === "error" && (
        <small role="alert">
          {t(
            "Не удалось проверить обе версии. Обновите историю и выберите две версии с подтверждёнными документами.",
            "Unable to verify both versions. Refresh history and choose two profiles with verified documents.",
          )}
        </small>
      )}
      {data && (
        <section
          aria-label={t("Сравнение документа", "Document comparison")}
          className="lab-list"
        >
          <strong>
            <span title={data.before.revision}>
              v{data.before.version} · {data.before.revision.slice(0, 8)}
            </span>{" "}
            →{" "}
            <span title={data.after.revision}>
              v{data.after.version} · {data.after.revision.slice(0, 8)}
            </span>
          </strong>
          <small>
            {data.identical
              ? t("Файлы совпадают побайтово.", "Files are byte-identical.")
              : t(
                  "Файлы различаются. Сравнение учитывает заголовки и переводы строк.",
                  "Files differ. Comparison includes headings and line endings.",
                )}
          </small>
          {[data.before, data.after].map((point) => (
            <ChangeEvidence
              key={point.version}
              point={point}
              project={project}
              t={t}
            />
          ))}
          {data.limited ? (
            <small>
              {t(
                "Больше 24 разделов. Для сравнения доступен только файл целиком.",
                "More than 24 sections. Only whole-file equality is available.",
              )}
            </small>
          ) : !data.sections.length ? (
            <small>
              {t("Нет распознанных разделов.", "No recognized sections.")}
            </small>
          ) : (
            <div className="lab-plugin-metrics">
              {data.sections.map((row) => (
                <div key={row.kind}>
                  <div className="row wrap">
                    <strong>
                      {t(sections[row.kind][0], sections[row.kind][1])}
                    </strong>
                    <span>
                      {t(changes[row.change][0], changes[row.change][1])}
                    </span>
                  </div>
                  <small>
                    {ranges(row.before)} → {ranges(row.after)}
                  </small>
                </div>
              ))}
            </div>
          )}
          {data.sections.some((r) => r.change === "AMBIGUOUS") && (
            <small>
              {t(
                "Для повторяющихся разделов показаны только позиции.",
                "Only positions are shown for repeated sections.",
              )}
            </small>
          )}
        </section>
      )}
    </div>
  );
}

type Preview = { revision: string; status: string; content?: string };
function Source({
  doc,
  project,
  t,
  pin,
  onPin,
}: PinProps & {
  doc: DecisionSource;
  project: string;
  t: T;
}) {
  const [selected, select] = useState<Span>();
  const request = useSnapshot<Preview>(
    selected && doc.preview
      ? "project-files/" +
          encodeURIComponent(project) +
          "?" +
          new URLSearchParams({
            path: doc.path,
            revision: doc.revision,
            decision_profile: String(doc.profile_version),
          })
      : "",
    0,
    0,
    12000,
  );
  const preview = request.data;
  const text =
    selected &&
    !request.error &&
    preview?.status === "TEXT" &&
    preview.revision === doc.revision
      ? preview.content
          ?.split(/\r\n?|\n/)
          .slice(selected.line - 1, selected.end)
          .join("\n")
      : undefined;
  return (
    <article className="lab-record">
      <strong>{doc.path}</strong>
      <small title={doc.revision}>
        Git · {doc.revision.slice(0, 12)} · {t("Профиль", "Profile")} v
        {doc.profile_version} ·{" "}
        <span title={doc.digest}>blob {doc.digest.slice(0, 12)}</span>
      </small>
      {doc.status !== "INDEXED" ? (
        <small>
          {doc.status === "TOO_LARGE"
            ? t("Документ больше 64 КиБ.", "Document exceeds 64 KiB.")
            : doc.status === "LIMITED"
              ? t(
                  "Достигнут лимит чтения документов.",
                  "Document read limit reached.",
                )
              : t("Разделы недоступны.", "Sections unavailable.")}
        </small>
      ) : !doc.sections?.length ? (
        <small>
          {t(
            "Стандартные заголовки не найдены.",
            "No standard headings found.",
          )}
        </small>
      ) : (
        <>
          {!doc.preview && (
            <small>
              {doc.freshness === "STALE"
                ? t(
                    "HEAD изменился. Указаны строки прежней ревизии.",
                    "HEAD changed. Line numbers refer to the earlier revision.",
                  )
                : t(
                    "Исторический профиль. Доступны ссылки на строки.",
                    "Historical profile. Line references only.",
                  )}
            </small>
          )}
          <div className="row wrap">
            {doc.sections.map((span) => {
              const label =
                t(sections[span.kind][0], sections[span.kind][1]) +
                " · L" +
                span.line +
                (span.end === span.line ? "" : "–" + span.end);
              return doc.preview ? (
                <button
                  type="button"
                  key={span.line}
                  aria-pressed={selected === span}
                  className={selected === span ? "accent" : undefined}
                  onClick={() => select(span === selected ? undefined : span)}
                >
                  {label}
                </button>
              ) : (
                <code key={span.line}>{label}</code>
              );
            })}
          </div>
          {doc.limited && (
            <small>
              {t(
                "Показаны первые 24 раздела.",
                "Showing the first 24 sections.",
              )}
            </small>
          )}
          {selected && (
            <div className="lab-event-output" aria-live="polite">
              {text !== undefined ? (
                <pre>{text}</pre>
              ) : (
                <small>
                  {request.error || preview
                    ? t(
                        "Снимок недоступен. Обновите историю.",
                        "Snapshot unavailable. Refresh history.",
                      )
                    : t("Читаю раздел…", "Reading section…")}
                </small>
              )}
            </div>
          )}
        </>
      )}
      <Comparison
        project={project}
        doc={doc}
        pin={pin}
        onPin={onPin}
        t={t}
        key={(pin?.reference ?? "") + "-" + doc.decision_cursor}
      />
    </article>
  );
}

export function DecisionHistory({
  docs,
  project,
  query,
  t,
  pin,
  onPin,
}: PinProps & {
  docs: DecisionSource[];
  project: string;
  query: string;
  t: T;
}) {
  const title = t("Архитектурные решения", "Architecture decisions");
  const matches = searchMatcher(query);
  const visible = docs.filter((doc) =>
    matches(
      title,
      doc.path,
      doc.revision,
      doc.digest,
      ...(doc.sections ?? []).flatMap((span) => sections[span.kind]),
    ),
  );
  if (!visible.length) return null;
  return (
    <section aria-label={title} className="lab-list">
      <h3>{title}</h3>
      <small className="lab-caption">
        {t(
          "Разделы документов из Git. Принятие решения проверяйте по истории ревью.",
          "Document sections from Git. Check the review history for acceptance.",
        )}
      </small>
      {pin && docs.some((d) => d.path === pin.path) && (
        <small>
          {t("Закреплён профиль", "Pinned profile")} v{pin.profile_version} ·{" "}
          {pin.path}.{" "}
          {t(
            "Выберите другой срез в ленте или вернитесь к последним событиям.",
            "Choose a different event cut or return to the latest events.",
          )}
        </small>
      )}
      {visible.map((doc) => (
        <Source
          key={doc.path}
          doc={doc}
          project={project}
          t={t}
          pin={pin?.path === doc.path ? pin : undefined}
          onPin={onPin}
        />
      ))}
    </section>
  );
}

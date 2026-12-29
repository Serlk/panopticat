import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { Search, ArrowUpRight, Cpu } from "lucide-react";
import { api, type Project, type T } from "./api";
import { Picker, projectOptions } from "./Picker";
import { useSnapshot } from "./centerApi";
import "./memory.css";
const Semantic = lazy(() => import("./Semantic"));
const VectorMap = lazy(() => import("./VectorMap"));

type Power = { field: string; watts: number; metric_hp: number };
type Quantity = { field: string; unit: string; value: number };
type Hit = {
  local_digest?: string;
  linked?: boolean;
  quantity?: Quantity;
  suggestion?: Power | Quantity;
  power?: Power;
  excerpt?: string;
  kind: string;
  text: string;
  path?: string;
  line?: number;
  end_line?: number;
  task?: string;
  commit?: string;
  scope?: string;
  match: string;
  evidence?: {
    cosine: number | null;
    lexical: number | null;
    fusion: number;
    before_evidence: number;
    preferred_kind: boolean;
  };
  status?: string;
};
type Answer = {
  status:
    | "ANSWER"
    | "LIST"
    | "EXTRACT"
    | "INSUFFICIENT"
    | "UNVERIFIED"
    | "OFFLINE"
    | "DENIED";
  more?: boolean;
  count?: number;
  partial?: boolean;
  text?: string;
  citations?: { path: string; line: number; end_line: number; quote: string }[];
};
type Report = {
  embedding?: {
    profile: string;
    strategy: string;
    evidence_rerank: boolean;
    reranker?: {
      backend: string;
      ms: number;
      input: number;
      kept: number;
    } | null;
    space: string;
  };
  local_source?: boolean;
  source_kind?: "folder";
  local_stale?: boolean;
  route?: {
    strata: "SKIPPED" | "OFFLINE" | "ATTEMPTED" | "REPLIED" | "DENIED";
    result: string;
  };
  answer?: Answer;
  working: boolean;
  power_query: boolean;
  project: string;
  revision: string;
  mode: string;
  indexed: number;
  total: number;
  limited: boolean;
  knowledge_stale: boolean;
  untrusted_matches: Hit[];
};
type Props = {
  proposals?: import("./RagComparison").Proposal[];
  map: boolean;
  projects: Project[];
  current: string;
  locked: boolean;
  t: T;
  csrf: string;
  choose: (project: string) => void;
  select: (id: string) => void;
};
function Measurement({ hit, t }: { hit: Hit; t: T }) {
  const fact = hit.power ?? hit.quantity ?? hit.suggestion;
  if (!fact) return null;
  const lang = t("ru-RU", "en-US");
  return (
    <div className="memory-power">
      {hit.suggestion && (
        <small>{t("Возможное совпадение", "Possible match")}</small>
      )}
      {"metric_hp" in fact ? (
        <>
          <strong>
            {fact.metric_hp.toLocaleString(lang)} {t("л. с.", "metric hp")}
          </strong>
          <span>
            {(fact.watts / 1000).toLocaleString(lang, {
              maximumFractionDigits: 6,
            })}{" "}
            {t("кВт", "kW")}
          </span>
        </>
      ) : (
        <strong>
          {fact.value.toLocaleString(lang, { maximumFractionDigits: 6 })}{" "}
          {fact.unit}
        </strong>
      )}
      <small>
        <code>{fact.field}</code>
      </small>
    </div>
  );
}
function Source({
  pid,
  rev,
  hit,
  t,
}: {
  pid: string;
  rev: string;
  hit: Hit;
  t: T;
}) {
  const preview = useSnapshot<{
    revision: string;
    status: string;
    content?: string;
  }>(
    "project-files/" +
      encodeURIComponent(pid) +
      "?" +
      new URLSearchParams({ path: hit.path!, revision: rev }),
  );
  const line = hit.line || 1;
  const start = Math.max(0, line - 5);
  if (
    preview.error ||
    (preview.data &&
      (preview.data.status !== "TEXT" || preview.data.revision !== rev))
  )
    return (
      <small role="alert">
        {t(
          "Файл недоступен или версия изменилась. Повторите поиск.",
          "File unavailable or revision changed. Search again.",
        )}
      </small>
    );
  return (
    <pre>
      {preview.data?.content
        ?.split("\n")
        .slice(start, (hit.end_line || line) + 7)
        .map((s, i) => (
          <span key={i} className={start + i + 1 === line ? "focus-line" : ""}>
            {start + i + 1} {s.slice(0, 320)}
            {"\n"}
          </span>
        )) || "…"}
    </pre>
  );
}

function Grounded({ data, t }: { data: Report; t: T }) {
  const answer = data.answer;
  if (!answer) return null;
  const notices = {
    DENIED: t(
      "У Strata нет доступа к проекту.",
      "Strata has no project grant.",
    ),
    OFFLINE: t(
      "Strata недоступна или занята. Ниже локальные совпадения.",
      "Strata unavailable or busy. Showing local matches.",
    ),
    UNVERIFIED: t(
      "Цитаты не подтверждают имя, значение или формулировку ответа. Ответ скрыт.",
      "The citation, technical name, value or claim could not be verified. Answer withheld.",
    ),
    INSUFFICIENT: t(
      "В найденных источниках недостаточно данных для ответа.",
      "Insufficient evidence in the retrieved sources.",
    ),
  };
  if (answer.status === "LIST" || answer.status === "EXTRACT")
    return (
      <section className="memory-answer">
        <strong>
          {answer.status === "LIST" && answer.count !== undefined
            ? answer.text ||
              t("Разных названий в источниках", "Distinct names in sources") +
                " — " +
                (answer.partial ? t("не менее ", "at least ") : "") +
                answer.count
            : answer.status === "LIST"
              ? t("В найденных источниках", "In the retrieved sources")
              : t("Данные из таблицы", "Table entries")}
        </strong>
        {answer.more && (
          <small>
            {t(
              "Показана часть списка. Уточните запрос.",
              "Partial list. Narrow your search.",
            )}
          </small>
        )}
        {answer.citations?.map((c, i) =>
          answer.status === "LIST" && !data.working && !data.local_source ? (
            <details key={i}>
              <summary>
                {c.quote}{" "}
                <small>
                  {c.path} · {c.line}
                </small>
              </summary>
              <LazySource
                pid={data.project}
                rev={data.revision}
                hit={{ ...c, text: c.quote, kind: "doc", match: "citation" }}
                t={t}
              />
            </details>
          ) : (
            <div key={i}>
              <p>{c.quote}</p>
              <small>
                {c.path} · {c.line}
              </small>
            </div>
          ),
        )}
      </section>
    );
  if (answer.status !== "ANSWER")
    return <p className="memory-notice">{notices[answer.status]}</p>;
  return (
    <section className="memory-answer">
      <strong>
        {t("Ответ по источникам", "Answer from sources")} · Strata
      </strong>
      <p>{answer.text}</p>
      <small>
        {t(
          "Сверены цитаты. Проверьте вывод модели.",
          "Quotes matched. Verify the interpretation.",
        )}
      </small>
      {answer.citations?.map((c, i) => (
        <details key={i}>
          <summary>
            {c.path} · {c.line}
            {c.end_line > c.line ? "–" + c.end_line : ""}
          </summary>
          <blockquote>{c.quote}</blockquote>
          <LazySource
            pid={data.project}
            rev={data.revision}
            hit={{ ...c, text: c.quote, kind: "code", match: "citation" }}
            t={t}
          />
        </details>
      ))}
    </section>
  );
}

function Lookup({
  proposals,
  pid,
  t,
  csrf,
  select,
  folder,
}: Props & { pid: string; folder: boolean }) {
  const [query, setQuery] = useState(""),
    [action, setAction] = useState("search"),
    [agent, setAgent] = useState("codex");
  const [profile, setProfile] = useState("");
  const [details, expand] = useState(false);
  const [generating, generateNow] = useState(false);
  const [automatic, setAutomatic] = useState(true);
  const [working, setWorking] = useState(false);
  const [data, setData] = useState<Report>(),
    [pending, wait] = useState(false),
    [error, fail] = useState(false);
  const controller = useRef<AbortController | null>(null);
  function reset() {
    controller.current?.abort();
    setData(undefined);
    fail(false);
    wait(false);
  }
  useLayoutEffect(() => () => controller.current?.abort(), []);
  const filters = [
    ["search", t("Все источники", "All sources")],
    ["context", t("Контекст", "Context")],
    ["related", t("Связанные", "Related")],
    ["decisions", t("Решения", "Decisions")],
    ["similar_issues", t("Ошибки", "Failures")],
    ["skills", t("Навыки", "Skills")],
  ];
  const types: Record<string, string> = {
    doc: t("Документация", "Docs"),
    decision: t("Решение", "Decision"),
    code: t("Код", "Code"),
    issue: t("Ошибка", "Failure"),
    task: t("Задача", "Task"),
    card: t("Карточка", "Card"),
    skill: t("Навык", "Skill"),
    commit: t("Коммит", "Commit"),
  };
  async function run(semantic: boolean, local = working, generate = false) {
    if (!query.trim() || pending) return;
    reset();
    const c = new AbortController();
    controller.current = c;
    generateNow(generate);
    wait(true);
    try {
      const r = await api<Report>(
        "memory/" + encodeURIComponent(pid),
        {
          query: query.trim(),
          explain: true,
          embedding_profile: profile || undefined,
          action,
          agent,
          semantic,
          generate,
          auto_answer:
            !folder &&
            automatic &&
            !generate &&
            !semantic &&
            !local &&
            action === "search",
          working: local,
          limit: 12,
        },
        csrf,
        c.signal,
      );
      if (!c.signal.aborted && r.project === pid) {
        if (Boolean(r.working) !== local) fail(true);
        else setData(r);
      }
    } catch {
      if (!c.signal.aborted) fail(true);
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  return (
    <>
      <form
        className="memory-input"
        onSubmit={(ev) => {
          ev.preventDefault();
          void run(false);
        }}
      >
        <input
          aria-label={t("Запрос к памяти", "Memory query")}
          type="search"
          autoFocus
          maxLength={240}
          value={query}
          onChange={(ev) => {
            reset();
            setQuery(ev.target.value);
          }}
          placeholder={t("Что найти в этом проекте?", "Search this project")}
        />
        <button disabled={pending || !query.trim()}>
          <Search size={15} />
          {t("Найти", "Find")}
        </button>
        <button
          type="button"
          className="memory-semantic"
          disabled={pending || !query.trim()}
          onClick={() => void run(true)}
        >
          <Cpu size={15} />
          {t("По смыслу", "Semantic")}
        </button>
        {!folder && action === "search" && !working && (
          <button
            type="button"
            disabled={pending || !query.trim()}
            onClick={() => void run(true, false, true)}
          >
            {t("Спросить Strata", "Ask Strata")}
          </button>
        )}
      </form>
      {!folder && action === "search" && !working && (
        <label className="memory-local">
          <input
            type="checkbox"
            checked={automatic}
            onChange={(ev) => {
              setAutomatic(ev.target.checked);
              reset();
            }}
          />
          {t(
            "Автоответы Strata по разрешённым файлам HEAD",
            "Automatic Strata answers from permitted HEAD files",
          )}
        </label>
      )}
      <div className="memory-filters">
        {filters
          .filter(([v]) => !folder || !["skills", "similar_issues"].includes(v))
          .map(([v, label]) => (
            <button
              type="button"
              key={v}
              aria-pressed={action === v}
              onClick={() => {
                reset();
                setWorking(false);
                setAction(v);
              }}
            >
              {label}
            </button>
          ))}
        {!folder && (
          <Picker
            value={agent}
            options={[
              { value: "codex", label: "Codex" },
              { value: "kimi", label: "Kimi" },
            ]}
            onChange={(v) => {
              reset();
              setAgent(v);
            }}
            t={t}
            label={t("Навыки агента", "Agent skills")}
          />
        )}
      </div>
      {!folder && (action === "search" || action === "context") && (
        <label className="memory-local">
          <input
            type="checkbox"
            checked={working}
            onChange={(e) => {
              reset();
              setWorking(e.target.checked);
            }}
          />
          {t(
            "Рабочая копия · файлы из HEAD с локальными правками",
            "Working copy · HEAD files with local edits",
          )}
        </label>
      )}
      <div className="row wrap">
        <button
          type="button"
          aria-expanded={details}
          onClick={() => expand(!details)}
        >
          <Cpu size={15} />
          {t("Семантика", "Semantics")}
        </button>
        {profile && !details && (
          <button
            type="button"
            onClick={() => {
              reset();
              setProfile("");
            }}
          >
            {profile} ×
          </button>
        )}
        {data?.embedding && (
          <small>
            {data.embedding.profile} · {data.embedding.strategy}
            {data.embedding.reranker
              ? " · " +
                data.embedding.reranker.backend +
                " · " +
                data.embedding.reranker.input +
                " → " +
                data.embedding.reranker.kept +
                " · " +
                data.embedding.reranker.ms +
                " ms"
              : data.embedding.evidence_rerank
                ? " · " + t("отбор свидетельств", "evidence selection")
                : ""}
          </small>
        )}
      </div>
      {details && (
        <Suspense fallback={<small>…</small>}>
          <Semantic
            proposals={proposals}
            profile={profile}
            changeProfile={(v) => {
              reset();
              setProfile(v);
            }}
            pid={pid}
            csrf={csrf}
            t={t}
            query={query}
            agent={agent}
            select={select}
          />
        </Suspense>
      )}
      <div role="status" className="memory-state">
        {pending ? (
          <>
            {generating
              ? t(
                  "Ищу источники и жду Strata…",
                  "Retrieving sources and waiting for Strata…",
                )
              : t("Поиск по локальному снимку…", "Searching local snapshot…")}
            <button type="button" onClick={reset}>
              {t("Отменить", "Cancel")}
            </button>
          </>
        ) : error ? (
          t(
            "Проект недоступен, занят или изменился. Проверьте доступ и повторите поиск.",
            "Project unavailable, busy or changed. Check access and retry.",
          )
        ) : data ? (
          <>
            <code>
              {data.source_kind === "folder"
                ? t("Снимок папки · ", "Folder snapshot · ") +
                  data.revision.slice(0, 10)
                : data.local_source && !data.working
                  ? t("Локальный документ", "Local document")
                  : (data.working
                      ? t("Правки поверх ", "Edits on ")
                      : "HEAD ") + data.revision.slice(0, 10)}
            </code>
            <span>
              {data.mode === "NPU"
                ? t("Текст + NPU", "Text + NPU")
                : data.mode === "CACHE"
                  ? t("Текст + кэш NPU", "Text + NPU cache")
                  : data.mode === "BUSY"
                    ? t("NPU занят · только текст", "NPU busy · text only")
                    : data.mode === "OFFLINE"
                      ? t(
                          "NPU недоступен · только текст",
                          "NPU offline · text only",
                        )
                      : t("Текстовый поиск", "Text search")}
            </span>
            {data.route && (
              <span>
                Strata ·{" "}
                {
                  {
                    SKIPPED: t("без вызова", "not called"),
                    OFFLINE: t("недоступна", "unavailable"),
                    DENIED: t("нет допуска", "not permitted"),
                    ATTEMPTED: t("попытка без ответа", "attempted, no reply"),
                    REPLIED: t("ответ получен", "replied"),
                  }[data.route.strata]
                }
              </span>
            )}
            {data.local_stale && (
              <span role="alert">
                {t(
                  "Закреплённый документ изменён или недоступен",
                  "Pinned document changed or unavailable",
                )}
              </span>
            )}
            <span>
              {t("Векторы", "Vectors")} {data.indexed}/{data.total}
            </span>
            {data.limited && (
              <span>{t("Частичная выборка", "Partial sample")}</span>
            )}
            {data.knowledge_stale && (
              <span>
                {t("Знания требуют сверки", "Knowledge needs review")}
              </span>
            )}
          </>
        ) : working ? (
          t(
            "Только локальные файлы. Новые пути только по закреплённому снимку. Без облака и сохранения векторов.",
            "Local files only. New paths require a pinned snapshot. No cloud or vector storage.",
          )
        ) : (
          t(
            "Enter распознаёт вопросы. «По смыслу» использует локальный NPU без Strata.",
            "Enter recognizes questions. Semantic uses the local NPU without Strata.",
          )
        )}
      </div>
      {data && (
        <div className="memory-results">
          <Grounded data={data} t={t} />
          {data.power_query && !data.untrusted_matches.some((h) => h.power) && (
            <div className="memory-notice">
              <p>
                {t(
                  "В выборке нет явного значения мощности для этого запроса.",
                  "No explicit power value found for this query in the sample.",
                )}
              </p>
              {!folder &&
                !working &&
                (action === "search" || action === "context") && (
                  <button
                    type="button"
                    onClick={() => {
                      setWorking(true);
                      void run(false, true);
                    }}
                  >
                    {t("Проверить рабочую копию", "Check working copy")}
                  </button>
                )}
            </div>
          )}
          {!data.answer &&
            !data.power_query &&
            !data.untrusted_matches.length && (
              <p>
                {t(
                  "В текущей выборке совпадений нет.",
                  "No matches in this sample.",
                )}
              </p>
            )}
          {data.answer?.status !== "LIST" &&
            data.untrusted_matches.map((hit, i) => (
              <article key={i}>
                <div className="row wrap">
                  <b>{types[hit.kind]}</b>
                  <small>
                    {hit.scope || hit.status || hit.commit?.slice(0, 10)}
                  </small>
                  <span className="spacer" />
                  <small>
                    {hit.match === "text"
                      ? t("Текст", "Text")
                      : hit.match === "both"
                        ? t("Текст и смысл", "Text and meaning")
                        : t("Смысл", "Meaning")}
                  </small>
                </div>
                {hit.evidence && (
                  <details>
                    <summary>{t("Почему найдено", "Why this matched")}</summary>
                    <small>
                      {t("Текст и признаки", "Lexical and features")}{" "}
                      {hit.evidence.lexical?.toFixed(3) ?? "—"} · cos{" "}
                      {hit.evidence.cosine?.toFixed(3) ?? "—"} ·{" "}
                      {t("Суммарный балл", "Fusion score")}{" "}
                      {hit.evidence.fusion.toFixed(3)} ·{" "}
                      {t("Место до отбора", "Initial rank")}{" "}
                      {hit.evidence.before_evidence ?? "—"}
                    </small>
                  </details>
                )}
                <Measurement hit={hit} t={t} />
                <p>{hit.text}</p>
                {hit.task && (
                  <button
                    type="button"
                    onClick={() => {
                      select(hit.task!);
                    }}
                  >
                    {t("Открыть задачу", "Open task")}{" "}
                    <ArrowUpRight size={14} />
                  </button>
                )}
                {hit.path && (
                  <details>
                    <summary>
                      {hit.path} · {hit.line}{" "}
                      {hit.local_digest &&
                        " · SHA-256 " + hit.local_digest.slice(0, 10)}{" "}
                      {hit.linked && t(" · по связи ID", " · ID link")}
                      {hit.end_line && hit.end_line !== hit.line
                        ? "–" + hit.end_line
                        : ""}
                    </summary>
                    {data.working || hit.local_digest ? (
                      <pre>{hit.excerpt || hit.text}</pre>
                    ) : (
                      <LazySource
                        hit={hit}
                        pid={pid}
                        rev={data.revision}
                        t={t}
                      />
                    )}
                  </details>
                )}
              </article>
            ))}
        </div>
      )}
    </>
  );
}
function LazySource(props: Parameters<typeof Source>[0]) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const details = ref.current!.closest("details")!;
    const sync = () => setOpen(details.open);
    sync();
    details.addEventListener("toggle", sync);
    return () => details.removeEventListener("toggle", sync);
  }, []);
  return <div ref={ref}>{open && <Source {...props} />}</div>;
}
type FolderStatus = {
  project: string;
  state: "OFF" | "ON" | "STALE" | "REMOVED";
  token: string;
  engineering: boolean;
  index?: { total: number; skipped: number; checked: number } | null;
};
function FolderControl({
  project,
  csrf,
  t,
  change,
}: {
  project: Project;
  csrf: string;
  t: T;
  change: (on: boolean) => void;
}) {
  const [status, set] = useState<FolderStatus>();
  const [error, fail] = useState(false);
  const [busy, wait] = useState(false);
  const [confirm, ask] = useState(false);
  const [engineering, docs] = useState(false);
  const request = useRef<AbortController | null>(null);
  async function send(action: "inspect" | "enable" | "disable") {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    wait(true);
    fail(false);
    ask(false);
    try {
      const r = await api<FolderStatus>(
        "folder-index/" + encodeURIComponent(project.id),
        {
          action,
          engineering: action === "enable" && engineering,
          token: action === "inspect" ? undefined : status?.token,
        },
        csrf,
        c.signal,
      );
      if (c.signal.aborted || r.project !== project.id) return;
      if (r.state === "REMOVED") {
        set(undefined);
        docs(false);
        change(false);
        void send("inspect");
        return;
      }
      set(r);
      change(r.state === "ON");
    } catch {
      if (!c.signal.aborted) {
        fail(true);
        change(false);
        set(undefined);
      }
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  useLayoutEffect(() => {
    void send("inspect");
    return () => request.current?.abort();
  }, [
    project.id,
    csrf,
    project.folder_index,
    project.memory_allowed,
    project.stage,
  ]);
  const on = status?.state === "ON";
  const remove = on || status?.state === "STALE";
  return (
    <section
      className="folder-control"
      aria-label={t("Локальная индексация", "Local indexing")}
    >
      <div>
        <strong>
          {t("Папка без Git", "Folder without Git")} · {project.name}
        </strong>
        <p>
          {error
            ? t(
                "Индексация недоступна. Проверьте владельца папки, права и состояние проекта.",
                "Indexing unavailable. Check directory ownership, permissions and project state.",
              )
            : status?.state === "STALE"
              ? t(
                  "Привязка устарела. Удалите прежний индекс.",
                  "Stale binding. Remove the old index.",
                )
              : on
                ? t(
                    "Поиск по текущим файлам на этом устройстве. Доступ агентов не изменён.",
                    "Search current files on this device. Agent access is unchanged.",
                  )
                : t(
                    "Искать в коде и документах этой папки через Panopticat и локальный сокет Clipling. Без передачи в облако и Strata.",
                    "Search code and documents through Panopticat and the local Clipling socket. Nothing goes to cloud providers or Strata.",
                  )}
        </p>
        {on && status?.engineering && (
          <small>
            {t(
              "Включены документы .engineering",
              "Includes .engineering documents",
            )}{" "}
            ·{" "}
          </small>
        )}
        {confirm && !remove && (
          <label className="memory-local">
            <input
              type="checkbox"
              checked={engineering}
              onChange={(ev) => docs(ev.target.checked)}
            />
            {t(
              "Включить Markdown из .engineering",
              "Include Markdown from .engineering",
            )}
          </label>
        )}
        {status?.index && (
          <small>
            {t("Файлов в снимке", "Files in snapshot")} · {status.index.total} ·{" "}
            {t("Пропущено файлов или папок", "Files or folders skipped")} ·{" "}
            {status.index.skipped}
          </small>
        )}
        {confirm && (
          <p>
            <code>{project.root}</code> ·{" "}
            {remove
              ? t(
                  "Локальный индекс будет удалён. Файлы останутся на месте.",
                  "Remove the local index and keep the original files.",
                )
              : t(
                  "Программы вашей учётной записи смогут искать фрагменты через локальный сокет.",
                  "Apps running under your account can request excerpts through the local socket.",
                )}
          </p>
        )}
      </div>
      <div className="row wrap">
        {status && !confirm && (
          <button disabled={busy} onClick={() => ask(true)}>
            {remove
              ? t("Отключить и удалить индекс", "Disable and remove index")
              : t("Включить локальный поиск", "Enable local search")}
          </button>
        )}
        {confirm && (
          <>
            <button
              disabled={busy}
              onClick={() => void send(remove ? "disable" : "enable")}
            >
              {remove
                ? t("Удалить индекс", "Remove index")
                : t("Индексировать папку", "Index folder")}
            </button>
            <button onClick={() => ask(false)}>{t("Отмена", "Cancel")}</button>
          </>
        )}
        {!confirm && (error || on) && (
          <button disabled={busy} onClick={() => void send("inspect")}>
            {t("Обновить статус", "Refresh status")}
          </button>
        )}
      </div>
    </section>
  );
}
export default function Memory(props: Props) {
  return <ProjectMemory key={props.current} {...props} />;
}
function ProjectMemory(props: Props) {
  const { t, projects, current: pid, locked, map, choose } = props;
  const p = projects.find((x) => x.id === pid);
  const [active, setActive] = useState(false);
  const folder = !!p && !p.archived && !!(p.folder_index || p.folder_candidate);
  const empty = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    empty.current?.querySelector("input")?.focus();
  }, [pid]);
  return (
    <section
      className="memory-page"
      aria-label={t("Память проекта", "Project memory")}
    >
      {folder && p && (
        <FolderControl project={p} csrf={props.csrf} t={t} change={setActive} />
      )}
      {p &&
      (folder ? active : (p.memory_allowed ?? p.allowed)) &&
      !p.archived ? (
        map ? (
          <Suspense fallback={<small>…</small>}>
            <VectorMap
              key={pid + ":" + p.revision + ":" + p.profile_version}
              pid={pid}
              csrf={props.csrf}
              t={t}
              preview={(hit, rev) => (
                <LazySource
                  hit={{ ...hit, kind: "code", text: "", match: "map" }}
                  pid={pid}
                  rev={rev}
                  t={t}
                />
              )}
            />
          </Suspense>
        ) : (
          <Lookup
            key={pid + ":" + p.revision + ":" + p.profile_version}
            {...props}
            folder={folder}
            pid={pid}
          />
        )
      ) : folder ? null : (
        <div className="memory-empty" ref={empty}>
          <strong>
            {pid
              ? t("Файлы проекта недоступны", "Project files unavailable")
              : t("Выберите проект", "Choose a project")}
          </strong>
          <span>
            {t(
              "Поиск и карта используют только файлы выбранного проекта.",
              "Search and the map use only files from the selected project.",
            )}
          </span>
          {!locked && (
            <Picker
              t={t}
              label={t("Проект для поиска", "Search project")}
              value=""
              onChange={choose}
              options={projectOptions(
                projects.filter(
                  (x) =>
                    !x.archived &&
                    (x.folder_candidate ||
                      x.folder_index ||
                      (x.memory_allowed ?? x.allowed)),
                ),
              )}
            />
          )}
        </div>
      )}
    </section>
  );
}

import { useLayoutEffect, useRef, useState } from "react";
import { BookOpen, Search, X, ArrowUpRight, Cpu } from "lucide-react";
import { api, type Project, type T } from "./api";
import { Picker, projectOptions } from "./Picker";
import { useSnapshot } from "./centerApi";
import "./memory.css";

type Hit = {
  kind: string;
  text: string;
  path?: string;
  line?: number;
  task?: string;
  commit?: string;
  scope?: string;
  match: string;
  status?: string;
};
type Report = {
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
  projects: Project[];
  current: string;
  locked: boolean;
  t: T;
  csrf: string;
  close: () => void;
  select: (project: string, id: string) => void;
};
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
        .slice(start, line + 7)
        .map((s, i) => (
          <span key={i} className={start + i + 1 === line ? "focus-line" : ""}>
            {start + i + 1} {s.slice(0, 320)}
            {"\n"}
          </span>
        )) || "…"}
    </pre>
  );
}

function Lookup({ pid, t, csrf, select, close }: Props & { pid: string }) {
  const [query, setQuery] = useState(""),
    [action, setAction] = useState("search"),
    [agent, setAgent] = useState("codex");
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
  async function run(semantic: boolean) {
    if (!query.trim() || pending) return;
    reset();
    const c = new AbortController();
    controller.current = c;
    wait(true);
    try {
      const r = await api<Report>(
        "memory/" + encodeURIComponent(pid),
        { query: query.trim(), action, agent, semantic, limit: 12 },
        csrf,
        c.signal,
      );
      if (!c.signal.aborted && r.project === pid) setData(r);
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
      </form>
      <div className="memory-filters">
        {filters.map(([v, label]) => (
          <button
            type="button"
            key={v}
            aria-pressed={action === v}
            onClick={() => {
              reset();
              setAction(v);
            }}
          >
            {label}
          </button>
        ))}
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
      </div>
      <div role="status" className="memory-state">
        {pending ? (
          <>
            {t("Поиск по локальному снимку…", "Searching local snapshot…")}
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
            <code>{data.revision.slice(0, 10)}</code>
            <span>
              {data.mode === "NPU"
                ? t("Текст + NPU", "Text + NPU")
                : data.mode === "BUSY"
                  ? t("NPU занят · только текст", "NPU busy · text only")
                  : data.mode === "OFFLINE"
                    ? t(
                        "NPU недоступен · только текст",
                        "NPU offline · text only",
                      )
                    : t("Текстовый поиск", "Text search")}
            </span>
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
        ) : (
          t(
            "Enter ищет по тексту. Поиск по смыслу использует локальный NPU. Без облака.",
            "Enter searches text. Semantic search uses the local NPU. No cloud calls.",
          )
        )}
      </div>
      {data && (
        <div className="memory-results">
          {!data.untrusted_matches.length && (
            <p>
              {t(
                "В текущей выборке совпадений нет.",
                "No matches in this sample.",
              )}
            </p>
          )}
          {data.untrusted_matches.map((hit, i) => (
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
              <p>{hit.text}</p>
              {hit.task && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    select(pid, hit.task!);
                  }}
                >
                  {t("Открыть задачу", "Open task")} <ArrowUpRight size={14} />
                </button>
              )}
              {hit.path && (
                <details>
                  <summary>
                    {hit.path} · {hit.line}
                  </summary>
                  <LazySource hit={hit} pid={pid} rev={data.revision} t={t} />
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
export default function Memory(props: Props) {
  const { t, projects, current, locked, close } = props;
  const [pid, set] = useState(current);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const p = projects.find((x) => x.id === pid);
  return (
    <dialog
      ref={dialog}
      className="memory-dialog"
      aria-label={t("Память проекта", "Project memory")}
      onCancel={close}
    >
      <div className="row wrap">
        <BookOpen size={19} />
        <strong>{t("Память проекта", "Project memory")}</strong>
        <span className="spacer" />
        <Picker
          t={t}
          label={t("Проект для поиска", "Search project")}
          options={projectOptions(
            projects.filter(
              (x) => !x.archived && (x.memory_allowed ?? x.allowed),
            ),
          )}
          disabled={locked}
          value={pid}
          onChange={set}
        />
        <button
          type="button"
          aria-label={t("Закрыть", "Close")}
          onClick={close}
        >
          <X size={16} />
        </button>
      </div>
      {p && (p.memory_allowed ?? p.allowed) && !p.archived ? (
        <Lookup
          key={pid + ":" + p.revision + ":" + p.profile_version}
          {...props}
          pid={pid}
        />
      ) : (
        <p>
          {t(
            "Выберите проект с доступом к файлам. Поиск ограничен выбранным проектом.",
            "Choose a project with file access. Search stays within this project.",
          )}
        </p>
      )}
    </dialog>
  );
}

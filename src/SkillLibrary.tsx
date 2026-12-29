import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Copy, Cpu, RefreshCw, Search, X } from "lucide-react";
import { api, type Project, type T } from "./api";
import { searchMatcher } from "./filter";
import { Picker } from "./Picker";
import "./skillLibrary.css";

type Agent = "codex" | "kimi";
type Item = {
  name: string;
  description: string;
  scope: Agent | "shared";
  origin: "project" | "type" | "builtin" | "common";
  digest: string;
  bytes: number;
  agents: string[];
};
type Coverage = {
  agent: Agent;
  category: string;
  status: "COVERED" | "GAP" | "BLOCKED";
  skills: string[];
};
type ProjectCatalog = {
  id: string;
  status: "READY" | "BLOCKED" | "INVALID" | "ARCHIVED";
  items: Item[];
  coverage: Coverage[];
};
type ScanMode = "OFF" | "LOCAL" | "CODEX";
type Automation = {
  mode: ScanMode;
  generation: number;
  method: "NPU" | "EXACT" | null;
  elapsed_ms: number | null;
  state: string;
  checked_at: number | null;
  next_at: number | null;
  enabled: boolean;
};
type Pair = {
  left: string;
  right: string;
  sources: (Pick<Item, "name" | "description" | "digest" | "scope"> & {
    project: string;
  })[];
  score: number;
  method: "NPU" | "CACHE" | "EXACT";
  status: string;
  verdict?: string;
  reason?: string;
  task_id?: string;
};
type Snapshot = {
  checked_at: number;
  skills: number;
  vectors: number;
  queue_ms?: number;
  passed: number;
  shortlisted: number;
  threshold: number;
};
type Matrix = {
  tp: number;
  fp: number;
  fn: number;
  precision: number | null;
  recall: number | null;
};
type Evaluation = {
  cases: number;
  filter: Matrix;
  shortlist: Matrix;
  lost_to_cap: number;
  sample: string;
  space: string;
  checked_at: number;
};
type Page = {
  prefilter?: Snapshot | null;
  projects: ProjectCatalog[];
  next: string | null;
  automation: Automation;
  pairs: Pair[];
  global_skills?: string[];
};
type Catalog = Omit<Page, "next"> & { partial: boolean };
type Target = Pick<Coverage, "agent" | "category">;
type Reading = { item: Item; target: Target };
type Text = {
  name: string;
  instructions: string;
  digest: string;
  dependencies: string[];
};
type Matches = { mode: string; matches: Item[] };

const endpoint = "skill-library";
const maxPages = 64;
const agents: Record<Agent, string> = { codex: "Codex", kimi: "Kimi" };
const categoryNames: Record<string, [string, string]> = {
  architecture: ["Архитектура", "Architecture"],
  complex_implementation: ["Сложная реализация", "Complex implementation"],
  routine_implementation: ["Реализация", "Implementation"],
  debugging: ["Отладка", "Debugging"],
  reverse_engineering: ["Обратная разработка", "Reverse engineering"],
  decompilation: ["Декомпиляция", "Decompilation"],
  source_analysis: ["Анализ исходников", "Source analysis"],
  binary_analysis: ["Анализ бинарных файлов", "Binary analysis"],
  log_analysis: ["Анализ журналов", "Log analysis"],
  research: ["Исследование", "Research"],
  testing: ["Тестирование", "Testing"],
  documentation: ["Документация", "Documentation"],
  asset_creation: ["Создание ресурсов", "Asset creation"],
  optimization: ["Оптимизация", "Optimization"],
  security_review: ["Проверка безопасности", "Security review"],
  infrastructure: ["Инфраструктура", "Infrastructure"],
  final_review: ["Итоговое ревью", "Final review"],
  integration: ["Интеграция", "Integration"],
};
function categoryName(category: string, t: T) {
  const label = categoryNames[category];
  return label ? t(...label) : category;
}
function coverageName(status: Coverage["status"], t: T) {
  return {
    COVERED: t("Покрыто", "Covered"),
    GAP: t("Пробел", "Gap"),
    BLOCKED: t("Ограничено", "Blocked"),
  }[status];
}
function statusName(status: ProjectCatalog["status"], t: T) {
  return {
    READY: t("Доступен", "Available"),
    BLOCKED: t("Ограничен", "Restricted"),
    INVALID: t(
      "Проверьте профиль и файлы навыков",
      "Check profile and skill files",
    ),
    ARCHIVED: t("В архиве", "Archived"),
  }[status];
}
function originName(origin: Item["origin"], t: T) {
  return {
    project: t("Проект", "Project"),
    type: t("Тип проекта", "Project type"),
    builtin: t("Встроенный", "Built-in"),
    common: t("Общая библиотека", "Shared library"),
  }[origin];
}
function searchMode(mode: string, t: T) {
  const labels: Record<string, string> = {
    EXACT: t("Точное совпадение", "Exact match"),
    TEXT: t("По тексту", "Text match"),
    CACHE: t("Кэш NPU", "NPU cache"),
    BUSY: t("По тексту · NPU занят", "Text match · NPU busy"),
    OFFLINE: t("По тексту · NPU недоступен", "Text match · NPU offline"),
  };
  return labels[mode] ?? mode;
}
function reviewStatus(status: string, t: T) {
  const labels: Record<string, string> = {
    OFF: t("Выключено", "Disabled"),
    WAITING: t("Ожидает обхода", "Waiting for scan"),
    SCANNING: t("Поиск дублей", "Scanning for duplicates"),
    PARTIAL: t("Проверена часть каталога", "Catalog sampled"),
    INTERRUPTED: t("Обход прерван", "Scan interrupted"),
    READY: t("Обход завершён", "Scan complete"),
    OFFLINE: t("NPU недоступен", "NPU offline"),
    ERROR: t("Обход завершён с ошибкой", "Scan failed"),
    LOCAL: t("Найдено локально", "Found locally"),
    QUEUED: t("Ревью в очереди", "Review queued"),
    RUNNING: t("На ревью", "Under review"),
    COMPLETED: t("Ревью завершено", "Review complete"),
    FAILED: t("Ошибка ревью", "Review failed"),
    CANCELLED: t("Ревью отменено", "Review cancelled"),
    WAITING_FOR_PROVIDER: t("Ожидает Codex", "Waiting for Codex"),
    SHARE_CANDIDATE: t("Кандидат в общие навыки", "Shared skill candidate"),
    KEEP_SEPARATE: t("Оставить раздельными", "Keep separate"),
    NEEDS_CONTEXT: t("Нужен контекст", "Needs context"),
    SAME_PURPOSE: t("Совпадает назначение", "Same purpose"),
    DIFFERENT_CONSTRAINTS: t("Разные ограничения", "Different constraints"),
    DIFFERENT_PURPOSE: t("Разное назначение", "Different purposes"),
    INSUFFICIENT_EVIDENCE: t("Недостаточно данных", "Insufficient evidence"),
  };
  return labels[status] ?? status;
}
function targetKey(target: Target) {
  return `${target.agent}:${target.category}`;
}
function itemKey(item: Item) {
  return `${item.scope}/${item.name}/${item.digest}`;
}
function matchesItem(query: string, item: Item, t: T) {
  return searchMatcher(query)(
    item.name,
    item.description,
    item.scope,
    item.origin,
    originName(item.origin, t),
  );
}

async function listCatalog(project: string, csrf: string, signal: AbortSignal) {
  const projects = new Map<string, ProjectCatalog>();
  const cursors = new Set<string>();
  let after: string | null = null;
  let first:
    | Pick<Page, "prefilter" | "automation" | "pairs" | "global_skills">
    | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page: Page = await api<Page>(
      endpoint,
      { action: "list", ...(project ? { project } : after ? { after } : {}) },
      csrf,
      signal,
    );
    first ??= {
      prefilter: page.prefilter,
      automation: page.automation,
      pairs: page.pairs,
      ...(!project ? { global_skills: page.global_skills } : {}),
    };
    for (const entry of page.projects) {
      if (!project || entry.id === project) projects.set(entry.id, entry);
    }
    after = page.next;
    if (project || !after || cursors.has(after)) break;
    cursors.add(after);
  }
  if (!first) throw new Error("Missing skill catalog");
  return {
    ...first,
    projects: [...projects.values()],
    partial: !project && !!after,
  };
}

function Summary({ catalog, t }: { catalog: ProjectCatalog; t: T }) {
  const covered = catalog.coverage.filter((r) => r.status === "COVERED").length;
  const gaps = catalog.coverage.filter((r) => r.status === "GAP").length;
  const blocked = catalog.coverage.length - covered - gaps;
  if (catalog.status !== "READY")
    return <small>{statusName(catalog.status, t)}</small>;
  return (
    <span className="skill-library-summary">
      <span>
        {catalog.items.length} {t("навыков", "skills")}
      </span>
      <span>
        {t("Покрыто", "Covered")} <b>{covered}</b>
      </span>
      <span data-gaps={gaps > 0}>
        {t("Пробелы", "Gaps")} <b>{gaps}</b>
      </span>
      {blocked > 0 && (
        <span>
          {t("Ограничено", "Blocked")} <b>{blocked}</b>
        </span>
      )}
    </span>
  );
}

function SkillItem({ item, t, open }: { item: Item; t: T; open?: () => void }) {
  return (
    <li className="skill-library-item">
      <div>
        <b>{item.name}</b>
        <small>
          {originName(item.origin, t)} ·{" "}
          {item.scope === "shared"
            ? t("Для обоих", "Shared")
            : agents[item.scope]}
        </small>
        <p>{item.description}</p>
        {!open && ["type", "project"].includes(item.origin) && (
          <details>
            <summary>SHA-256</summary>
            <code>{item.digest}</code>
          </details>
        )}
      </div>
      {open && (
        <button
          type="button"
          onClick={open}
          aria-label={`${t("Открыть навык", "Open skill")} ${item.name}`}
        >
          {t("Открыть", "Open")}
        </button>
      )}
    </li>
  );
}

function SkillReader({
  selection,
  project,
  csrf,
  close,
  t,
}: {
  selection: Reading;
  project: string;
  csrf: string;
  close: () => void;
  t: T;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [detail, setDetail] = useState<Text>();
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const { item, target } = selection;
  useEffect(() => {
    const element = dialog.current;
    const controller = new AbortController();
    element?.showModal();
    api<Text>(
      endpoint,
      {
        action: "read",
        project,
        agent: target.agent,
        category: target.category,
        name: item.name,
        digest: item.digest,
      },
      csrf,
      controller.signal,
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.name !== item.name) setFailed(true);
        else setDetail(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      element?.close();
    };
  }, [csrf, item, project, target]);

  async function copy() {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(detail.instructions);
      setNotice(t("Скопировано", "Copied"));
    } catch {
      const element = dialog.current;
      if (!element?.open) return;
      const focused = document.activeElement;
      const field = document.createElement("textarea");
      field.className = "skill-library-clipboard";
      field.value = detail.instructions;
      field.readOnly = true;
      element.append(field);
      try {
        field.select();
        setNotice(
          document.execCommand("copy")
            ? t("Скопировано", "Copied")
            : t("Выделите текст для копирования", "Select the text to copy"),
        );
      } catch {
        setNotice(
          t("Выделите текст для копирования", "Select the text to copy"),
        );
      } finally {
        field.remove();
        if (focused instanceof HTMLElement) focused.focus();
      }
    }
  }

  return (
    <dialog
      className="skill-library-reader"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <h2 id={title}>{item.name}</h2>
          <small>
            {agents[target.agent]} · {categoryName(target.category, t)} ·{" "}
            {(detail?.digest ?? item.digest).slice(0, 12)}
          </small>
        </div>
        {detail && (
          <button type="button" onClick={() => void copy()}>
            <Copy size={15} />
            {t("Копировать", "Copy")}
          </button>
        )}
        <button
          type="button"
          aria-label={t("Закрыть", "Close")}
          onClick={close}
        >
          <X size={16} />
        </button>
      </header>
      {failed ? (
        <p role="alert">
          {t(
            "Навык недоступен или его версия изменилась. Обновите каталог.",
            "The skill is unavailable or has changed. Refresh the catalog.",
          )}
        </p>
      ) : detail ? (
        <>
          {detail.dependencies.length > 0 && (
            <small>
              {t("Зависимости", "Dependencies")} ·{" "}
              {detail.dependencies.join(", ")}
            </small>
          )}
          <pre tabIndex={0}>{detail.instructions}</pre>
          {notice && <small role="status">{notice}</small>}
        </>
      ) : (
        <p role="status">
          {t("Загрузка инструкции…", "Loading instructions…")}
        </p>
      )}
    </dialog>
  );
}

function ProjectSkills({
  catalog,
  csrf,
  t,
  query,
  updateQuery,
}: {
  catalog: ProjectCatalog;
  csrf: string;
  t: T;
  query: string;
  updateQuery: (value: string) => void;
}) {
  const [configuration, configure] = useState("");
  const [reading, read] = useState<Reading>();
  const [result, setResult] = useState<Matches>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const search = useRef<AbortController>(undefined);
  const targets = catalog.coverage.filter((row) => row.status !== "BLOCKED");
  const target =
    targets.find((row) => targetKey(row) === configuration) ??
    targets.find(
      (row) =>
        row.agent === "codex" && row.category === "routine_implementation",
    ) ??
    targets[0];
  const textItems = catalog.items.filter((item) => matchesItem(query, item, t));
  const items = result?.matches ?? textItems;

  useEffect(() => () => search.current?.abort(), []);
  function clearSearch() {
    search.current?.abort();
    setResult(undefined);
    setFailed(false);
    setPending(false);
  }
  async function find(event: FormEvent) {
    event.preventDefault();
    if (!query.trim() || !target || pending) return;
    clearSearch();
    const controller = new AbortController();
    search.current = controller;
    setPending(true);
    try {
      const matches = await api<Matches>(
        endpoint,
        {
          action: "search",
          project: catalog.id,
          agent: target.agent,
          category: target.category,
          query: query.trim(),
        },
        csrf,
        controller.signal,
      );
      if (!controller.signal.aborted) setResult(matches);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  function reader(item: Item) {
    const allowed =
      target && item.agents.includes(target.agent)
        ? target
        : !result
          ? targets.find((candidate) => item.agents.includes(candidate.agent))
          : undefined;
    return allowed && (() => read({ item, target: allowed }));
  }

  return (
    <>
      <Summary catalog={catalog} t={t} />
      <form
        className="skill-library-search"
        onSubmit={(event) => void find(event)}
      >
        <label>
          <Search size={16} />
          <input
            type="search"
            value={query}
            maxLength={240}
            placeholder={t(
              "Имя, описание или задача",
              "Name, description, or task",
            )}
            aria-label={t("Поиск по навыкам", "Search skills")}
            onChange={(event) => {
              clearSearch();
              updateQuery(event.target.value);
            }}
          />
        </label>
        <Picker
          t={t}
          disabled={!targets.length}
          label={t("Агент и категория", "Agent and category")}
          value={target ? targetKey(target) : ""}
          onChange={(value) => {
            clearSearch();
            configure(value);
          }}
          options={targets.map((row) => ({
            value: targetKey(row),
            label: `${agents[row.agent]} · ${categoryName(row.category, t)}`,
          }))}
        />
        <button type="submit" disabled={pending || !target || !query.trim()}>
          <Cpu size={16} />
          {pending ? t("Поиск…", "Searching…") : t("Поиск NPU", "NPU search")}
        </button>
      </form>
      <details className="skill-library-coverage">
        <summary>
          {t(
            "Покрытие по категориям и агентам",
            "Coverage by category and agent",
          )}
        </summary>
        <div className="skill-library-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Категория", "Category")}</th>
                <th scope="col">{t("Агент", "Agent")}</th>
                <th scope="col">{t("Покрытие", "Coverage")}</th>
                <th scope="col">{t("Навыки", "Skills")}</th>
              </tr>
            </thead>
            <tbody>
              {catalog.coverage.map((row) => (
                <tr key={targetKey(row)}>
                  <td>{categoryName(row.category, t)}</td>
                  <td>{agents[row.agent]}</td>
                  <td data-coverage={row.status}>
                    {coverageName(row.status, t)}
                  </td>
                  <td>{row.skills.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      {failed && (
        <p role="alert">
          {t(
            "Семантический поиск недоступен. Показаны совпадения по тексту.",
            "Semantic search is unavailable. Showing text matches.",
          )}
        </p>
      )}
      {result && (
        <div className="skill-library-heading">
          <p role="status">
            {t("Способ поиска", "Search mode")} · {searchMode(result.mode, t)}
          </p>
          <button type="button" onClick={clearSearch}>
            {t("Вернуться к фильтру", "Return to filter")}
          </button>
        </div>
      )}
      {items.length > 0 ? (
        <ul className="skill-library-list">
          {items.map((item) => (
            <SkillItem
              key={itemKey(item)}
              item={item}
              t={t}
              open={reader(item)}
            />
          ))}
        </ul>
      ) : (
        <p role={pending ? "status" : undefined}>
          {t("Навыки по запросу не найдены", "No matching skills")}
        </p>
      )}
      {reading && (
        <SkillReader
          selection={reading}
          project={catalog.id}
          csrf={csrf}
          close={() => read(undefined)}
          t={t}
        />
      )}
    </>
  );
}

function PairEvaluation({
  scan,
  csrf,
  t,
}: {
  scan: Snapshot;
  csrf: string;
  t: T;
}) {
  const [report, setReport] = useState<Evaluation>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef<AbortController>(undefined);
  useEffect(() => () => request.current?.abort(), []);
  const pct = (n: number | null) =>
    n === null ? "—" : Math.round(n * 1000) / 10 + "%";
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setReport(undefined);
    setError(false);
    try {
      const data = new FormData(event.currentTarget);
      const cases = JSON.parse(String(data.get("labels")));
      if (!Array.isArray(cases) || cases.length < 2 || cases.length > 48)
        throw new Error();
      const labels = cases.map(({ a, b, similar }) => {
        if (
          ![a, b].every(
            (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x),
          ) ||
          typeof similar !== "boolean"
        )
          throw new Error();
        return { a, b, similar };
      });
      const result = await api<Evaluation>(
        endpoint,
        {
          action: "evaluate",
          checked_at: scan.checked_at,
          sample: {
            independent: data.has("consent"),
            rights_verified: data.has("consent"),
            cases: labels,
          },
        },
        csrf,
        controller.signal,
      );
      if (result.checked_at !== scan.checked_at) throw new Error();
      if (!controller.signal.aborted) setReport(result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <div>
      <p className="skill-library-meta">
        {t("Навыков в обходе", "Skills scanned")} <b>{scan.skills}</b> ·{" "}
        {t("Вычислено векторов", "Vectors computed")} <b>{scan.vectors}</b>
        <br />
        {t("Прошли порог", "Pairs meeting threshold")} ({scan.threshold}){" "}
        <b>{scan.passed}</b> · {t("В списке", "Shortlisted")}{" "}
        <b>{scan.shortlisted}</b>
      </p>
      <details className="skill-library-coverage">
        <summary>
          {t(
            "Проверить пропуски на своей выборке",
            "Check misses on your sample",
          )}
        </summary>
        <p>
          {t(
            "Используйте от 2 до 48 пар из этого обхода с независимыми метками обоих классов. Укажите SHA-256 разных версий одной области. Точные копии исключены. Повторных запросов к моделям нет.",
            "Use 2–48 independently labelled pairs from this scan, including both classes. Use distinct version hashes in the same scope. Exact copies are excluded. No additional model calls.",
          )}
        </p>
        <form
          onSubmit={submit}
          onChange={() => {
            setReport(undefined);
            setError(false);
          }}
        >
          <textarea
            name="labels"
            aria-label={t("Пары навыков в JSON", "Skill pairs as JSON")}
            rows={4}
            maxLength={16000}
            required
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            placeholder={'[{"a":"SHA-256","b":"SHA-256","similar":true}, …]'}
          />
          <label>
            <input type="checkbox" name="consent" required disabled={busy} />
            {t(
              "Выборка разрешена и размечена независимо от результатов поиска и Codex.",
              "I have permission to use this sample and labels independent of search and Codex.",
            )}
          </label>
          <button type="submit" disabled={busy}>
            {t("Рассчитать локально", "Evaluate locally")}
          </button>
        </form>
        {error && (
          <p role="alert">
            {t(
              "Проверьте формат, версии, область, отсутствие повторов и обновите каталог.",
              "Check format, versions, scope and duplicates, then refresh the catalog.",
            )}
          </p>
        )}
        {report && (
          <div role="status">
            <p>
              {t("Пар в выборке", "Labelled pairs")} {report.cases} ·{" "}
              {t(
                "Пропущено из-за лимита списка",
                "Missed due to shortlist limit",
              )}{" "}
              {report.lost_to_cap}
            </p>
            <div className="skill-library-table">
              <table>
                <thead>
                  <tr>
                    {[
                      ["Этап", "Stage"],
                      ["Найдено верно", "True matches"],
                      ["Ложные", "False matches"],
                      ["Пропуски", "Missed"],
                      ["Точность", "Precision"],
                      ["Полнота", "Recall"],
                    ].map(([ru, en]) => (
                      <th key={en}>{t(ru, en)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(["filter", "shortlist"] as const).map((key) => {
                    const m = report[key];
                    return (
                      <tr key={key}>
                        <th>
                          {key === "filter"
                            ? t("Порог", "Threshold")
                            : t("Список", "Shortlist")}
                        </th>
                        <td>{m.tp}</td>
                        <td>{m.fp}</td>
                        <td>{m.fn}</td>
                        <td>{pct(m.precision)}</td>
                        <td>{pct(m.recall)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <small>
              {t("Выборка", "Sample")} {report.sample.slice(0, 12)} ·{" "}
              {t("Пространство", "Space")} {report.space.slice(0, 12)}
            </small>
          </div>
        )}
      </details>
    </div>
  );
}

function ReviewQueue({
  scan,
  automation,
  pairs,
  csrf,
  global,
  refresh,
  openTask,
  t,
}: {
  scan?: Snapshot | null;
  automation: Automation;
  pairs: Pair[];
  csrf: string;
  global: boolean;
  refresh: () => void;
  openTask: (key: string) => boolean;
  t: T;
}) {
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const operation = useRef<AbortController>(undefined);
  useEffect(() => () => operation.current?.abort(), []);
  const mode = automation.mode ?? (automation.enabled ? "CODEX" : "OFF");
  async function switchMode(next: ScanMode) {
    if (
      next === "CODEX" &&
      !window.confirm(
        t(
          "Разрешить отправку Codex до одной пары кратких описаний навыков в сутки? Для каждой пары будут проверяться разрешения проектов. Результат — рекомендация к объединению.",
          "Allow up to one pair of brief skill descriptions to be sent to Codex each day? Project permissions are checked for every pair. The result is a merge recommendation.",
        ),
      )
    )
      return;
    const controller = new AbortController();
    operation.current = controller;
    setSaving(true);
    setNotice("");
    try {
      const response = await api<Automation>(
        endpoint,
        { action: "configure", mode: next, generation: automation.generation },
        csrf,
        controller.signal,
      );
      if (response.mode !== next || response.enabled !== (next === "CODEX"))
        throw new Error("Unexpected automation state");
      if (!controller.signal.aborted) refresh();
    } catch {
      if (!controller.signal.aborted)
        setNotice(
          t(
            "Настройка не изменена. Обновите каталог и проверьте режим.",
            "Setting unchanged. Refresh the catalog and check the mode.",
          ),
        );
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }
  const formatTime = (time: number | null) =>
    time === null
      ? "—"
      : new Date(time * 1000).toLocaleString(t("ru-RU", "en-GB"));

  return (
    <section className="skill-library-review">
      <div className="skill-library-heading">
        <h2>{t("Похожие навыки", "Similar skills")}</h2>
        {global && (
          <>
            {mode !== "LOCAL" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void switchMode("LOCAL")}
              >
                {mode === "CODEX"
                  ? t("Перейти на локальный поиск", "Switch to local search")
                  : t("Включить локальный поиск", "Enable local search")}
              </button>
            )}
            {mode !== "CODEX" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void switchMode("CODEX")}
              >
                {t("Включить проверку Codex", "Enable Codex review")}
              </button>
            )}
            {mode !== "OFF" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void switchMode("OFF")}
              >
                {t("Выключить обход", "Disable scan")}
              </button>
            )}
          </>
        )}
      </div>
      <p className="skill-library-meta">
        <b>
          {mode === "LOCAL"
            ? t("Только локальный поиск", "Local search only")
            : mode === "CODEX"
              ? t("Поиск и проверка Codex", "Search and Codex review")
              : t("Ежедневный обход выключен", "Daily scan disabled")}
        </b>
        {mode !== "OFF" && (
          <>
            {" "}
            ·{" "}
            {automation.state === "LOCAL"
              ? t("Обход завершён", "Scan complete")
              : reviewStatus(automation.state, t)}
          </>
        )}
        {automation.method && (
          <>
            {" "}
            ·{" "}
            {automation.method === "NPU"
              ? "NPU"
              : t("Только точные копии", "Exact copies only")}
          </>
        )}
        {automation.checked_at != null && (
          <>
            <br />
            {t("Последний запуск", "Last start")} ·{" "}
            {formatTime(automation.checked_at)}
          </>
        )}
        {automation.elapsed_ms != null && (
          <>
            <br />
            {t("Время обхода", "Scan duration")} · {automation.elapsed_ms}{" "}
            {t("мс", "ms")}
          </>
        )}
        {global && scan?.queue_ms != null && (
          <>
            {" "}
            ·{" "}
            {t(
              "включая ожидание и обработку NPU",
              "including NPU queue and processing",
            )}{" "}
            {scan.queue_ms} {t("мс", "ms")}
          </>
        )}
        {mode !== "OFF" && (
          <>
            <br />
            {t("Следующий обход", "Next scan")} ·{" "}
            {automation.next_at
              ? formatTime(automation.next_at)
              : t("Когда служба свободна", "When service is idle")}
          </>
        )}
      </p>
      <p className="skill-library-meta">
        {mode === "CODEX"
          ? t(
              "До одной пары кратких описаний в сутки. Точные копии и закрытые для Codex пары остаются локально.",
              "Up to one pair of short descriptions per day. Exact copies and restricted pairs stay local.",
            )
          : mode === "LOCAL"
            ? t(
                "Описания остаются на устройстве. Без NPU проверяются только точные копии.",
                "Descriptions stay on this device. Without the NPU, only exact copies are detected.",
              )
            : t(
                "Локальный поиск сравнивает навыки на устройстве. Отправка описаний в Codex требует отдельного подтверждения.",
                "Local search compares skills on this device. Sharing descriptions with Codex requires separate consent.",
              )}
      </p>
      {global && scan && (
        <PairEvaluation key={scan.checked_at} scan={scan} csrf={csrf} t={t} />
      )}
      {notice && <p role="status">{notice}</p>}
      {pairs.length > 0 ? (
        <ul className="skill-library-list">
          {pairs.map((pair) => (
            <li
              key={`${pair.left}/${pair.right}/${pair.method}/${pair.task_id ?? ""}`}
              className="skill-library-item"
            >
              <div>
                <b>
                  {pair.left} ↔ {pair.right}
                </b>
                <small>
                  {pair.method} · {t("Сходство", "Similarity")}{" "}
                  {pair.score.toLocaleString(t("ru-RU", "en-US"), {
                    maximumFractionDigits: 3,
                  })}{" "}
                  · {reviewStatus(pair.status, t)}
                </small>
                {pair.verdict && <p>{reviewStatus(pair.verdict, t)}</p>}
                {pair.reason && <small>{reviewStatus(pair.reason, t)}</small>}
                <details>
                  <summary>
                    {t("Сравнить описания", "Compare descriptions")}
                  </summary>
                  {pair.sources.map((s) => (
                    <p key={s.project + "/" + s.name}>
                      <b>
                        {s.project} · {s.name}
                      </b>
                      <small>
                        {s.scope} · SHA-256 {s.digest.slice(0, 12)}
                      </small>
                      {s.description}
                    </p>
                  ))}
                  <small>
                    {t(
                      "Для общего навыка проверьте обе инструкции, зависимости и ограничения. Владелец подключает проверенную версию отдельно в каждом проекте.",
                      "Check both instructions, dependencies and restrictions. The owner pins the reviewed version in each project separately.",
                    )}
                  </small>
                </details>
              </div>
              {pair.task_id && (
                <button
                  type="button"
                  onClick={() => {
                    if (!openTask(pair.task_id!))
                      setNotice(
                        t(
                          "Задача отсутствует в текущем снимке.",
                          "The task is missing from this snapshot.",
                        ),
                      );
                  }}
                >
                  {t("Открыть ревью", "Open review")}
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "Пары для проверки пока не найдены.",
            "No candidate pairs found yet.",
          )}
        </p>
      )}
      <small>
        {t(
          "Смена режима сохраняет суточный интервал и историю проверок. Решение об объединении остаётся за владельцем.",
          "Changing modes preserves the daily interval and review history. The owner decides whether to merge.",
        )}
      </small>
    </section>
  );
}

function ProjectOverview({
  catalog,
  label,
  query,
  choose,
  t,
}: {
  catalog: ProjectCatalog;
  label: string;
  query: string;
  choose: (pid: string) => void;
  t: T;
}) {
  const [expanded, setExpanded] = useState(false);
  const projectMatches = searchMatcher(query)(label, catalog.id);
  const matches = projectMatches
    ? catalog.items
    : catalog.items.filter((item) => matchesItem(query, item, t));
  if (!projectMatches && !matches.length) return null;
  return (
    <details
      className="skill-library-project"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <b>{label}</b>
        <Summary catalog={catalog} t={t} />
      </summary>
      {expanded && (
        <>
          <button type="button" onClick={() => choose(catalog.id)}>
            {t("Перейти к проекту", "Open project catalog")}
          </button>
          {matches.length > 0 && (
            <ul className="skill-library-list">
              {matches.map((item) => (
                <SkillItem key={itemKey(item)} item={item} t={t} />
              ))}
            </ul>
          )}
        </>
      )}
    </details>
  );
}

export default function SkillLibrary({
  t,
  project,
  projects,
  locked,
  csrf,
  choose,
  openTask,
}: {
  t: T;
  project: string;
  projects: Project[];
  locked: boolean;
  csrf: string;
  choose: (pid: string) => void;
  openTask: (key: string) => boolean;
}) {
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    project: string;
    data?: Catalog;
    reviewError?: true;
    error?: true;
  }>();
  const name = (id: string) =>
    projects.find((entry) => entry.id === id)?.name || id;
  const current = snapshot?.project === project ? snapshot : undefined;
  const scoped = current?.data?.projects.find((entry) => entry.id === project);
  const globalSkills =
    current?.data?.global_skills?.filter(searchMatcher(query)) ?? [];
  const refresh = () => {
    setSnapshot(undefined);
    setReload((count) => count + 1);
  };

  useEffect(() => {
    if (locked && !project) return;
    const controller = new AbortController();
    listCatalog(project, csrf, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ project, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSnapshot({ project, error: true });
      });
    return () => controller.abort();
  }, [csrf, locked, project, reload]);

  // The existing SSE stream only invalidates the small review projection.
  // Never page through the full catalog again on each scan event.
  const loaded = !!current?.data;
  useEffect(() => {
    if (!loaded || (locked && !project)) return;
    let timer: number | undefined;
    let active: AbortController | undefined;
    function invalidate() {
      window.clearTimeout(timer);
      active?.abort();
      if (document.hidden) return;
      timer = window.setTimeout(async () => {
        const controller = new AbortController();
        active = controller;
        try {
          const review = await api<
            Pick<Page, "automation" | "prefilter" | "pairs">
          >(
            endpoint,
            { action: "review", ...(project ? { project } : {}) },
            csrf,
            controller.signal,
          );
          if (!controller.signal.aborted)
            setSnapshot((old) =>
              old?.project === project && old.data
                ? { project, data: { ...old.data, ...review } }
                : old,
            );
        } catch (error) {
          if (controller.signal.aborted) return;
          if (
            error instanceof Error &&
            ["401", "403"].includes(error.message)
          ) {
            setSnapshot({ project, error: true });
            return;
          }
          setSnapshot((old) =>
            old?.project === project && old.data
              ? { ...old, reviewError: true }
              : old,
          );
        }
      }, 150);
    }
    window.addEventListener("panopticat:skill-scan", invalidate);
    document.addEventListener("visibilitychange", invalidate);
    // The scan may have changed after the first page was fetched.
    invalidate();
    return () => {
      window.removeEventListener("panopticat:skill-scan", invalidate);
      document.removeEventListener("visibilitychange", invalidate);
      window.clearTimeout(timer);
      active?.abort();
    };
  }, [csrf, loaded, locked, project]);

  return (
    <section
      className="skill-library"
      aria-label={t("Каталог навыков", "Skill catalog")}
    >
      <header className="skill-library-heading">
        <h2>{project ? name(project) : t("Все проекты", "All projects")}</h2>
        {project && !locked && (
          <button type="button" onClick={() => choose("")}>
            {t("Все проекты", "All projects")}
          </button>
        )}
        <button
          type="button"
          onClick={refresh}
          aria-label={t("Обновить каталог", "Refresh catalog")}
        >
          <RefreshCw size={16} />
        </button>
      </header>
      {current?.error ? (
        <p role="alert">
          {t(
            "Не удалось загрузить каталог навыков.",
            "Could not load the skill catalog.",
          )}
        </p>
      ) : current?.data ? (
        <>
          <section className="skill-library-catalog">
            {project ? (
              scoped?.status === "READY" ? (
                <ProjectSkills
                  key={project}
                  catalog={scoped}
                  csrf={csrf}
                  query={query}
                  updateQuery={setQuery}
                  t={t}
                />
              ) : (
                <p>
                  {scoped
                    ? statusName(scoped.status, t)
                    : t(
                        "Каталог проекта недоступен",
                        "Project catalog unavailable",
                      )}
                </p>
              )
            ) : (
              <>
                <div className="skill-library-search">
                  <label>
                    <Search size={16} />
                    <input
                      type="search"
                      value={query}
                      maxLength={240}
                      placeholder={t(
                        "Проект, навык или описание",
                        "Project, skill, or description",
                      )}
                      aria-label={t("Фильтр каталога", "Filter catalog")}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                </div>
                {globalSkills.length > 0 && (
                  <div className="skill-library-global">
                    <b>{t("Системные навыки Codex", "Codex system skills")}</b>
                    <small>{globalSkills.join(" · ")}</small>
                  </div>
                )}
                {current.data.partial && (
                  <p role="status">
                    {t(
                      "Показана часть каталога. Выберите проект для точного просмотра.",
                      "Showing part of the catalog. Select a project to see its complete catalog.",
                    )}
                  </p>
                )}
                {current.data.projects.some(
                  (entry) =>
                    searchMatcher(query)(entry.id, name(entry.id)) ||
                    entry.items.some((item) => matchesItem(query, item, t)),
                ) ? (
                  <div className="skill-library-projects">
                    {current.data.projects.map((entry) => (
                      <ProjectOverview
                        key={entry.id}
                        catalog={entry}
                        label={name(entry.id)}
                        query={query}
                        choose={choose}
                        t={t}
                      />
                    ))}
                  </div>
                ) : (
                  <p>
                    {t("Проекты по запросу не найдены", "No matching projects")}
                  </p>
                )}
              </>
            )}
          </section>
          {current.reviewError ? (
            <p role="alert">
              {t(
                "Данные обхода недоступны. Обновите каталог или дождитесь следующего события.",
                "Scan details unavailable. Refresh the catalog or wait for the next event.",
              )}
            </p>
          ) : (
            <ReviewQueue
              scan={current.data.prefilter}
              automation={current.data.automation}
              pairs={current.data.pairs}
              csrf={csrf}
              global={!project && !locked}
              refresh={refresh}
              openTask={openTask}
              t={t}
            />
          )}
        </>
      ) : (
        <p role="status">{t("Загрузка каталога…", "Loading catalog…")}</p>
      )}
    </section>
  );
}

import { TaskStage } from "./TaskActions";
import { lazy, Suspense, useState } from "react";
import { ChevronRight, GitBranch as BranchIcon } from "lucide-react";
import { Picker } from "./Picker";
import type { Data, T } from "./api";
import { useSnapshot } from "./centerApi";
import {
  CenterFields,
  rollbackFields,
  CenterMessage,
  CenterPages,
  dateTime,
  shortRevision,
} from "./centerParts";
import { searchMatcher } from "./filter";
import {
  gitEndpoint,
  gitPathOverlap,
  type GitBranch,
  type GitCommit,
  type GitDiff,
  type GitFile,
  type GitHistory,
  type GitStatus,
  type GitTask,
  type RepoList,
  type Repository,
  type Workspace,
} from "./gitModel";
import { gitEvents } from "./providerModel";
import { Badge, Empty } from "./views";
import "./centers.css";

const HistoryGraph = lazy(() => import("./GitHistoryGraph"));

type View =
  | "status"
  | "branches"
  | "history"
  | "diff"
  | "worktrees"
  | "dependencies"
  | "remote"
  | "release"
  | "tasks";
type Common = { repository: Repository; version: number; t: T };
type Props = {
  data: Data;
  project: string;
  query: string;
  selectTask: (id: string) => void;
  openProject: (id: string) => void;
  t: T;
};

function Choices({
  values,
  value,
  change,
  label,
  all,
  t,
}: {
  values: string[];
  value: string;
  change: (value: string) => void;
  label: string;
  all: string;
  t: T;
}) {
  return (
    <Picker
      t={t}
      label={label}
      value={value}
      onChange={change}
      options={[
        { value: "", label: all },
        ...[...new Set(values.filter(Boolean))]
          .sort()
          .map((item) => ({ value: item, label: item })),
      ]}
    />
  );
}

function Pages({
  offset,
  next,
  change,
  t,
}: {
  offset: number[];
  next?: number | null;
  change: (offset: number[]) => void;
  t: T;
}) {
  return (
    <CenterPages
      t={t}
      offset={offset.at(-1) ?? 0}
      next={next}
      back={() => change(offset.slice(0, -1))}
      advance={(at) => change([...offset, at])}
    />
  );
}

export default function GitCenter(props: Props) {
  return <GitInventory key={props.project} {...props} />;
}

function GitInventory({
  data,
  project,
  query,
  openProject,
  selectTask,
  t,
}: Props) {
  const [offsets, setOffsets] = useState<number[]>([]);
  const [chosen, setChosen] = useState<Repository>();
  const [branch, setBranch] = useState("");
  const [status, setStatus] = useState("");
  const event =
    data.events.find(
      (event) =>
        gitEvents.includes(event.event_type) &&
        (!project || project === event.project_id),
    )?.event_id ?? 0;
  const params = new URLSearchParams({ offset: String(offsets.at(-1) ?? 0) });
  if (project) params.set("project_id", project);
  const loaded = useSnapshot<RepoList>("git?" + params, event, 30_000);
  const pool = loaded.data?.repositories ?? [];
  const matches = searchMatcher(query);
  const name = (id: string) =>
    data.projects.find((p) => p.id === id)?.name ?? id;
  const rows = pool.filter(
    (repo) =>
      (!branch || repo.branch === branch) &&
      (!status || repo.status === status) &&
      matches(
        repo.name,
        repo.root,
        repo.branch,
        repo.head,
        repo.status,
        repo.repository_type,
        name(repo.project_id),
      ),
  );
  const selected =
    chosen &&
    (pool.find(
      (row) =>
        row.repository_id === chosen.repository_id &&
        row.project_id === chosen.project_id,
    ) ??
      chosen);
  return (
    <div className="stack center-view">
      <CenterMessage
        pending={!loaded.data}
        error={loaded.error}
        refresh={loaded.refresh}
        t={t}
      />
      {loaded.data && (
        <section className="card">
          <header className="wrap">
            <BranchIcon size={16} />
            <b>{t("Репозитории проектов", "Project repositories")}</b>
            <em>{rows.length}</em>
            <span className="spacer" />
            <Badge s="READ_ONLY" />
            <button type="button" onClick={loaded.refresh}>
              {t("Обновить", "Refresh")}
            </button>
          </header>
          {pool.length > 0 && (
            <div className="row wrap pad center-actions">
              <Choices
                values={pool.flatMap((r) => (r.branch ? [r.branch] : []))}
                value={branch}
                change={setBranch}
                label={t("Ветка", "Branch")}
                all={t("Все ветки", "All branches")}
                t={t}
              />
              <Choices
                values={pool.map((r) => r.status)}
                value={status}
                change={setStatus}
                label={t("Статус репозитория", "Repository status")}
                all={t("Все статусы", "All states")}
                t={t}
              />
              <small>
                {t(
                  "Поиск и фильтры применяются к текущей странице.",
                  "Search and filters apply to this page.",
                )}
              </small>
            </div>
          )}
          {rows.length ? (
            <div className="scroll">
              <table className="center-table">
                <thead>
                  <tr>
                    {[
                      t("Репозиторий", "Repository"),
                      t("Проект", "Project"),
                      t("Ветка", "Branch"),
                      t("Рабочее дерево", "Working tree"),
                      t("Удалённые ссылки", "Remote refs"),
                      t("Работа", "Activity"),
                    ].map((title) => (
                      <th scope="col" key={title}>
                        {title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((repo) => (
                    <tr key={repo.project_id + ":" + repo.repository_id}>
                      <td>
                        <button
                          type="button"
                          className={
                            selected?.repository_id === repo.repository_id &&
                            selected.project_id === repo.project_id
                              ? "accent"
                              : ""
                          }
                          onClick={() => setChosen(repo)}
                        >
                          {repo.name}
                          <ChevronRight size={13} />
                        </button>
                        <small>{repo.root}</small>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="center-link"
                          onClick={() => openProject(repo.project_id)}
                        >
                          {name(repo.project_id)}
                        </button>
                      </td>
                      <td>
                        <b>{repo.branch ?? "—"}</b>
                        <small>
                          <code title={repo.head ?? ""}>
                            {shortRevision(repo.head)}
                          </code>
                        </small>
                      </td>
                      <td>
                        <Badge s={repo.status} />
                        <small>
                          {t("Индекс", "Staged")} {repo.staged ?? "—"} ·{" "}
                          {t("Правки", "Modified")} {repo.modified ?? "—"} ·{" "}
                          {t("Новые", "Untracked")} {repo.untracked ?? "—"}
                        </small>
                      </td>
                      <td>
                        <Badge s={repo.remote_status} />
                        <small>
                          ↑ {repo.ahead ?? "—"}　↓ {repo.behind ?? "—"}
                        </small>
                      </td>
                      <td>
                        <small>
                          {repo.active_tasks} {t("задач", "tasks")} ·{" "}
                          {repo.review_tasks} {t("на ревью", "in review")}
                        </small>
                        <small>
                          {repo.worktrees ?? "—"}{" "}
                          {t("рабочих деревьев", "worktrees")}
                        </small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty t={t} />
          )}
          <div className="pad">
            <Pages
              offset={offsets}
              next={loaded.data.next_offset}
              change={(next) => {
                setOffsets(next);
                setBranch("");
                setStatus("");
              }}
              t={t}
            />
          </div>
        </section>
      )}
      {selected && (
        <RepositoryPanel
          key={selected.project_id + ":" + selected.repository_id}
          repository={selected}
          version={event}
          selectTask={selectTask}
          close={() => setChosen(undefined)}
          t={t}
        />
      )}
    </div>
  );
}

function RepositoryPanel({
  repository,
  version,
  selectTask,
  close,
  t,
}: Common & {
  selectTask: (id: string) => void;
  close: () => void;
}) {
  const [view, setView] = useState<View>("status");
  const [target, setTarget] = useState("");
  const [comparison, setComparison] = useState("");
  const data = { repository, version, t };
  const id = repository.repository_id;
  const branches = useSnapshot<{ branches: GitBranch[] }>(
    view === "history" || view === "branches" || view === "diff"
      ? gitEndpoint(id, "branches", 0, "", "", repository.project_id)
      : "",
    version,
  );
  const switchDiff = (ref: string) => {
    setTarget(ref);
    setComparison("");
    setView("diff");
  };
  const views: [View, string][] = [
    ["status", t("Статус", "Status")],
    ["branches", t("Ветки", "Branches")],
    ["history", t("Коммиты", "Commits")],
    ["diff", "Diff"],
    ["worktrees", t("Рабочие деревья", "Worktrees")],
    ["dependencies", t("Подмодули и LFS", "Submodules & LFS")],
    ["remote", t("Синхронизация", "Sync")],
    ["release", t("Релизы", "Releases")],
    ["tasks", t("Задачи", "Tasks")],
  ];
  return (
    <section className="card">
      <header className="wrap">
        <b>{repository.name}</b>
        <small>
          {repository.repository_type} · {repository.branch ?? "—"}
        </small>
        <span className="spacer" />
        <button type="button" onClick={close}>
          {t("Закрыть", "Close")}
        </button>
      </header>
      <div className="pad stack">
        <div
          className="row wrap center-actions"
          role="group"
          aria-label={t("Сведения Git", "Git details")}
        >
          {views.map(([key, title]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              className={view === key ? "accent" : ""}
              onClick={() => setView(key)}
            >
              {title}
            </button>
          ))}
        </div>
        {view === "status" && <StatusView {...data} switchDiff={switchDiff} />}
        {view === "branches" && (
          <>
            <CenterMessage
              pending={!branches.data}
              error={branches.error}
              refresh={branches.refresh}
              t={t}
            />
            {branches.data?.branches.length ? (
              <div className="scroll">
                <table className="center-table">
                  <thead>
                    <tr>
                      <th>{t("Ветка", "Branch")}</th>
                      <th>{t("Тип", "Type")}</th>
                      <th>HEAD</th>
                      <th>Upstream</th>
                      <th>Diff</th>
                    </tr>
                  </thead>
                  <tbody>
                    {branches.data.branches.map((branch) => (
                      <tr key={branch.kind + branch.name}>
                        <td>
                          {branch.name}
                          {branch.current ? " · HEAD" : ""}
                        </td>
                        <td>{branch.kind}</td>
                        <td>
                          <code title={branch.head}>
                            {shortRevision(branch.head)}
                          </code>
                        </td>
                        <td>{branch.upstream ?? "—"}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => {
                              setTarget(branch.head);
                              setComparison(
                                repository.head &&
                                  repository.head !== branch.head
                                  ? repository.head
                                  : "",
                              );
                              setView("diff");
                            }}
                          >
                            {t("Открыть", "Open")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              branches.data && <Empty t={t} />
            )}
          </>
        )}
        {view === "history" && (
          <HistoryView
            {...data}
            branches={branches.data?.branches ?? []}
            switchDiff={switchDiff}
          />
        )}
        {view === "diff" && (
          <DiffView
            {...data}
            key={target + ":" + comparison}
            initial={target}
            initialCompare={comparison}
            branches={branches.data?.branches ?? []}
          />
        )}
        {view === "worktrees" && <WorktreeView {...data} />}
        {view === "dependencies" && <DependenciesView {...data} />}
        {view === "remote" && <RemoteView {...data} />}
        {view === "release" && (
          <ReleaseView {...data} switchDiff={switchDiff} />
        )}
        {view === "tasks" && (
          <TasksView
            {...data}
            selectTask={selectTask}
            switchDiff={switchDiff}
          />
        )}
      </div>
    </section>
  );
}

function Files({ files, t }: { files: GitFile[]; t: T }) {
  if (!files.length) return <Empty t={t} />;
  return (
    <div className="scroll">
      <table className="center-table">
        <thead>
          <tr>
            <th>{t("Файл", "File")}</th>
            <th>{t("Индекс", "Index")}</th>
            <th>{t("Рабочее дерево", "Worktree")}</th>
            <th>{t("Тип", "Kind")}</th>
          </tr>
        </thead>
        <tbody>
          {files.map(({ path, previous_path, index, worktree, kind }, n) => (
            <tr key={n + ":" + path}>
              <td>
                <code>{path}</code>
                {previous_path && (
                  <small>
                    {t("Было", "Previously")} · <code>{previous_path}</code>
                  </small>
                )}
              </td>
              <td>{index}</td>
              <td>{worktree}</td>
              <td>{kind}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusView({
  repository,
  version,
  switchDiff,
  t,
}: Common & { switchDiff: (ref: string) => void }) {
  const [ignored, showIgnored] = useState(false);
  const [offset, setOffset] = useState<number[]>([]);
  const response = useSnapshot<GitStatus>(
    gitEndpoint(
      repository.repository_id,
      "status",
      offset.at(-1),
      ignored ? "ignored" : "",
      "",
      repository.project_id,
    ),
    version,
  );
  const record = { ...repository, ...response.data?.repository };
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      <CenterFields
        entries={[
          [t("Ветка", "Branch"), record.branch],
          [t("Состояние HEAD", "HEAD state"), record.branch_state],
          [t("Ветка по умолчанию", "Default branch"), record.default_branch],
          [
            t("Операции Git", "Git operations"),
            record.operations?.join(", ") || "—",
          ],
          ["HEAD", <code>{record.head ?? "—"}</code>],
          [t("Индекс", "Staged"), record.staged],
          [t("Правки", "Modified"), record.modified],
          [t("Новые", "Untracked"), record.untracked],
          [t("Конфликты", "Conflicts"), record.conflicts],
          [
            t("Последнее сканирование", "Last scanned"),
            dateTime(record.scanned_at),
          ],
        ]}
      />
      <div className="row wrap center-actions">
        <label>
          <input
            type="checkbox"
            checked={ignored}
            onChange={(event) => {
              showIgnored(event.target.checked);
              setOffset([]);
            }}
          />
          {t("Показывать игнорируемые", "Show ignored")}
        </label>
        <button type="button" onClick={() => switchDiff("working")}>
          {t("Diff рабочего дерева", "Working tree diff")}
        </button>
        <button type="button" onClick={() => switchDiff("staged")}>
          {t("Diff индекса", "Staged diff")}
        </button>
      </div>
      {response.data && <Files files={response.data.files} t={t} />}
      <Pages
        offset={offset}
        next={response.data?.next_offset}
        change={setOffset}
        t={t}
      />
    </>
  );
}

function HistoryView({
  repository,
  version,
  t,
  branches,
  switchDiff,
}: Common & {
  branches: GitBranch[];
  switchDiff: (ref: string) => void;
}) {
  const [offset, setOffset] = useState<number[]>([]);
  const [branch, setBranch] = useState("");
  const [selected, setSelected] = useState("");
  const [graph, setGraph] = useState(true);
  const [query, setQuery] = useState("");
  const id = repository.repository_id;
  const history = useSnapshot<GitHistory>(
    gitEndpoint(
      id,
      "history",
      offset.at(-1),
      branch,
      "",
      repository.project_id,
    ),
    version,
  );
  const commits = history.data?.commits ?? [];
  const matches = searchMatcher(query);
  const list = commits.filter((commit) =>
    matches(commit.hash, commit.message, commit.author),
  );
  const refs = new Map<string, string>();
  for (const ref of branches)
    if (!refs.has(ref.head)) refs.set(ref.head, ref.name);
  return (
    <>
      <div className="row wrap center-actions">
        <Picker
          t={t}
          label={t("Ветка истории", "History branch")}
          value={branch}
          onChange={(v) => {
            setBranch(v);
            setOffset([]);
            setSelected("");
          }}
          options={[
            { value: "", label: t("История по умолчанию", "Default history") },
            ...[...refs].map(([value, label]) => ({ value, label })),
          ]}
        />
        <input
          type="search"
          className="center-search"
          aria-label={t(
            "Поиск коммитов на странице",
            "Search commits on this page",
          )}
          placeholder={t("Поиск коммитов", "Search commits")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          type="button"
          aria-pressed={graph}
          onClick={() => setGraph(!graph)}
        >
          {graph ? t("Список", "List") : t("Граф", "Graph")}
        </button>
      </div>
      <CenterMessage
        pending={!history.data}
        error={history.error}
        refresh={history.refresh}
        t={t}
      />
      {graph && list.length > 0 && (
        <Suspense fallback={<CenterMessage pending t={t} />}>
          <HistoryGraph
            key={JSON.stringify([branch, offset.at(-1)])}
            commits={list}
            branches={branches}
            head={repository.head}
            selected={selected}
            select={setSelected}
            t={t}
          />
        </Suspense>
      )}
      {!graph && list.length > 0 && (
        <div className="center-commit-list">
          {list.map((commit) => (
            <button
              key={commit.hash}
              type="button"
              onClick={() => setSelected(commit.hash)}
              className={commit.hash === selected ? "accent" : ""}
            >
              <code>{shortRevision(commit.hash)}</code> {commit.message}{" "}
              <small>{dateTime(commit.timestamp)}</small>
            </button>
          ))}
        </div>
      )}
      {history.data && !list.length && <Empty t={t} />}
      <Pages
        offset={offset}
        next={history.data?.next_offset}
        change={(value) => {
          setOffset(value);
          setSelected("");
        }}
        t={t}
      />
      {selected && (
        <CommitView
          key={selected}
          repository={repository}
          version={version}
          refId={selected}
          switchDiff={switchDiff}
          t={t}
        />
      )}
    </>
  );
}

function CommitView({
  repository,
  version,
  refId,
  switchDiff,
  t,
}: Common & { refId: string; switchDiff: (ref: string) => void }) {
  const [offset, setOffset] = useState<number[]>([]);
  const response = useSnapshot<GitCommit>(
    gitEndpoint(
      repository.repository_id,
      "commit",
      offset.at(-1),
      refId,
      "",
      repository.project_id,
    ),
    version,
  );
  const commit = response.data?.commit;
  const task = useSnapshot<{ tasks: GitTask[] }>(
    gitEndpoint(
      repository.repository_id,
      "tasks",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  const relevant =
    task.data?.tasks.filter((item) => item.commit === commit?.hash) ?? [];
  return (
    <section className="center-detail stack">
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {commit && response.data && (
        <>
          <div className="row wrap">
            <strong>{commit.message}</strong>
            <button type="button" onClick={() => switchDiff(commit.hash)}>
              {t("Показать diff", "Show diff")}
            </button>
          </div>
          <CenterFields
            entries={[
              ["SHA", <code>{commit.hash}</code>],
              [
                t("Родители", "Parents"),
                commit.parents.map(shortRevision).join(" "),
              ],
              [t("Автор", "Author"), commit.author],
              [t("Коммитер", "Committer"), commit.committer],
              [t("Дата", "Date"), dateTime(commit.timestamp)],
              [
                t("Задачи", "Tasks"),
                relevant
                  .map((item) => item.task_id + " · " + item.owner)
                  .join(", ") || "—",
              ],
              [
                t("Ревью", "Review"),
                relevant
                  .map((item) => shortRevision(item.approval))
                  .join(", ") || "—",
              ],
              [
                t("Тесты", "Tests"),
                relevant
                  .flatMap((item) =>
                    item.tests.map((test) => "exit " + test.exit),
                  )
                  .join(", ") || "—",
              ],
            ]}
          />
          <Files files={response.data.files} t={t} />
        </>
      )}
      <Pages
        offset={offset}
        next={response.data?.next_offset}
        change={setOffset}
        t={t}
      />
    </section>
  );
}

function DiffView({
  repository,
  version,
  initial,
  initialCompare,
  branches,
  t,
}: Common & {
  initial: string;
  initialCompare: string;
  branches: GitBranch[];
}) {
  const [offset, setOffset] = useState<number[]>([]);
  const [ref, setRef] = useState(
    initial ||
      (repository.repository_type === "bare"
        ? (repository.head ?? "")
        : "working"),
  );
  const [other, setOther] = useState(initialCompare);
  const [input, setInput] = useState("");
  const [layout, setLayout] = useState("unified");
  const [query, setQuery] = useState("");
  const response = useSnapshot<GitDiff>(
    ref
      ? gitEndpoint(
          repository.repository_id,
          "diff",
          offset.at(-1),
          other || ref,
          other ? ref : "",
          repository.project_id,
        )
      : "",
    version,
  );
  const bare = repository.repository_type === "bare";
  const choices = [
    ...(!bare
      ? [
          { value: "working", label: t("Рабочее дерево", "Working tree") },
          { value: "staged", label: t("Индекс", "Staged") },
        ]
      : []),
    ...[...new Map(branches.map((item) => [item.head, item.name]))].map(
      ([value, label]) => ({ value, label }),
    ),
  ];
  if (!choices.some(({ value }) => value === ref))
    choices.push({ value: ref, label: shortRevision(ref) });
  const comparable = /^[0-9a-f]{40,64}$/.test(ref);
  const patch = response.data?.text ?? "";
  const chunks = patch.split(/(?=^diff --git )/m);
  const matches = searchMatcher(query);
  return (
    <>
      <div className="row wrap center-actions">
        <Picker
          t={t}
          label={t("Источник diff", "Diff source")}
          value={ref}
          options={choices}
          onChange={(value) => {
            setRef(value);
            setOffset([]);
            setOther("");
          }}
        />
        <Picker
          t={t}
          label={t("Вид diff", "Diff layout")}
          value={layout}
          onChange={setLayout}
          options={[
            { value: "unified", label: t("Единый", "Unified") },
            { value: "split", label: t("Раздельный", "Side by side") },
          ]}
        />
        <input
          type="search"
          className="center-search"
          aria-label={t("Поиск в diff", "Search diff")}
          placeholder={t("Поиск в diff", "Search diff")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {comparable && (
        <form
          className="row wrap center-actions"
          onSubmit={(event) => {
            event.preventDefault();
            if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(input.trim())) return;
            setOther(input.trim());
            setOffset([]);
          }}
        >
          <input
            className="center-search"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={64}
            aria-label={t("Базовый SHA сравнения", "Compare from SHA")}
            placeholder={t("Базовый SHA", "Base SHA")}
          />
          <button
            type="submit"
            disabled={!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(input.trim())}
          >
            {t("Сравнить", "Compare")}
          </button>
          {other && (
            <button
              type="button"
              onClick={() => {
                setOther("");
                setOffset([]);
              }}
            >
              {t("Убрать сравнение", "Clear comparison")}
            </button>
          )}
        </form>
      )}
      {other && (
        <small>
          {shortRevision(other)} → {shortRevision(ref)}
        </small>
      )}
      <CenterMessage
        pending={!!ref && !response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {response.data?.truncated && (
        <p className="center-note">
          {t("Размер diff ограничен службой.", "The service limits diff size.")}
        </p>
      )}
      {(!ref || (response.data && !patch)) && <Empty t={t} />}
      {!!patch && (
        <div className="center-diffs">
          {chunks
            .filter((chunk) => matches(chunk))
            .map((chunk, index) => (
              <details key={index} open={chunks.length === 1}>
                <summary>{chunk.split("\n", 1)[0].slice(0, 250)}</summary>
                {layout === "split" ? (
                  <SplitDiff text={chunk} />
                ) : (
                  <pre>
                    {chunk.split("\n").map((line, n) => (
                      <span className={diffClass(line)} key={n}>
                        {line + "\n"}
                      </span>
                    ))}
                  </pre>
                )}
              </details>
            ))}
          {!chunks.some((chunk) => matches(chunk)) && <Empty t={t} />}
        </div>
      )}
      <Pages
        offset={offset}
        next={response.data?.next_offset}
        change={setOffset}
        t={t}
      />
    </>
  );
}

function diffClass(line: string) {
  return line.startsWith("+") && !line.startsWith("+++")
    ? "diff-add"
    : line.startsWith("-") && !line.startsWith("---")
      ? "diff-del"
      : line.startsWith("@@")
        ? "diff-hunk"
        : undefined;
}

function SplitDiff({ text }: { text: string }) {
  const rows: { left: string; right: string }[] = [];
  let removed: string[] = [];
  let added: string[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++)
      rows.push({ left: removed[i] ?? "", right: added[i] ?? "" });
    removed = [];
    added = [];
  };
  for (const line of text.split("\n")) {
    if (diffClass(line) === "diff-del") {
      if (added.length) flush();
      removed.push(line);
    } else if (diffClass(line) === "diff-add") added.push(line);
    else {
      flush();
      rows.push({ left: line, right: line });
    }
  }
  flush();
  return (
    <div className="center-split">
      {rows.map(({ left, right }, index) => (
        <div key={index}>
          <pre className={diffClass(left)}>{left || " "}</pre>
          <pre className={diffClass(right)}>{right || " "}</pre>
        </div>
      ))}
    </div>
  );
}

function WorktreeView({ repository, version, t }: Common) {
  const response = useSnapshot<{ worktrees: Workspace[] }>(
    gitEndpoint(
      repository.repository_id,
      "worktrees",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {response.data?.worktrees.length ? (
        <div className="scroll">
          <table className="center-table">
            <thead>
              <tr>
                <th>{t("Путь", "Path")}</th>
                <th>{t("Ветка", "Branch")}</th>
                <th>HEAD</th>
                <th>{t("Доступность", "Availability")}</th>
              </tr>
            </thead>
            <tbody>
              {response.data.worktrees.map((worktree, index) => (
                <tr key={worktree.path ?? index}>
                  <td>
                    <code>{worktree.path ?? "—"}</code>
                  </td>
                  <td>
                    {worktree.detached ? "DETACHED" : (worktree.branch ?? "—")}
                  </td>
                  <td>
                    <code title={worktree.head ?? ""}>
                      {shortRevision(worktree.head)}
                    </code>
                  </td>
                  <td>{worktree.accessible ? "LOCAL" : "UNAVAILABLE"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        response.data && <Empty t={t} />
      )}
    </>
  );
}

function DependenciesView({ repository, version, t }: Common) {
  const response = useSnapshot<{
    submodules: {
      path: string;
      expected: string;
      head: string | null;
      status: string;
    }[];
    lfs: { status: string; objects: number | null; missing: number | null };
  }>(
    gitEndpoint(
      repository.repository_id,
      "dependencies",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {response.data && (
        <>
          <CenterFields
            entries={[
              ["LFS", response.data.lfs.status],
              [t("Объекты", "Objects"), response.data.lfs.objects],
              [t("Отсутствуют", "Missing"), response.data.lfs.missing],
            ]}
          />
          {response.data.submodules.length ? (
            <div className="scroll">
              <table className="center-table">
                <thead>
                  <tr>
                    <th>{t("Подмодуль", "Submodule")}</th>
                    <th>{t("Ожидается", "Expected")}</th>
                    <th>HEAD</th>
                    <th>{t("Статус", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {response.data.submodules.map(
                    ({ path, expected, head, status }) => (
                      <tr key={path}>
                        <td>
                          <code>{path}</code>
                        </td>
                        <td>
                          <code title={expected}>
                            {shortRevision(expected)}
                          </code>
                        </td>
                        <td>
                          <code title={head ?? ""}>{shortRevision(head)}</code>
                        </td>
                        <td>
                          <Badge s={status} />
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty t={t} />
          )}
        </>
      )}
    </>
  );
}

function RemoteView({ repository, version, t }: Common) {
  const response = useSnapshot<{
    status: string;
    remotes: string[];
    upstream: string | null;
    known_remote_head?: string | null;
    ahead: number | null;
    behind: number | null;
    last_fetch: number | null;
  }>(
    gitEndpoint(
      repository.repository_id,
      "remote",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {response.data && (
        <>
          <p className="center-note">
            {t(
              "Upstream и расхождение рассчитаны по локально сохранённым ссылкам.",
              "Upstream and divergence use locally cached refs.",
            )}
          </p>
          <CenterFields
            entries={[
              [t("Статус", "Status"), response.data.status],
              [
                t("Удалённые репозитории", "Remotes"),
                response.data.remotes.join(", ") || "—",
              ],
              ["Upstream", response.data.upstream],
              [
                t("Известный upstream HEAD", "Known upstream HEAD"),
                response.data.known_remote_head,
              ],
              [t("Впереди", "Ahead"), response.data.ahead],
              [t("Позади", "Behind"), response.data.behind],
              [
                t("Подтверждённый fetch", "Verified fetch"),
                dateTime(response.data.last_fetch),
              ],
            ]}
          />
        </>
      )}
    </>
  );
}

function ReleaseView({
  repository,
  version,
  switchDiff,
  t,
}: Common & { switchDiff: (ref: string) => void }) {
  const response = useSnapshot<{
    tags: { name: string; head: string }[];
    ci_status: string;
  }>(
    gitEndpoint(
      repository.repository_id,
      "release",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {response.data && (
        <>
          <div className="row">
            <strong>CI</strong>
            <Badge s={response.data.ci_status} />
          </div>
          {response.data.tags.length ? (
            <ul className="center-list">
              {response.data.tags.map(({ name, head }) => (
                <li key={name}>
                  <button type="button" onClick={() => switchDiff(head)}>
                    {name} <code>{shortRevision(head)}</code>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty t={t} />
          )}
        </>
      )}
    </>
  );
}

function TasksView({
  repository,
  version,
  selectTask,
  switchDiff,
  t,
}: Common & {
  selectTask: (id: string) => void;
  switchDiff: (ref: string) => void;
}) {
  const response = useSnapshot<{ tasks: GitTask[] }>(
    gitEndpoint(
      repository.repository_id,
      "tasks",
      0,
      "",
      "",
      repository.project_id,
    ),
    version,
  );
  const [provider, setProvider] = useState("");
  const [state, setState] = useState("");
  const tasks = response.data?.tasks ?? [];
  const visible = tasks.filter(
    (task) =>
      (!provider || provider === task.owner) &&
      (!state || state === task.status),
  );
  const overlaps = gitPathOverlap(tasks);
  return (
    <>
      <CenterMessage
        pending={!response.data}
        error={response.error}
        refresh={response.refresh}
        t={t}
      />
      {overlaps.length > 0 && (
        <div className="center-note">
          <strong>
            {t("Пересечение изменённых файлов", "Overlapping changed files")}
          </strong>
          <ul>
            {overlaps.map(({ path, tasks }) => (
              <li key={path}>
                <code>{path}</code> · {tasks.map(shortRevision).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}
      {tasks.length > 0 && (
        <div className="row wrap center-actions">
          <Choices
            values={tasks.map((task) => task.owner)}
            value={provider}
            change={setProvider}
            label={t("Исполнитель", "Provider")}
            all={t("Все исполнители", "All providers")}
            t={t}
          />
          <Choices
            values={tasks.map((task) => task.status)}
            value={state}
            change={setState}
            label={t("Статус задачи", "Task status")}
            all={t("Все статусы", "All states")}
            t={t}
          />
        </div>
      )}
      {response.data && !visible.length && <Empty t={t} />}
      {visible.map((task) => (
        <details key={task.task_id} className="center-job">
          <summary>
            <span>
              <strong>{task.title ?? task.task_id}</strong>
              <small>
                {task.owner} · {task.branch}
              </small>
            </span>
            {task.rollback || task.pending_rollback ? (
              <TaskStage task={task} t={t} />
            ) : (
              <Badge s={task.status} />
            )}
          </summary>
          <div className="pad stack">
            <CenterFields
              entries={[
                [t("Базовый коммит", "Base commit"), task.base_revision],
                [
                  t("Ревизия изменений", "Change revision"),
                  task.result_revision,
                ],
                [t("Интеграция", "Integration commit"), task.commit],
                ...rollbackFields(task, t),
                [t("Одобрение", "Approval"), task.approval],
                [
                  t("Тесты", "Tests"),
                  task.tests.map(({ exit }) => "exit " + exit).join(", ") ||
                    "—",
                ],
              ]}
            />
            <div className="row wrap center-actions">
              <button type="button" onClick={() => selectTask(task.task_id)}>
                {t("Открыть задачу", "Open task")}
              </button>
              {task.rollback && (
                <button
                  type="button"
                  onClick={() => switchDiff(task.rollback!)}
                >
                  {t("Diff отката", "Rollback diff")}
                </button>
              )}
              {task.commit && (
                <button type="button" onClick={() => switchDiff(task.commit!)}>
                  {t("Diff интеграции", "Integration diff")}
                </button>
              )}
            </div>
            {(task.changed?.length ?? 0) > 0 && (
              <ul>
                {task.changed?.map((path) => (
                  <li key={path}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      ))}
    </>
  );
}

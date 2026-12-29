import { dependencySatisfied } from "./dependencies";
import ProjectFiles from "./ProjectFiles";
import { Picker, numbers } from "./Picker";
import { useEffect, useId, useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { api, type Control, type Data, type Project, type T } from "./api";
import "./profiles.css";

type Effective = {
  values: Record<string, unknown>;
  sources: Record<string, string>;
};

type Snapshot = {
  version: number;
  toml: string;
  templates: string[];
  effective: Effective;
  skills: { codex: string[]; kimi: string[]; shared: string[] };
  tools: { available: string[]; missing: string[] };
  knowledge: { documents: string[]; stale: boolean };
  history: { version: number; at: number; actor: string }[];
  modules: { name: string; tasks: string[] }[];
  repositories: { id: string; name: string }[];
  routing: Record<string, string>;
};

type Candidate = {
  version: number;
  toml: string;
  effective: Effective;
  diff: string;
  evidence?: string[];
  assumptions?: string[];
};

type Props = {
  project: Project;
  data: Data;
  t: T;
  manage: boolean;
  control: Control;
  csrf: string;
  refresh: () => Promise<void>;
};

type Tab = "toml" | "effective" | "context" | "history";
type Mutation = "generate" | "validate" | "update";
type QuickSetting =
  "project_type" | "priority" | "max_kimi_workers" | "ram_class";

function setSetting(text: string, key: QuickSetting, value: string | number) {
  const line = key + " = " + JSON.stringify(value);
  const canonicalLine = new RegExp("^" + key + " = [^\\r\\n]+$", "m");
  return canonicalLine.test(text)
    ? text.replace(canonicalLine, line)
    : line + "\n" + text;
}

const labels: Record<string, [string, string]> = {
  ram_class: ["Нагрузка на память", "Memory demand"],
  generic: ["Универсальный", "Generic"],
  custom_game_engine: ["Игровой движок", "Custom game engine"],
  godot_game: ["Игра на Godot", "Godot game"],
  unreal_game: ["Игра на Unreal", "Unreal game"],
  unity_game: ["Игра на Unity", "Unity game"],
  reverse_engineering: ["Обратная разработка", "Reverse engineering"],
  system_administration: ["Администрирование", "System administration"],
  infrastructure: ["Инфраструктура", "Infrastructure"],
  devops: ["DevOps", "DevOps"],
  cybersecurity: ["Кибербезопасность", "Cybersecurity"],
  web_application: ["Веб-приложение", "Web application"],
  backend_service: ["Серверное приложение", "Backend service"],
  desktop_application: ["Настольное приложение", "Desktop application"],
  embedded: ["Встраиваемая система", "Embedded"],
  mobile_application: ["Мобильное приложение", "Mobile application"],
  automation: ["Автоматизация", "Automation"],
  data_engineering: ["Обработка данных", "Data engineering"],
  research: ["Исследование", "Research"],
  library: ["Библиотека", "Library"],
  engine_architecture: ["Архитектура движка", "Engine architecture"],
  rendering: ["Рендеринг", "Rendering"],
  physics: ["Физика", "Physics"],
  asset_pipeline: ["Подготовка ассетов", "Asset pipeline"],
  performance: ["Производительность", "Performance"],
  tests: ["Тесты", "Tests"],
  build: ["Сборка", "Build"],
  validation: ["Проверки", "Validation"],
  configuration: ["Конфигурация", "Configuration"],
  security: ["Безопасность", "Security"],
  reviews: ["Ревью", "Reviews"],
  tasks: ["Задачи", "Tasks"],
  agents: ["Агенты", "Agents"],
  artifacts: ["Артефакты", "Artifacts"],
  timeline: ["Хронология", "Timeline"],
  "global.system": ["Системная политика", "Global system policy"],
  "global.agent": ["Настройки агентов", "Global agent configuration"],
  type: ["Шаблон типа", "Project type template"],
  project: ["Профиль проекта", "Project profile"],
  task: ["Параметры задачи", "Task configuration"],
};

function label(key: string, t: T) {
  const pair = Object.hasOwn(labels, key) ? labels[key] : undefined;
  return pair ? t(...pair) : key.replaceAll("_", " ");
}

function date(timestamp: number, t: T) {
  return new Date(timestamp * 1000).toLocaleString(t("ru-RU", "en-GB"), {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function sumMeasured(values: (number | undefined)[]) {
  const measured = values.filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
  return measured.length
    ? measured.reduce((total, value) => total + value, 0)
    : null;
}

function projectMetrics(project: Project, data: Data) {
  const tasks = data.tasks.filter(
    (task) =>
      task.project === project.id && task.source !== "codex" && !task.retry,
  );
  const taskById = new Map(tasks.map((task) => [task.task_id, task]));
  const units = data.units.filter((unit) => taskById.has(unit.task));
  const events = data.events.filter((event) => event.project_id === project.id);
  const running = tasks.filter((task) =>
    ["RUNNING", "APPLYING", "IN_PROGRESS"].includes(task.status),
  );
  const queued = tasks.filter((task) =>
    ["QUEUED", "READY"].includes(task.status),
  );
  const blocked = tasks.filter(
    (task) =>
      ["BLOCKED", "STALE", "WAITING_FOR_PROVIDER"].includes(task.status) ||
      (task.status === "QUEUED" &&
        (project.archived ||
          project.stage === "PAUSED" ||
          data.controls.paused ||
          task.depends_on.some(
            (id) => !dependencySatisfied(taskById.get(id)),
          ))),
  );
  const agents = new Set(
    running
      .filter((task) => task.status !== "IN_PROGRESS")
      .map((task) => task.owner)
      .filter((owner) => owner && owner !== "unassigned"),
  );
  return {
    activeAgents: [...agents].map((agent) =>
      agent === "codex"
        ? "Codex"
        : agent === "kimi"
          ? "Kimi"
          : agent === "strata"
            ? "Strata"
            : agent,
    ),
    running: running.length,
    queued: queued.length,
    blocked: blocked.length,
    review: tasks.filter((task) =>
      ["REVIEW_PENDING", "CHANGES_REQUESTED", "APPROVED"].includes(task.status),
    ).length,
    lastActivity: tasks.reduce(
      (latest, task) => Math.max(latest, task.updated),
      events.reduce(
        (latest, event) => Math.max(latest, event.timestamp),
        project.last_activity ?? 0,
      ),
    ),
    cpu: sumMeasured(units.map((unit) => unit.cpu)),
    ram: sumMeasured(units.map((unit) => unit.ram)),
  };
}

export function ProjectProfile(props: Props) {
  const { project, data, t, manage, control } = props;
  const [open, setOpen] = useState(false);
  const [pausing, setPausing] = useState(false);
  const metrics = projectMetrics(project, data);
  const paused = project.stage === "PAUSED";
  return (
    <div className="project-profile">
      <div className="row profile-summary">
        <b>{label(project.project_type || "generic", t)}</b>
        <span>
          {t("Приоритет", "Priority")} {project.priority ?? 0}
        </span>
        {project.group && (
          <span>
            {t("Группа", "Group")} {project.group}
          </span>
        )}
      </div>
      {(project.technology_stack?.length ?? 0) > 0 && (
        <p className="profile-caption">
          {project.technology_stack?.join(" · ")}
        </p>
      )}
      <dl className="profile-counts">
        {[
          [t("В работе", "Running"), metrics.running],
          [t("Очередь", "Queued"), metrics.queued],
          [t("Ревью", "Review"), metrics.review],
          [t("Заблокированы", "Blocked"), metrics.blocked],
        ].map(([name, count]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <p className="profile-caption">
        {t("Активные агенты", "Active agents")} ·{" "}
        {metrics.activeAgents.join(", ") || "—"}
      </p>
      {(metrics.cpu !== null || metrics.ram !== null) && (
        <p className="profile-caption">
          {t("Изолированные процессы", "Isolated processes")} · CPU{" "}
          {metrics.cpu === null ? "—" : metrics.cpu.toFixed(1) + "%"} · RAM{" "}
          {metrics.ram === null
            ? "—"
            : (metrics.ram / 1024 ** 2).toFixed(1) + " MiB"}
        </p>
      )}
      {metrics.lastActivity > 0 && (
        <p className="profile-caption">
          {t("Активность", "Last activity")} · {date(metrics.lastActivity, t)}
        </p>
      )}
      <div className="row profile-actions">
        <button type="button" onClick={() => setOpen(true)}>
          <SlidersHorizontal size={15} /> {t("Профиль", "Profile")}
        </button>
        {manage && !project.archived && (
          <button
            type="button"
            disabled={pausing}
            onClick={async () => {
              setPausing(true);
              try {
                await control("project_pause", !paused, project.id, {
                  version: project.profile_version || 0,
                });
              } finally {
                setPausing(false);
              }
            }}
          >
            {paused
              ? t("Возобновить", "Resume project")
              : t("Приостановить", "Pause project")}
          </button>
        )}
      </div>
      {open && <ProfileEditor {...props} close={() => setOpen(false)} />}
    </div>
  );
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  return typeof value === "object"
    ? JSON.stringify(value, null, 2)
    : String(value);
}

function EffectiveProfile({ effective, t }: { effective: Effective; t: T }) {
  return (
    <div className="profile-table-scroll">
      <table className="profile-effective">
        <thead>
          <tr>
            <th>{t("Параметр", "Parameter")}</th>
            <th>{t("Значение", "Value")}</th>
            <th>{t("Источник", "Source")}</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(effective.values)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, value]) => (
              <tr key={key}>
                <th scope="row">
                  <code>{key}</code>
                </th>
                <td>
                  <code>{formatValue(value)}</code>
                </td>
                <td>{label(effective.sources[key] || "—", t)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

function DefinitionList({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="profile-list">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function ProfileContext({
  profile,
  project,
  data,
  t,
}: Pick<Props, "project" | "data" | "t"> & { profile: Snapshot }) {
  const tasks = data.tasks.filter((task) => task.project === project.id);
  return (
    <div className="profile-context">
      <section>
        <h3>Skills</h3>
        <DefinitionList
          rows={[
            ["Codex", profile.skills.codex.join(" · ")],
            ["Kimi", profile.skills.kimi.join(" · ")],
            [t("Общие", "Shared"), profile.skills.shared.join(" · ")],
          ]}
        />
      </section>
      <section>
        <h3>{t("Инструменты", "Tools")}</h3>
        <DefinitionList
          rows={[
            [t("Доступны", "Available"), profile.tools.available.join(" · ")],
            [t("Отсутствуют", "Missing"), profile.tools.missing.join(" · ")],
          ]}
        />
      </section>
      <section>
        <h3>{t("Документация проекта", "Project knowledge")}</h3>
        {profile.knowledge.documents.length > 0 && profile.knowledge.stale && (
          <p className="profile-notice">
            {t(
              "Актуальность документации для текущей ревизии не подтверждена.",
              "Documentation freshness is unverified for the current revision.",
            )}
          </p>
        )}
        {profile.knowledge.documents.length ? (
          <ul>
            {profile.knowledge.documents.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
        ) : (
          <p>—</p>
        )}
      </section>
      {profile.repositories.length > 1 && (
        <section>
          <h3>{t("Репозитории группы", "Repositories in group")}</h3>
          <ul>
            {profile.repositories.map((repo) => (
              <li key={repo.id}>{repo.name}</li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>{t("Маршрутизация", "Routing")}</h3>
        <DefinitionList rows={Object.entries(profile.routing)} />
      </section>
      <section>
        <h3>{t("Модули проекта", "Project modules")}</h3>
        <div className="profile-modules">
          {profile.modules.map((module) => {
            const members = tasks.filter(
              (task) =>
                module.tasks.includes(task.task_id) ||
                task.module === module.name ||
                ["tasks", "timeline", "agents"].includes(module.name) ||
                (["artifacts", "analysis_artifacts"].includes(module.name) &&
                  task.artifacts > 0) ||
                (module.name === "reviews" && task.reviewed) ||
                (["tests", "validation"].includes(module.name) &&
                  task.tests.length > 0),
            );
            return (
              <details key={module.name}>
                <summary>
                  {label(module.name, t)} <span>{members.length}</span>
                </summary>
                {members.length ? (
                  <ul>
                    {members.map((task) => (
                      <li key={task.task_id}>
                        <span>{task.title}</span>
                        <small>{task.status}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>{t("Нет связанных задач.", "No linked tasks.")}</p>
                )}
              </details>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function requestError(error: unknown, t: T) {
  const status = error instanceof Error ? error.message : "";
  if (status === "401" || status === "403")
    return t("Проверьте доступ к управлению.", "Check your control access.");
  if (status === "409")
    return t(
      "Профиль отклонён. Проверьте версию и ограничения.",
      "Profile rejected. Check its version and policy limits.",
    );
  if (status === "413")
    return t(
      "Профиль превышает допустимый размер.",
      "Profile exceeds the size limit.",
    );
  if (status === "422")
    return t(
      "Проверьте формат TOML и значения полей.",
      "Check the TOML format and field values.",
    );
  return t("Запрос профиля не выполнен.", "Profile request failed.");
}

function ProfileEditor({
  project,
  data,
  manage,
  csrf,
  refresh,
  t,
  close,
}: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const titleId = useId();
  const endpoint = "profiles/" + encodeURIComponent(project.id);
  const [profile, setProfile] = useState<Snapshot>();
  const [historical, setHistorical] = useState<Snapshot>();
  const [tab, setTab] = useState<Tab>("toml");
  const [draft, setDraft] = useState("");
  const [template, setTemplate] = useState<string>();
  const [priority, setPriority] = useState(0);
  const [ramClass, setRamClass] = useState<string>();
  const [workers, setWorkers] = useState(1);
  const [preview, setPreview] = useState<Candidate>();
  const [proposal, setProposal] = useState<Candidate>();
  const [notice, setNotice] = useState<"saved" | "valid" | "same">();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState<Mutation | "load" | "history">("load");
  const [busy, setBusy] = useState(true);
  const stale =
    profile !== undefined && (project.profile_version ?? 0) > profile.version;
  const editable = manage && !!csrf;

  function install(snapshot: Snapshot) {
    setProfile(snapshot);
    setDraft(snapshot.toml);
    const {
      project_type: type,
      priority,
      max_kimi_workers: workers,
    } = snapshot.effective.values;
    const memory = snapshot.effective.values.ram_class;
    setRamClass(
      memory === "normal" || memory === "high" || memory === "unknown"
        ? memory
        : undefined,
    );
    setTemplate(typeof type === "string" ? type : "generic");
    setPriority(typeof priority === "number" ? priority : 0);
    setWorkers(typeof workers === "number" ? workers : data.max);
    setPreview(undefined);
    setProposal(undefined);
  }

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    mounted.current = true;
    return () => {
      mounted.current = false;
      element?.close();
    };
  }, []);

  useEffect(() => {
    let current = true;
    setBusy(true);
    setPending("load");
    setError("");
    setNotice(undefined);
    api(endpoint)
      .then((snapshot: Snapshot) => {
        if (current) install(snapshot);
      })
      .catch(() => {
        if (current) setError("load");
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, [endpoint, reload]);

  function revise(text: string) {
    setDraft(text);
    setPreview(undefined);
    setNotice(undefined);
    setError("");
  }

  async function mutate(action: Mutation) {
    if (
      !profile ||
      !editable ||
      stale ||
      busy ||
      (action === "update" &&
        (!preview?.diff || preview.version !== profile.version))
    )
      return;
    if (action === "generate" && !project.allowed) return;

    setBusy(true);
    setPending(action);
    setError("");
    setNotice(undefined);
    try {
      const result: Candidate = await api(
        endpoint,
        { action, text: draft, version: profile.version },
        csrf,
      );
      if (action === "update") await refresh();
      if (!mounted.current) return;
      if (action === "generate") {
        revise(result.toml);
        setTemplate(undefined);
        setProposal(result);
      } else if (action === "validate") {
        setPreview(result);
        setNotice(result.diff ? "valid" : "same");
      } else {
        const updated: Snapshot = await api(endpoint);
        if (!mounted.current) return;
        install(updated);
        setNotice("saved");
      }
    } catch (reason) {
      if (mounted.current) setError(requestError(reason, t));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function loadRevision(version: number) {
    if (busy) return;
    setBusy(true);
    setPending("history");
    setError("");
    try {
      const result: Snapshot = await api(endpoint + "?version=" + version);
      if (mounted.current) setHistorical(result);
    } catch (reason) {
      if (mounted.current) setError(requestError(reason, t));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  const tabs: [Tab, string][] = [
    ["toml", "TOML"],
    ["effective", t("Настройки и источники", "Effective settings")],
    ["context", t("Контекст проекта", "Project context")],
    ["history", t("Версии", "Versions")],
  ];
  const draftSize = new TextEncoder().encode(draft).length;
  return (
    <dialog
      className="profile-drawer"
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="profile-drawer-header">
        <div>
          <span>{project.name}</span>
          <h2 id={titleId}>{t("Профиль проекта", "Project profile")}</h2>
        </div>
        <button
          type="button"
          aria-label={t("Закрыть профиль", "Close profile")}
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      <div className="profile-drawer-body">
        {profile ? (
          <>
            <ProjectFiles key={project.id} project={project.id} t={t} />
            <div className="row profile-toolbar">
              <span>
                {label(
                  String(profile.effective.values.project_type ?? "generic"),
                  t,
                )}{" "}
                ·{" "}
                {profile.version
                  ? t("Версия", "Version") + " " + profile.version
                  : t("Настройки по умолчанию", "Defaults")}
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => setReload((value) => value + 1)}
              >
                {t("Загрузить сохранённую версию", "Reload saved version")}
              </button>
            </div>
            <div
              className="profile-tabs"
              role="group"
              aria-label={t("Разделы профиля", "Profile sections")}
            >
              {tabs.map(([key, title]) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                >
                  {title}
                </button>
              ))}
            </div>
            {stale && (
              <p className="profile-notice" role="alert">
                {t(
                  "Появилась новая версия. Скопируйте нужные правки и загрузите сохранённую версию.",
                  "A newer version is available. Copy any edits you need and reload the saved version.",
                )}
              </p>
            )}
            {tab === "toml" && (
              <>
                {editable && (
                  <div className="row profile-toolbar">
                    <label>
                      {t("Шаблон", "Template")}
                      <Picker
                        t={t}
                        value={template ?? ""}
                        disabled={template === undefined || busy || stale}
                        onChange={(value) => {
                          if (!profile.templates.includes(value)) return;
                          setTemplate(value);
                          revise(setSetting(draft, "project_type", value));
                          setProposal(undefined);
                        }}
                        options={[
                          {
                            value: "",
                            label: t("Правится в TOML", "Edited in TOML"),
                            disabled: true,
                          },
                          ...profile.templates.map((key) => ({
                            value: key,
                            label: label(key, t),
                          })),
                        ]}
                      />
                    </label>
                    <label>
                      {t("Приоритет", "Priority")}
                      <Picker
                        t={t}
                        value={priority}
                        disabled={template === undefined || busy || stale}
                        onChange={(v) => {
                          setPriority(+v);
                          revise(setSetting(draft, "priority", +v));
                        }}
                        options={numbers(-5, 5)}
                      />
                    </label>
                    <label>
                      {t("Воркеры Kimi", "Kimi workers")}
                      <Picker
                        t={t}
                        value={workers}
                        disabled={template === undefined || busy || stale}
                        onChange={(v) => {
                          setWorkers(+v);
                          revise(setSetting(draft, "max_kimi_workers", +v));
                        }}
                        options={numbers(1, data.max)}
                      />
                    </label>
                    {ramClass !== undefined && (
                      <label>
                        {label("ram_class", t)}
                        <Picker
                          t={t}
                          value={ramClass}
                          disabled={template === undefined || busy || stale}
                          onChange={(v) => {
                            if (!["unknown", "normal", "high"].includes(v))
                              return;
                            setRamClass(v);
                            revise(setSetting(draft, "ram_class", v));
                          }}
                          options={[
                            {
                              value: "unknown",
                              label: t("Не указана", "Unspecified"),
                            },
                            { value: "normal", label: t("Обычная", "Normal") },
                            { value: "high", label: t("Высокая", "High") },
                          ]}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={!project.allowed || busy || stale}
                      onClick={() => void mutate("generate")}
                    >
                      {t("Предложить профиль", "Suggest profile")}
                    </button>
                  </div>
                )}
                {editable &&
                  ramClass !== undefined &&
                  template !== undefined && (
                    <p className="profile-caption">
                      {t(
                        "Если в разделе «Память» включено ограничение очереди, запуски с высокой нагрузкой откладываются при нехватке ОЗУ. Уже запущенные задачи продолжают работу.",
                        "When the queue guard is enabled in Memory, low available RAM delays new high-demand jobs. Running jobs continue.",
                      )}
                    </p>
                  )}
                {editable && !project.allowed && (
                  <p className="profile-caption">
                    {t(
                      "WATCH-профиль можно настроить вручную через шаблон или TOML.",
                      "Set up a WATCH profile manually with a template or TOML.",
                    )}
                  </p>
                )}
                {proposal && (
                  <section className="profile-proposal">
                    <h3>{t("Предлагаемый профиль", "Proposed profile")}</h3>
                    <p>
                      {t(
                        "Проверьте предложение и запустите валидацию перед сохранением.",
                        "Review the proposal and validate it before saving.",
                      )}
                    </p>
                    {proposal.evidence?.length ? (
                      <>
                        <b>{t("Обнаружено", "Detected")}</b>
                        <ul>
                          {proposal.evidence.map((line, index) => (
                            <li key={index}>{line}</li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                    {proposal.assumptions?.length ? (
                      <>
                        <b>{t("Нужно проверить", "Needs verification")}</b>
                        <ul>
                          {proposal.assumptions.map((line, index) => (
                            <li key={index}>{line}</li>
                          ))}
                        </ul>
                      </>
                    ) : null}
                  </section>
                )}
                {editable ? (
                  <label className="profile-field">
                    <span>TOML · {draftSize} B</span>
                    <textarea
                      spellCheck={false}
                      rows={15}
                      value={draft}
                      aria-label="Profile TOML"
                      disabled={busy}
                      onChange={(event) => {
                        setTemplate(undefined);
                        revise(event.target.value);
                      }}
                    />
                  </label>
                ) : (
                  <pre>{profile.toml}</pre>
                )}
                {editable && (
                  <div className="row profile-actions">
                    <button
                      type="button"
                      disabled={
                        busy || stale || !draft.trim() || draftSize > 6000
                      }
                      onClick={() => void mutate("validate")}
                    >
                      {t("Проверить изменения", "Validate changes")}
                    </button>
                    <button
                      type="button"
                      className="accent"
                      disabled={
                        busy ||
                        stale ||
                        !preview?.diff ||
                        preview.version !== profile.version
                      }
                      onClick={() => void mutate("update")}
                    >
                      {t("Сохранить профиль", "Save profile")}
                    </button>
                  </div>
                )}
                {preview?.diff && (
                  <section className="profile-proposal">
                    <h3>{t("Изменения профиля", "Profile changes")}</h3>
                    <pre className="profile-diff">{preview.diff}</pre>
                  </section>
                )}
              </>
            )}
            {tab === "effective" && (
              <>
                {preview?.diff && (
                  <p className="profile-notice">
                    {t(
                      "Показаны настройки после проверенных правок.",
                      "Showing effective settings for the validated changes.",
                    )}
                  </p>
                )}
                <EffectiveProfile
                  effective={preview?.effective ?? profile.effective}
                  t={t}
                />
              </>
            )}
            {tab === "context" && (
              <ProfileContext
                profile={profile}
                data={data}
                project={project}
                t={t}
              />
            )}
            {tab === "history" && (
              <section className="profile-history">
                {profile.history.length ? (
                  <ul>
                    {profile.history.map((revision) => (
                      <li key={revision.version}>
                        <button
                          type="button"
                          disabled={busy}
                          aria-pressed={
                            historical?.version === revision.version
                          }
                          onClick={() => void loadRevision(revision.version)}
                        >
                          {t("Версия", "Version")} {revision.version}
                        </button>
                        <span>
                          {date(revision.at, t)} · {revision.actor}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t(
                      "Сохранённых версий пока нет.",
                      "No saved versions yet.",
                    )}
                  </p>
                )}
                {historical && (
                  <div className="profile-history-compare">
                    <section>
                      <h3>
                        {t("Версия", "Version")} {historical.version}
                      </h3>
                      <pre>{historical.toml}</pre>
                    </section>
                    <section>
                      <h3>
                        {t("Текущая версия", "Current revision")}{" "}
                        {profile.version}
                      </h3>
                      <pre>{profile.toml}</pre>
                    </section>
                  </div>
                )}
              </section>
            )}
          </>
        ) : (
          !busy && (
            <button
              type="button"
              onClick={() => setReload((value) => value + 1)}
            >
              {t("Повторить загрузку", "Retry loading")}
            </button>
          )
        )}
        {busy && (
          <p className="profile-caption" role="status">
            {pending === "update"
              ? t("Сохранение…", "Saving…")
              : t("Чтение профиля…", "Loading profile…")}
          </p>
        )}
        {error && (
          <p className="profile-error" role="alert">
            {error === "load"
              ? t(
                  "Не удалось загрузить профиль.",
                  "Could not load the profile.",
                )
              : error}
          </p>
        )}
        {notice && (
          <p role="status">
            {notice === "saved"
              ? t("Профиль сохранён.", "Profile saved.")
              : notice === "valid"
                ? t(
                    "Проверка пройдена. Просмотрите изменения.",
                    "Validation passed. Review the changes.",
                  )
                : t(
                    "Различий с сохранённой версией нет.",
                    "No changes from the saved version.",
                  )}
          </p>
        )}
      </div>
    </dialog>
  );
}

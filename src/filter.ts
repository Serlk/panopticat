import type { Data, EventRow, Project } from "./api";
import type { Task } from "./types";

export const scopes = [
  "overview",
  "projects",
  "agents",
  "graph",
  "board",
  "timeline",
  "reviews",
  "quotas",
  "events",
  "settings",
  "providers",
  "command",
  "repositories",
  "order",
  "memory",
  "vectors",
  "lab",
  "efficiency",
] as const;

type Filters = {
  scope: (typeof scopes)[number];
  q: string;
  project: string;
  owner: string;
  status: string;
  hours: number;
  now: number;
};

function projectText(project: Project) {
  return [
    project.name,
    project.id,
    project.root,
    project.description,
    project.project_type,
    project.group,
    project.component,
    project.technology_stack?.join(" "),
    ...(project.evidence?.stack ?? []).flatMap((item) => [
      item.name,
      ...item.markers,
    ]),
    ...(project.evidence?.components ?? []),
    ...(project.evidence?.documents ?? []),
    project.goals,
    project.branch,
    project.revision,
    project.stage,
    ...project.milestones,
    project.allowed
      ? (
          project.providers ??
          (project.kimi_enabled === false ? ["codex"] : ["kimi"])
        )
          .filter((name) => name !== "kimi" || project.kimi_enabled !== false)
          .join(" ")
      : "watch",
    project.archived ? "архив archived" : "",
  ].join(" ");
}

function taskText(task: Task) {
  return [
    task.title,
    task.project,
    task.category,
    task.milestone,
    task.module,
    task.criteria,
    task.task_id,
    task.summary,
    task.kind,
    task.owner,
    task.status,
    task.model,
    task.session,
    task.reason,
    task.routing_reason,
    task.rollback,
    task.pending_rollback,
    task.changed.join(" "),
  ].join(" ");
}

function eventText(event: EventRow) {
  return [
    event.event_type,
    event.event_type.replaceAll("_", " "),
    event.source,
    event.agent_id,
    event.project_id,
    event.task_id,
    event.session_id,
    event.severity,
    JSON.stringify(event.sanitized_payload),
  ].join(" ");
}

function normalize(text: string) {
  return text.normalize("NFKC").toLowerCase().replaceAll("ё", "е");
}

export function searchMatcher(query: string) {
  const terms = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return (...fields: unknown[]) => {
    if (!terms.length) return true;
    const text = normalize(fields.join(" "));
    return terms.every((term) => text.includes(term));
  };
}

export function filterData(
  data: Pick<Data, "tasks" | "projects" | "events">,
  { scope, q, project, owner, status, hours, now }: Filters,
) {
  const searchable = scope !== "settings" && scope !== "quotas";
  const query = searchable ? q.trim() : "";
  const matches = searchMatcher(query);

  if (scope === "projects")
    return {
      tasks: data.tasks,
      list: data.projects.filter((item) =>
        query.length
          ? matches(projectText(item))
          : !project || project === item.id,
      ),
      events: [],
    };

  const projectNames = new Map(
    data.projects.map((item) => [item.id, item.name]),
  );
  const projects = data.projects.filter(
    (item) => !project || item.id === project,
  );
  const eventScope = data.events.filter(
    (event) =>
      (!project || project === event.project_id) &&
      (!owner || event.agent_id.startsWith(owner)) &&
      (!hours || now - event.timestamp < hours * 3600),
  );
  const eventsByTask = new Map<string, EventRow[]>();
  if (scope === "agents")
    for (const event of eventScope) {
      if (!event.task_id) continue;
      const rows = eventsByTask.get(event.task_id) || [];
      rows.push(event);
      eventsByTask.set(event.task_id, rows);
    }
  const graphProjects = new Set(
    scope === "graph" && (query.length || (!owner && !status && !hours))
      ? projects
          .filter((item) => matches(projectText(item)))
          .map((item) => item.id)
      : [],
  );
  const tasks = data.tasks.filter((task) => {
    if (
      (project && project !== task.project) ||
      (owner && owner !== task.owner) ||
      (status && status !== task.status) ||
      (hours && now - task.updated >= hours * 3600)
    )
      return false;
    if (scope === "agents" && task.source !== "worker") return false;
    if (
      scope === "reviews" &&
      (task.kind !== "task" ||
        (["QUEUED", "RUNNING"].includes(task.status) && !task.iterations))
    )
      return false;
    if (!query.length || (scope === "graph" && graphProjects.has(task.project)))
      return true;

    const events = eventsByTask.get(task.task_id) || [];
    return matches(
      projectNames.get(task.project),
      taskText(task),
      scope === "agents" ? events.map(eventText).join(" ") : "",
      scope === "timeline"
        ? task.history.map(([, state]) => state).join(" ")
        : "",
      scope === "reviews"
        ? [
            task.reviewed,
            task.approval,
            task.result_revision,
            task.commit,
          ].join(" ")
        : "",
    );
  });
  const taskIds = new Set(tasks.map((task) => task.task_id));
  const taskProjects = new Set(tasks.map((task) => task.project));
  const statuses = new Map(
    data.tasks.map((task) => [task.task_id, task.status]),
  );
  const codexAgents = new Set(
    scope === "agents"
      ? eventScope
          .filter(
            (event) =>
              event.source === "codex" &&
              (!query.length ||
                matches(projectNames.get(event.project_id), eventText(event))),
          )
          .map((event) => event.agent_id)
      : [],
  );
  const events = eventScope.filter((event) => {
    if (status && scope !== "events" && statuses.get(event.task_id) !== status)
      return false;
    if (scope === "events")
      return (
        !query.length ||
        matches(projectNames.get(event.project_id), eventText(event))
      );
    if (scope === "agents")
      return codexAgents.has(event.agent_id) || taskIds.has(event.task_id);
    if (scope === "overview" && query.length) return taskIds.has(event.task_id);
    return true;
  });
  const list =
    scope === "graph"
      ? projects.filter(
          (item) => graphProjects.has(item.id) || taskProjects.has(item.id),
        )
      : projects;
  return { tasks, list, events };
}

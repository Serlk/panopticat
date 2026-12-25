import type { Data } from "./api";
export function filterData(
  d: Pick<Data, "tasks" | "projects" | "events">,
  q: string,
  project: string,
  owner: string,
  status: string,
  hours: number,
  now: number,
) {
  const norm = (value: string) =>
    value.normalize("NFKC").toLowerCase().replaceAll("ё", "е");
  const terms = norm(q.trim()).split(/\s+/).filter(Boolean);
  const match = (...values: unknown[]) => {
    if (!terms.length) return true;
    const text = norm(values.join(" "));
    return terms.every((t) => text.includes(t));
  };
  const projectText = new Map(
    d.projects.map((x) => [
      x.id,
      [
        x.name,
        x.id,
        x.root,
        x.description,
        x.project_type,
        x.group,
        x.component,
        x.technology_stack?.join(" "),
        x.goals,
        x.branch,
        x.revision,
        x.stage,
        ...x.milestones,
        !x.allowed ? "watch" : x.kimi_enabled === false ? "codex" : "kimi",
        x.archived ? "архив archived" : "",
      ].join(" "),
    ]),
  );
  const tasks = d.tasks.filter(
    (x) =>
      (!project || project === x.project) &&
      (!owner || owner === x.owner) &&
      (!status || status === x.status) &&
      (!hours || now - x.updated < hours * 3600) &&
      match(
        projectText.get(x.project),
        x.title,
        x.category,
        x.milestone,
        x.module,
        x.criteria,
        x.task_id,
        x.summary,
        x.kind,
        x.owner,
        x.status,
        x.model,
        x.session,
        x.reason,
        x.changed.join(" "),
      ),
  );
  const statuses = new Map(d.tasks.map((x) => [x.task_id, x.status]));
  const taskIds = new Set(tasks.map((x) => x.task_id));
  const matched = new Set(tasks.map((x) => x.project));
  const list = d.projects.filter(
    (x) =>
      (!project || x.id === project) &&
      (matched.has(x.id) ||
        (!owner && !status && !hours && match(projectText.get(x.id)))),
  );
  const events = d.events.filter(
    (x) =>
      (!project || project === x.project_id) &&
      (!owner || x.agent_id.startsWith(owner)) &&
      (!hours || now - x.timestamp < hours * 3600) &&
      (!status || statuses.get(x.task_id) === status) &&
      (taskIds.has(x.task_id) ||
        match(
          projectText.get(x.project_id),
          x.event_type,
          x.source,
          x.agent_id,
          x.task_id,
          x.session_id,
          x.severity,
          JSON.stringify(x.sanitized_payload),
        )),
  );
  return { tasks, list, events };
}

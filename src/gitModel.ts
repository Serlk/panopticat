export type Commit = {
  hash: string;
  parents: string[];
  timestamp: number;
  message: string;
  author?: string;
  committer?: string;
};
export type GitFile = {
  path: string;
  previous_path?: string | null;
  index: string;
  worktree: string;
  kind: string;
};
export type Repository = {
  repository_id: string;
  project_id: string;
  name: string;
  root: string;
  repository_type: string;
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number | null;
  behind: number | null;
  status: string;
  staged: number | null;
  modified: number | null;
  untracked: number | null;
  conflicts: number | null;
  remote_status: string;
  remotes: string[];
  worktrees: number | null;
  active_tasks: number;
  review_tasks: number;
  scanned_at: number;
  branch_state?: string;
  default_branch?: string | null;
  operations?: string[];
  ci_status?: string;
};
export type GitBranch = {
  name: string;
  head: string;
  kind: string;
  current: boolean;
  upstream: string | null;
};
export type Workspace = {
  path: string | null;
  head: string | null;
  branch: string | null;
  detached: boolean;
  accessible: boolean;
};
export type GitTask = {
  task_id: string;
  title?: string;
  owner: string;
  status: string;
  branch: string;
  base_revision: string;
  result_revision: string | null;
  changed: string[] | null;
  paths?: string[] | null;
  commit: string | null;
  rollback?: string | null;
  pending_rollback?: string | null;
  tests: { exit: number }[];
  approval: string | null;
};
export type Page = { next_offset?: number | null };
export type RepoList = Page & { repositories: Repository[] };
export type GitStatus = Page & { repository: Repository; files: GitFile[] };
export type GitHistory = Page & { commits: Commit[] };
export type GitCommit = Page & { commit: Commit; files: GitFile[] };
export type GitDiff = Page & { text: string; truncated: boolean };

export function gitEndpoint(
  id: string,
  action: string,
  offset = 0,
  ref = "",
  other = "",
  project = "",
) {
  const params = new URLSearchParams({ action, offset: String(offset) });
  if (ref) params.set("ref", ref);
  if (other) params.set("other", other);
  if (project) params.set("project_id", project);
  return "git/" + encodeURIComponent(id) + "?" + params;
}

// git log is topologically ordered, with children before parents. Reuse lanes
// across first parents and assign free lanes to pending merge parents.
export function commitLanes(commits: Commit[]) {
  const pending: (string | undefined)[] = [];
  const visible = new Set(commits.map(({ hash }) => hash));
  return commits.map((commit, row) => {
    const index = pending.indexOf(commit.hash);
    const lane = index >= 0 ? index : freeLane();
    pending[lane] = undefined;
    for (const [i, parent] of commit.parents.entries()) {
      if (!visible.has(parent) || pending.includes(parent)) continue;
      const parentLane = i === 0 ? lane : freeLane();
      pending[parentLane] = parent;
    }
    return { commit, row, lane };
  });
  function freeLane() {
    const open = pending.indexOf(undefined);
    return open === -1 ? pending.length : open;
  }
}

export function gitPathOverlap(tasks: GitTask[]) {
  const owners = new Map<string, Set<string>>();
  for (const task of tasks) {
    if (
      ![
        "RUNNING",
        "QUEUED",
        "WAITING_FOR_PROVIDER",
        "REVIEW_PENDING",
        "CHANGES_REQUESTED",
        "APPROVED",
      ].includes(task.status)
    )
      continue;
    for (const path of task.changed ?? []) {
      if (path === "[redacted]") continue;
      const tasksForPath = owners.get(path) ?? new Set<string>();
      tasksForPath.add(task.task_id);
      owners.set(path, tasksForPath);
    }
  }
  return [...owners].flatMap(([path, ids]) =>
    ids.size > 1 ? [{ path, tasks: [...ids] }] : [],
  );
}

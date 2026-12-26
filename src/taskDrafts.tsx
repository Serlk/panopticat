import { createContext, useContext, useState, type ReactNode } from "react";
import type { Task } from "./types";

export const cardFields = (x?: Task) => ({
  title: x?.title || "",
  criteria: x?.criteria || "",
  priority: x?.priority || 0,
  milestone: x?.milestone || null,
  owner: x?.owner || "unassigned",
  status: x?.status || "CREATED",
  parent_id: x?.planning_parent || x?.parent_id || null,
});

export const newDraft = (x?: Task) => ({
  card: cardFields(x),
  role: "",
  provider: "auto",
  paths: "",
  kind: "task",
  scriptName: "",
  risk: "normal",
  complexity: "normal",
  localOnly: false,
  dependencies: [] as string[],
});
export type TaskDraft = ReturnType<typeof newDraft>;

const Context = createContext<Map<string, TaskDraft> | undefined>(undefined);

export function TaskDraftProvider({ children }: { children: ReactNode }) {
  const [drafts] = useState(() => new Map<string, TaskDraft>());
  return <Context.Provider value={drafts}>{children}</Context.Provider>;
}

export function useTaskDrafts() {
  const drafts = useContext(Context);
  const [fallback] = useState(() => new Map<string, TaskDraft>());
  return drafts ?? fallback;
}

export function rememberDraft(
  drafts: Map<string, TaskDraft>,
  project: string,
  draft: TaskDraft,
) {
  drafts.delete(project);
  if (!project || JSON.stringify(draft) === JSON.stringify(newDraft())) return;
  drafts.set(project, draft);
  if (drafts.size > 24) {
    const oldest = drafts.keys().next().value;
    if (oldest !== undefined) drafts.delete(oldest);
  }
}

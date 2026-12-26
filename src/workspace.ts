export const maxTabs = 16;
export type View = {
  page: number;
  project: string;
  owner: string;
  status: string;
  hours: number;
  queries: Record<number, string>;
  id: string;
  list: boolean;
  openOnly: boolean;
};
export type Tab = {
  key: string;
  pinned: boolean;
  view: View;
  past: View[];
  future: View[];
};
export type Space = { tabs: Tab[]; active: string; closed: Tab[] };
export type Action =
  | { type: "patch"; patch: Partial<View>; navigate?: boolean }
  | { type: "open"; key: string; project: string; page: number; id?: string }
  | { type: "activate" | "close" | "pin"; key: string }
  | { type: "history"; delta: number }
  | { type: "restore" }
  | { type: "reorder"; from: string; to: string }
  | { type: "validate"; projects: Set<string> };
export const baseView = (project = "", page = 0): View => ({
  page,
  project,
  owner: "",
  status: "",
  hours: 0,
  queries: {},
  id: "",
  list: false,
  openOnly: false,
});
function tab(key: string, view: View, pinned = false): Tab {
  return { key, pinned, view, past: [], future: [] };
}
export function initial(): Space {
  return { tabs: [tab("home", baseView(), true)], active: "home", closed: [] };
}
export function current(s: Space) {
  return s.tabs.find((x) => x.key === s.active) ?? s.tabs[0];
}
export function reduceSpace(s: Space, a: Action): Space {
  const t = current(s);
  const replace = (next: Tab) => ({
    ...s,
    tabs: s.tabs.map((x) => (x.key === t.key ? next : x)),
  });
  switch (a.type) {
    case "patch": {
      const view = { ...t.view, ...a.patch };
      if (
        a.navigate &&
        (view.page !== t.view.page ||
          view.project !== t.view.project ||
          view.list !== t.view.list)
      ) {
        return replace({
          ...t,
          view,
          past: [...t.past.slice(-29), t.view],
          future: [],
        });
      }
      return replace({ ...t, view });
    }
    case "open": {
      if (s.tabs.length >= maxTabs || s.tabs.some((x) => x.key === a.key))
        return s;
      const next = tab(a.key, {
        ...baseView(a.project, a.page),
        id: a.id || "",
      });
      return { ...s, active: next.key, tabs: [...s.tabs, next] };
    }
    case "activate":
      return s.tabs.some((x) => x.key === a.key) ? { ...s, active: a.key } : s;
    case "close": {
      const idx = s.tabs.findIndex((x) => x.key === a.key);
      if (idx < 0 || s.tabs[idx].pinned) return s;
      return {
        tabs: s.tabs.filter((x) => x.key !== a.key),
        active:
          s.active === a.key ? s.tabs[Math.max(0, idx - 1)].key : s.active,
        closed: [...s.closed.slice(-7), s.tabs[idx]],
      };
    }
    case "pin": {
      if (a.key === "home") return s;
      const tabs = s.tabs.map((x) =>
        x.key === a.key ? { ...x, pinned: !x.pinned } : x,
      );
      return {
        ...s,
        tabs: tabs.sort((x, y) => Number(y.pinned) - Number(x.pinned)),
      };
    }
    case "restore": {
      const next = s.closed.at(-1);
      if (!next || s.tabs.length >= maxTabs) return s;
      return {
        tabs: [...s.tabs, next],
        active: next.key,
        closed: s.closed.slice(0, -1),
      };
    }
    case "history": {
      const back = a.delta < 0;
      const src = back ? t.past : t.future,
        dst = back ? t.future : t.past;
      const view = src.at(-1);
      if (!view) return s;
      return replace({
        ...t,
        view,
        [back ? "past" : "future"]: src.slice(0, -1),
        [back ? "future" : "past"]: [...dst.slice(-29), t.view],
      });
    }
    case "reorder": {
      const tabs = s.tabs.slice(),
        i = tabs.findIndex((x) => x.key === a.from),
        j = tabs.findIndex((x) => x.key === a.to);
      if (i < 1 || j < 1 || i === j || tabs[i].pinned !== tabs[j].pinned)
        return s;
      tabs.splice(j, 0, ...tabs.splice(i, 1));
      return { ...s, tabs };
    }
    case "validate": {
      const ok = (v: View) => !v.project || a.projects.has(v.project);
      const clean = (x: Tab) => ({
        ...x,
        past: x.past.filter(ok),
        future: x.future.filter(ok),
      });
      const tabs = s.tabs
        .filter((x) => x.key === "home" || ok(x.view))
        .map((x) => (ok(x.view) ? clean(x) : initial().tabs[0]));
      return {
        tabs,
        active: tabs.some((x) => x.key === s.active) ? s.active : "home",
        closed: s.closed.filter((x) => ok(x.view)).map(clean),
      };
    }
  }
}
// Only navigation identifiers survive restart. Do not persist text, history, task content or credentials.
export function encodeSpace(s: Space) {
  return JSON.stringify({
    v: 1,
    active: s.active,
    tabs: s.tabs.map(({ key, pinned, view }) => ({
      key,
      pinned,
      page: view.page,
      project: key === "home" ? "" : view.project,
      list: view.list,
    })),
  });
}
export function decodeSpace(raw: string | null): Space {
  try {
    const parsed = JSON.parse(raw || "null"),
      s = initial();
    if (
      parsed?.v !== 1 ||
      !Array.isArray(parsed.tabs) ||
      parsed.tabs.length > maxTabs
    )
      return s;
    for (const x of parsed.tabs) {
      if (
        !x ||
        !Number.isInteger(x.page) ||
        x.page < 0 ||
        x.page > 13 ||
        typeof x.project !== "string" ||
        x.project.length > 128 ||
        typeof x.key !== "string"
      )
        continue;
      const view = { ...baseView(x.project, x.page), list: x.list === true };
      if (x.key === "home") s.tabs[0].view = { ...view, project: "" };
      else if (
        /^[a-f0-9]{32}$/.test(x.key) &&
        !s.tabs.some((t) => t.key === x.key)
      )
        s.tabs.push(tab(x.key, view, x.pinned === true));
    }
    if (s.tabs.some((x) => x.key === parsed.active)) s.active = parsed.active;
    return s;
  } catch {
    return initial();
  }
}

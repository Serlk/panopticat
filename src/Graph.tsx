import { taskStageLabel } from "./TaskActions";
import { GraphPinch } from "./GraphPinch";
import { useRef, useEffect, useState, useMemo } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import { criticalPath } from "./path.ts";
import { dependencySatisfied } from "./dependencies";
import { providerRoute } from "./segments";
import type { Task } from "./types";
import { color, type T, type Project } from "./api";
const viewports = new Map<string, { x: number; y: number; zoom: number }>();
const elk = new ELK();
type TaskX = Task & {
  parent_id?: string | null;
  source?: string;
  milestone?: string | null;
};
const cut = (s: string, n = 42) => (s.length > n ? s.slice(0, n) + "…" : s);
const types = {
  item: ({ data }: any) => (
    <div className={"node " + data.cls}>
      <Handle type="target" position={Position.Left} />
      <small>{data.kind}</small>
      <strong>{data.text}</strong>
      <Handle type="source" position={Position.Right} />
    </div>
  ),
};
export default function Graph({
  extra,
  viewportKey,
  tasks,
  projects,
  scope,
  select,
  t,
}: {
  tasks: TaskX[];
  projects: Project[];
  extra?: React.ReactNode;
  viewportKey: string;
  scope: string;
  select: (id: string) => void;
  t: T;
}) {
  const [focus, fullscreen] = useState(false);
  const flow = useRef<
    import("@xyflow/react").ReactFlowInstance<Node, Edge> | null
  >(null);
  const graph = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = graph.current;
    if (!root) return;
    let size = root.clientWidth + ":" + root.clientHeight;
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      const now = root.clientWidth + ":" + root.clientHeight;
      if (now === size) return;
      size = now;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        void flow.current?.fitView();
      }, 120);
    });
    observer.observe(root);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, []);
  useEffect(() => {
    if (!focus) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".drawer,dialog[open]"))
        fullscreen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [focus]);
  const storage = "pc.graph.pins.v1." + scope;
  const pins = useRef(new Map<string, { x: number; y: number }>());
  const topology = useRef("");
  const [generation, reset] = useState(0);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storage) || "[]");
      const entries = raw.filter(
        ([id]: [string]) => typeof id === "string" && !id.startsWith("m:"),
      );
      if (entries.length !== raw.length)
        localStorage.setItem(storage, JSON.stringify(entries));
      for (const [key, point] of entries.slice(-500)) {
        if (
          typeof key === "string" &&
          Number.isFinite(point.x) &&
          Number.isFinite(point.y)
        )
          pins.current.set(key, point);
      }
    } catch {
      pins.current.clear();
    }
  }, [storage]);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]),
    [edges, setEdges] = useState<Edge[]>([]);
  const [detail, setDetail] = useState(false),
    [critical, setCritical] = useState(true),
    [collapsed, collapse] = useState<string[]>([]);
  const all = useMemo(
    () =>
      JSON.stringify(
        tasks.map((x) => [
          x.task_id,
          x.execution_time,
          x.project,
          x.title,
          x.kind,
          x.status,
          x.rollback,
          x.pending_rollback,
          x.phase,
          x.origin_turn,
          x.related_reads,
          x.owner,
          x.reason,
          x.depends_on,
          x.parent_id ?? null,
          x.source ?? null,
          x.milestone ?? null,
          x.retry,
          x.attempts,
          x.reviewed,
          x.artifacts,
          x.iterations,
          x.tests.length,
          x.commit,
        ]),
      ),
    [tasks],
  );
  const pk = useMemo(
    () => JSON.stringify(projects.map((p) => [p.id, p.name, p.milestones])),
    [projects],
  );
  useEffect(() => {
    let valid = true;
    const collapsedProjects = new Set(collapsed);
    const visibleTasks = tasks.filter(
      (x) => !collapsedProjects.has("p:" + x.project),
    );
    const taskById = new Map(visibleTasks.map((task) => [task.task_id, task]));
    const path = critical
      ? criticalPath(visibleTasks, { requireDependency: true })
      : [];
    const pathOrder = new Map(path.map((id, i) => [id, i]));
    const ns = new Map<string, Node>(),
      es: Edge[] = [];
    const byProj = new Map<string, number>();
    for (const x of tasks)
      byProj.set(x.project, (byProj.get(x.project) ?? 0) + 1);
    function add(
      id: string,
      kind: string,
      text: string,
      cls: string,
      task?: string,
    ) {
      ns.set(id, {
        id,
        type: "item",
        position: { x: 0, y: 0 },
        data: { kind, text, cls, task },
      });
    }
    function link(a: string, b: string, label: string, lit = false) {
      es.push({
        id: JSON.stringify([a, b, label]),
        source: a,
        target: b,
        label,
        style: {
          stroke: lit ? "#f5b954" : "#526579",
          strokeWidth: lit ? 3 : 1.6,
        },
        labelStyle: { fill: "#9eacc1", fontSize: 10 },
        labelBgStyle: { fill: "var(--panel)" },
      });
    }
    const shown = (p: string) =>
      add(
        "p:" + p,
        t("ПРОЕКТ", "PROJECT"),
        cut(
          (collapsedProjects.has("p:" + p) ? "+ " : "− ") +
            (projects.find((q) => q.id === p)?.name ?? p) +
            " (" +
            (byProj.get(p) ?? 0) +
            ")",
          48,
        ),
        "blue",
      );
    const msId = (p: string, m: string) => "m:" + p + ":" + m;
    for (const p of projects) {
      shown(p.id);
      if (collapsedProjects.has("p:" + p.id)) continue;
      const seen = new Set<string>();
      for (const raw of p.milestones) {
        const m = raw.trim();
        if (!m || seen.has(m)) continue;
        seen.add(m);
        add(
          msId(p.id, m),
          t("ВЕХА", "MILESTONE"),
          cut(
            m +
              " (" +
              tasks.filter(
                (x) => x.project === p.id && (x.milestone ?? "").trim() === m,
              ).length +
              ")",
          ),
          "gold",
        );
        link("p:" + p.id, msId(p.id, m), t("этап", "milestone"));
      }
    }
    for (const x of tasks) {
      const id = x.task_id,
        p = "p:" + x.project;
      if (!ns.has(p)) shown(x.project);
      if (collapsedProjects.has(p)) continue;
      add(
        id,
        (x.source === "progress" ? t("Чат", "Chat") : x.kind) +
          "  /  " +
          (taskStageLabel(x, t) ?? x.status),
        cut(x.title),
        (x.rollback ? "gold" : color(x.status)) +
          (pathOrder.has(id) ? " critical" : ""),
        id,
      );
      const agent = "a:" + id;
      const route = providerRoute(x);
      if (
        x.source !== "progress" &&
        route.some((provider) => provider !== "unassigned")
      ) {
        const fallback =
          route.filter((provider) => provider !== "unassigned").length > 1;
        add(
          agent,
          fallback ? "FALLBACK" : "ASSIGNED",
          route.join(" → ") + " · " + id.slice(0, 7),
          fallback ? "gold" : "blue",
          id,
        );
      }
      if (detail) {
        for (const [kind, text] of [
          ["tests", x.tests.length ? String(x.tests.length) : ""],
          ["review", x.reviewed?.slice(0, 9)],
          ["artifacts", x.artifacts ? String(x.artifacts) : ""],
          ["commit", x.commit?.slice(0, 9)],
        ]) {
          if (!text || !kind) continue;
          add(kind + id, kind, text, "green", id);
        }
      }
    }
    for (const x of visibleTasks) {
      const id = x.task_id,
        p = "p:" + x.project;
      if (!ns.has(id)) continue;
      const ms = x.milestone?.trim()
        ? ns.get(msId(x.project, x.milestone.trim()))
        : undefined;
      link(ms ? ms.id : p, id, x.retry ? "task" : t("задача", "task"));
      for (const dep of x.depends_on)
        if (taskById.has(dep))
          link(
            dep,
            id,
            x.status === "QUEUED" && !dependencySatisfied(taskById.get(dep))
              ? t("блокирует", "blocks")
              : t("зависимость", "depends"),
            pathOrder.has(dep) && pathOrder.get(id) === pathOrder.get(dep)! + 1,
          );
      if (detail)
        for (const hint of x.related_reads ?? []) {
          const prior = taskById.get(hint.task_id);
          if (
            !prior ||
            prior.project !== x.project ||
            prior.task_id === id ||
            !ns.has(prior.task_id)
          )
            continue;
          es.push({
            id: JSON.stringify(["similarity", prior.task_id, id]),
            source: prior.task_id,
            target: id,
            label:
              hint.classification === "POSSIBLE_DUPLICATE"
                ? t("возможный повтор", "possible duplicate")
                : hint.classification === "STALE_RESULT"
                  ? t("другая версия", "different revision")
                  : t("похожая задача", "similar task"),
            className: "task-similarity",
            style: {
              stroke: "#b398e8",
              strokeDasharray: "5 5",
              strokeWidth: 1.6,
            },
            labelStyle: { fill: "var(--text)", fontSize: 10 },
            labelBgStyle: { fill: "var(--panel)" },
          });
        }
      if (x.origin_turn && ns.has(x.origin_turn))
        link(x.origin_turn, id, t("поручение", "delegated"));
      if (x.parent_id && ns.has(x.parent_id))
        link(x.parent_id, id, t("подзадача", "subtask"));
      if (x.retry && ns.has(x.retry)) link(id, x.retry, "retry");
      if (ns.has("a:" + id)) link(id, "a:" + id, "assigned");
      if (detail) {
        for (const [kind, text, edge] of [
          ["tests", x.tests.length ? String(x.tests.length) : "", "tested"],
          ["review", x.reviewed?.slice(0, 9), "reviewed"],
          ["artifacts", x.artifacts ? String(x.artifacts) : "", "produces"],
          ["commit", x.commit?.slice(0, 9), "integrated"],
        ]) {
          if (!text || !kind || !edge) continue;
          link(id, kind + id, edge);
        }
      }
    }
    const structure = JSON.stringify([
      [...ns.keys()].sort(),
      es.map((e) => [e.source, e.target]).sort(),
    ]);
    if (topology.current === structure) {
      setNodes((old) => old.map((n) => ({ ...n, data: ns.get(n.id)!.data })));
      setEdges(es);
      return;
    }
    const connected = new Set(es.flatMap((e) => [e.source, e.target]));
    const loose = [...ns.keys()].filter((id) => !connected.has(id)).sort();
    elk
      .layout({
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.layered.spacing.nodeNodeBetweenLayers": "102",
          "elk.spacing.nodeNode": "32",
        },
        children: [...connected].map((id) => ({ id, width: 204, height: 72 })),
        edges: es
          .filter((e) => e.className !== "task-similarity")
          .map((e) => ({
            id: e.id,
            sources: [e.source],
            targets: [e.target],
          })),
      })
      .then((g) => {
        if (!valid) return;
        topology.current = structure;
        const cols = Math.max(1, Math.ceil(Math.sqrt(loose.length * 0.75)));
        const positions = new Map(
          (g.children || []).map((c) => [c.id, { x: c.x!, y: c.y! }]),
        );
        const bottom = (g.children || []).reduce(
          (max, c) => Math.max(max, (c.y || 0) + 72),
          0,
        );
        loose.forEach((id, i) =>
          positions.set(id, {
            x: 12 + (i % cols) * 236,
            y: bottom + 40 + Math.floor(i / cols) * 94,
          }),
        );
        const current = [...ns.values()].map((n) => ({
          ...n,
          position: pins.current.get(n.id) ?? positions.get(n.id)!,
        }));
        setNodes(current);
        setEdges(es);
      });
    return () => {
      valid = false;
    };
  }, [all, pk, detail, critical, collapsed, t, generation]);
  return (
    <section className={"card graph-stage" + (focus ? " graph-focus" : "")}>
      <div className="row wrap pad">
        {extra || <b>{t("Зависимости", "Dependencies")}</b>}
        <div className="spacer" />
        <button aria-pressed={focus} onClick={() => fullscreen(!focus)}>
          {focus ? t("Свернуть", "Restore") : t("Развернуть", "Expand")}
        </button>
        <button
          onClick={() => {
            pins.current.clear();
            localStorage.removeItem(storage);
            topology.current = "";
            reset((n) => n + 1);
          }}
        >
          {t("Сбросить позиции", "Reset positions")}
        </button>
        <button onClick={() => setDetail(!detail)}>
          {detail ? "−" : "+"} {t("Детали", "Details")}
        </button>
        <button
          className={critical ? "accent" : ""}
          onClick={() => setCritical(!critical)}
        >
          {t("Критический путь", "Critical path")}
        </button>
      </div>
      <div ref={graph} className="graph">
        <ReactFlow
          onInit={(instance) => {
            flow.current = instance;
          }}
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onNodeDragStop={(_, n) => {
            pins.current.delete(n.id);
            pins.current.set(n.id, n.position);
            try {
              localStorage.setItem(
                storage,
                JSON.stringify(
                  [...pins.current]
                    .filter(([id]) => !id.startsWith("m:"))
                    .slice(-500),
                ),
              );
            } catch {
              /* keep session pins */
            }
          }}
          nodeTypes={types}
          nodesConnectable={false}
          minZoom={0.12}
          fitView={!viewports.has(viewportKey)}
          defaultViewport={viewports.get(viewportKey)}
          onMoveEnd={(_, v) => {
            viewports.set(viewportKey, v);
            if (viewports.size > 50)
              viewports.delete(viewports.keys().next().value!);
          }}
          onNodeClick={(_, n) =>
            n.id.startsWith("p:")
              ? collapse((c) =>
                  c.includes(n.id) ? c.filter((v) => v !== n.id) : [...c, n.id],
                )
              : n.data.task
                ? select(String(n.data.task))
                : undefined
          }
        >
          <GraphPinch minZoom={0.12} />
          <MiniMap
            pannable
            zoomable
            nodeColor="#587985"
            maskColor="#080d1888"
          />
          <Background color="#556179" />
          <Controls />
        </ReactFlow>
      </div>
    </section>
  );
}

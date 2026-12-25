import { useEffect, useState, useMemo } from "react";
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
import type { Task } from "./types";
import { color, type T, type Project } from "./api";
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
  tasks,
  projects,
  select,
  t,
}: {
  tasks: TaskX[];
  projects: Project[];
  select: (id: string) => void;
  t: T;
}) {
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
          x.project,
          x.title,
          x.kind,
          x.status,
          x.owner,
          x.reason,
          x.parent_id ?? null,
          x.source ?? null,
          x.milestone ?? null,
          x.retry,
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
    const path = critical ? criticalPath(tasks) : [];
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
        id: a + ">" + b,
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
          (collapsed.includes("p:" + p) ? "+ " : "− ") +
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
      if (collapsed.includes("p:" + p.id)) continue;
      const seen = new Set<string>();
      for (const raw of p.milestones) {
        const m = raw.trim();
        if (!m || seen.has(m)) continue;
        seen.add(m);
        add(
          msId(p.id, m),
          t("ВЕХА", "MILESTONE"),
          cut(m + " (" + tasks.filter((x) => x.project === p.id && (x.milestone ?? "").trim() === m).length + ")"),
          "gold",
        );
        link("p:" + p.id, msId(p.id, m), t("этап", "milestone"));
      }
    }
    for (const x of tasks) {
      const id = x.task_id,
        p = "p:" + x.project;
      if (!ns.has(p)) shown(x.project);
      if (collapsed.includes(p)) continue;
      add(
        id,
        x.kind + "  /  " + x.status,
        cut(x.title),
        color(x.status) + (path.includes(id) ? " critical" : ""),
        id,
      );
      const agent = "a:" + id;
      if (x.owner && x.owner !== "unassigned") {
        const fallback =
          x.owner === "codex" && x.source === "worker" && !!x.reason;
        add(
          agent,
          fallback ? "FALLBACK" : "ASSIGNED",
          x.owner + " · " + id.slice(0, 7),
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
    for (const x of tasks) {
      const id = x.task_id,
        p = "p:" + x.project;
      if (!ns.has(id)) continue;
      const ms = x.milestone?.trim()
        ? ns.get(msId(x.project, x.milestone.trim()))
        : undefined;
      link(ms ? ms.id : p, id, x.retry ? "task" : t("задача", "task"));
      for (const dep of x.depends_on)
        if (ns.has(dep))
          link(
            dep,
            id,
            x.status === "QUEUED" ? "blocks" : "depends",
            path.includes(dep) && path.indexOf(id) === path.indexOf(dep) + 1,
          );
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
    elk
      .layout({
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.layered.spacing.nodeNodeBetweenLayers": "102",
          "elk.spacing.nodeNode": "32",
        },
        children: [...ns.keys()].map((id) => ({ id, width: 204, height: 72 })),
        edges: es.map((e) => ({
          id: e.id,
          sources: [e.source],
          targets: [e.target],
        })),
      })
      .then((g) => {
        if (!valid) return;
        setNodes(
          g.children!.map((c) => ({
            ...ns.get(c.id)!,
            position: { x: c.x!, y: c.y! },
          })),
        );
        setEdges(es);
      });
    return () => {
      valid = false;
    };
  }, [all, pk, detail, critical, collapsed, t]);
  return (
    <section className="card">
      <div className="row pad">
        <b>{t("Зависимости", "Dependencies")}</b>
        <div className="spacer" />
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
      <div className="graph">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          nodeTypes={types}
          nodesConnectable={false}
          minZoom={0.12}
          fitView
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

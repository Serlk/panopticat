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
import { color, type T } from "./api";
const elk = new ELK();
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
  select,
  t,
}: {
  tasks: Task[];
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
          x.status,
          x.artifacts,
          x.iterations,
          x.owner,
          x.tests.length,
          x.commit,
        ]),
      ),
    [tasks],
  );
  useEffect(() => {
    let valid = true;
    const path = critical ? criticalPath(tasks) : [];
    const ns = new Map<string, Node>(),
      es: Edge[] = [];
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
    for (const x of tasks) {
      const id = x.task_id,
        p = "p:" + x.project;
      add(
        p,
        t("ПРОЕКТ", "PROJECT"),
        (collapsed.includes(p) ? "+ " : "− ") + x.project,
        "blue",
      );
      if (collapsed.includes(p)) continue;
      add(
        id,
        x.kind + "  /  " + x.status,
        x.title,
        color(x.status) + (path.includes(id) ? " critical" : ""),
        id,
      );
      link(p, id, x.retry ? "task" : t("задача", "task"));
      for (const dep of x.depends_on)
        if (tasks.some((q) => q.task_id === dep))
          link(
            dep,
            id,
            x.status === "QUEUED" ? "blocks" : "depends",
            path.includes(dep) && path.indexOf(id) === path.indexOf(dep) + 1,
          );
      if (x.retry && tasks.some((q) => q.task_id === x.retry))
        link(id, x.retry, "retry");
      const agent = "a:" + id;
      add(
        agent,
        x.owner === "codex" ? "FALLBACK" : "WORKER",
        x.owner + " · " + id.slice(0, 7),
        x.owner === "codex" ? "gold" : "blue",
        id,
      );
      link(id, agent, "assigned");
      if (detail) {
        for (const [kind, text, edge] of [
          ["tests", x.tests.length ? String(x.tests.length) : "", "tested"],
          ["review", x.reviewed?.slice(0, 9), "reviewed"],
          ["artifacts", x.artifacts ? String(x.artifacts) : "", "produces"],
          ["commit", x.commit?.slice(0, 9), "integrated"],
        ]) {
          if (!text || !kind || !edge) continue;
          add(kind + id, kind, text, "green", id);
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
        setNodes((old) => {
          const byId = new Map(old.map((n) => [n.id, n.position]));
          return g.children!.map((c) => ({
            ...ns.get(c.id)!,
            position: byId.get(c.id) || { x: c.x!, y: c.y! },
          }));
        });
        setEdges(es);
      });
    return () => {
      valid = false;
    };
  }, [all, detail, critical, collapsed, t]);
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
              : select(String(n.data.task))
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

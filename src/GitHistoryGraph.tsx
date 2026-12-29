import { GraphPinch } from "./GraphPinch";
import { useMemo } from "react";
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  type Node,
  type Edge,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { commitLanes, type Commit, type GitBranch } from "./gitModel";
import type { T } from "./api";

type CommitNode = Node<
  { commit: Commit; refs: string[]; active: boolean; head: boolean },
  "commit"
>;
const truncate = (text: string) =>
  text.length > 64 ? text.slice(0, 62) + "…" : text;

function GitNode({ data }: NodeProps<CommitNode>) {
  return (
    <div
      className={"git-node" + (data.active ? " active" : "")}
      title={data.commit.message}
    >
      <Handle type="target" position={Position.Top} />
      <strong>{data.commit.hash.slice(0, 10)}</strong>
      {data.head && <small className="badge green">HEAD</small>}
      <span>{truncate(data.commit.message)}</span>
      {data.refs.length > 0 && (
        <small className="git-ref">{data.refs.join(" · ")}</small>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const nodeTypes = { commit: GitNode };
export default function GitHistoryGraph({
  commits,
  branches,
  head,
  selected,
  select,
  t,
}: {
  commits: Commit[];
  branches: GitBranch[];
  head: string | null;
  selected: string;
  select: (id: string) => void;
  t: T;
}) {
  const { nodes, edges } = useMemo(() => {
    const refs = new Map<string, string[]>();
    for (const branch of branches) {
      refs.set(branch.head, [...(refs.get(branch.head) ?? []), branch.name]);
    }
    const visible = new Set(commits.map((commit) => commit.hash));
    const nodes: CommitNode[] = commitLanes(commits).map(
      ({ commit, lane, row }) => ({
        id: commit.hash,
        type: "commit",
        // Match .git-node before ResizeObserver measures the first visible row.
        initialWidth: 245,
        initialHeight: 70,
        position: { x: lane * 290, y: row * 96 },
        data: {
          commit,
          refs: refs.get(commit.hash) ?? [],
          head: commit.hash === head,
          active: commit.hash === selected,
        },
        ariaLabel: commit.hash.slice(0, 10) + " " + commit.message,
      }),
    );
    const edges: Edge[] = commits.flatMap(({ hash, parents }) =>
      parents
        .filter((parent) => visible.has(parent))
        .map((parent) => ({
          id: hash + ">" + parent,
          source: hash,
          target: parent,
          selectable: false,
          style: { stroke: "var(--blue)", strokeWidth: 1.5 },
        })),
    );
    return { nodes, edges };
  }, [commits, branches, head, selected]);
  return (
    <div className="git-graph" aria-label={t("Граф коммитов", "Commit graph")}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ maxZoom: 1.1 }}
        nodeTypes={nodeTypes}
        nodesDraggable={false}
        nodesConnectable={false}
        onlyRenderVisibleElements
        minZoom={0.06}
        onNodeClick={(_, node) => select(node.id)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          const el = (event.target as HTMLElement).closest<HTMLElement>(
            ".react-flow__node",
          );
          if (el?.dataset.id) select(el.dataset.id);
        }}
      >
        <Background />
        <GraphPinch minZoom={0.06} />
        <MiniMap pannable zoomable />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}

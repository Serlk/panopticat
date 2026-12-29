import { useEffect, useRef } from "react";
import { useReactFlow } from "@xyflow/react";
import { bindPinch } from "./pinch";

export function GraphPinch({ minZoom }: { minZoom: number }) {
  const marker = useRef<HTMLSpanElement>(null);
  const flow = useReactFlow();
  useEffect(() => {
    const root = marker.current?.closest<HTMLElement>(".react-flow");
    if (!root) return;
    return bindPinch(root, (cx, cy) => {
      const r = root.getBoundingClientRect();
      const x = cx - r.left,
        y = cy - r.top;
      const start = flow.getViewport();
      return (factor) => {
        const zoom = Math.max(minZoom, Math.min(2, start.zoom * factor));
        const ratio = zoom / start.zoom;
        void flow.setViewport({
          x: x - (x - start.x) * ratio,
          y: y - (y - start.y) * ratio,
          zoom,
        });
      };
    });
  }, [flow, minZoom]);
  return <span hidden ref={marker} />;
}

import { useEffect, useRef } from "react";
import { useReactFlow, type Viewport } from "@xyflow/react";

// GTK and WebKit deliver cumulative scale. Ctrl-wheel is incremental.
// Keep the graph point under the fingers stationary even at a zoom bound.
export function GraphPinch({ minZoom }: { minZoom: number }) {
  const marker = useRef<HTMLSpanElement>(null);
  const flow = useReactFlow();
  useEffect(() => {
    const root = marker.current?.closest<HTMLElement>(".react-flow");
    if (!root) return;
    // The native GTK event filter uses the title only to scope gesture handling.
    const previousTitle = document.title;
    document.title = "Panopticat · Graph";
    let start: Viewport | undefined;
    let x = 0,
      y = 0;
    function begin(cx: number, cy: number) {
      const r = root!.getBoundingClientRect();
      x = cx - r.left;
      y = cy - r.top;
      start = root!.contains(document.elementFromPoint(cx, cy))
        ? flow.getViewport()
        : undefined;
    }
    function scale(factor: number) {
      if (!start || !Number.isFinite(factor) || factor <= 0) return;
      const maxZoom = 2;
      const zoom = Math.max(minZoom, Math.min(maxZoom, start.zoom * factor));
      const ratio = zoom / start.zoom;
      void flow.setViewport({
        x: x - (x - start.x) * ratio,
        y: y - (y - start.y) * ratio,
        zoom,
      });
    }
    function native(ev: Event) {
      const detail = (ev as CustomEvent).detail;
      if (!Array.isArray(detail) || !detail.every(Number.isFinite)) return;
      const [phase, cx, cy, factor] = detail;
      if (phase === 0) begin(cx, cy);
      if (phase === 1) scale(factor);
      if (phase >= 2) start = undefined;
    }
    function gesture(ev: Event) {
      ev.preventDefault();
      ev.stopPropagation();
      const e = ev as MouseEvent & { scale: number };
      if (ev.type === "gesturestart") begin(e.clientX, e.clientY);
      if (ev.type === "gesturechange") scale(e.scale);
      if (ev.type === "gestureend") start = undefined;
    }
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (start) return;
      begin(e.clientX, e.clientY);
      scale(
        Math.exp(
          -Math.max(
            -2,
            Math.min(2, e.deltaY * (e.deltaMode === 1 ? 0.12 : 0.01)),
          ),
        ),
      );
      start = undefined;
    }
    const opts = { capture: true, passive: false };
    const gestures = ["gesturestart", "gesturechange", "gestureend"];
    for (const type of gestures) root.addEventListener(type, gesture, opts);
    root.addEventListener("wheel", wheel, opts);
    window.addEventListener("panopticat-pinch", native);
    return () => {
      document.title = previousTitle;
      for (const type of gestures)
        root.removeEventListener(type, gesture, true);
      root.removeEventListener("wheel", wheel, true);
      window.removeEventListener("panopticat-pinch", native);
    };
  }, [flow, minZoom]);
  return <span hidden ref={marker} />;
}

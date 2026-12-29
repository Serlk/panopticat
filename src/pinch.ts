// WebKit gestures and the Linux WebView bridge send cumulative factors.
// Ctrl-wheel events carry independent deltas. Keep one anchor for a gesture.
type Scale = (factor: number) => void;
export function bindPinch(
  root: HTMLElement | SVGSVGElement,
  anchor: (clientX: number, clientY: number) => Scale | undefined,
  touch = false,
) {
  const title = document.title;
  document.title = "Panopticat · Graph";
  let scale: Scale | undefined;
  let span = 0;
  function begin(x: number, y: number) {
    scale = root.contains(document.elementFromPoint(x, y))
      ? anchor(x, y)
      : undefined;
  }
  function change(factor: number) {
    if (Number.isFinite(factor) && factor > 0) scale?.(factor);
  }
  function native(ev: Event) {
    const detail = (ev as CustomEvent).detail;
    if (
      span ||
      !Array.isArray(detail) ||
      detail.length !== 4 ||
      !detail.every(Number.isFinite)
    )
      return;
    const [phase, x, y, factor] = detail;
    if (phase === 0) begin(x, y);
    else if (phase === 1) change(factor);
    else if (phase >= 2) scale = undefined;
  }
  function gesture(ev: Event) {
    ev.preventDefault();
    ev.stopPropagation();
    if (span) return;
    const e = ev as MouseEvent & { scale: number };
    if (ev.type === "gesturestart") begin(e.clientX, e.clientY);
    else if (ev.type === "gesturechange") change(e.scale);
    else scale = undefined;
  }
  function wheel(ev: Event) {
    const e = ev as WheelEvent;
    if (!e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (scale) return;
    begin(e.clientX, e.clientY);
    change(
      Math.exp(
        -Math.max(
          -2,
          Math.min(2, e.deltaY * (e.deltaMode === 1 ? 0.12 : 0.01)),
        ),
      ),
    );
    scale = undefined;
  }
  function fingers(event: Event) {
    const e = event as TouchEvent;
    // TouchEvent.touches includes fingers that started outside the map.
    const inside = Array.from(e.touches).filter(
      (t) => t.target instanceof Node && root.contains(t.target),
    );
    if (inside.length !== 2) {
      if (span) scale = undefined;
      span = 0;
      return;
    }
    e.preventDefault();
    const [a, b] = inside;
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (!span) {
      begin((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      span = distance;
    } else change(distance / span);
  }
  const controller = new AbortController();
  const options = { capture: true, passive: false, signal: controller.signal };
  for (const name of ["gesturestart", "gesturechange", "gestureend"])
    root.addEventListener(name, gesture, options);
  if (touch)
    for (const name of ["touchstart", "touchmove", "touchend", "touchcancel"])
      root.addEventListener(name, fingers, options);
  root.addEventListener("wheel", wheel, options);
  window.addEventListener("panopticat-pinch", native, {
    signal: controller.signal,
  });
  return () => {
    controller.abort();
    document.title = title;
  };
}

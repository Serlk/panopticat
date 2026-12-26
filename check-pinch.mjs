import { strict as assert } from "node:assert";
export async function assertPinch(page, selector) {
  const el = page.locator(selector + " .react-flow");
  await el.waitFor();
  await el.evaluate((root) =>
    root.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  await page.waitForTimeout(300);
  const result = await el.evaluate(async (root) => {
    const rect = root.getBoundingClientRect(),
      x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2;
    if (!root.contains(document.elementFromPoint(x, y)))
      throw Error("Graph anchor is outside the visible viewport");
    const scale = () =>
      new DOMMatrix(
        getComputedStyle(root.querySelector(".react-flow__viewport")).transform,
      ).a;
    const tick = () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const pageScale = visualViewport.scale;
    const before = scale(),
      f = before > 1 ? 0.65 : 1.55;
    const native = (phase, k) =>
      window.dispatchEvent(
        new CustomEvent("panopticat-pinch", { detail: [phase, x, y, k] }),
      );
    native(0, 1);
    native(1, f);
    native(2, f);
    await tick();
    const after = scale();
    const gesture = (type, k) =>
      root.dispatchEvent(
        Object.assign(
          new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
          { scale: k },
        ),
      );
    const canceled =
      !gesture("gesturestart", 1) &&
      !gesture("gesturechange", 1 / f) &&
      !gesture("gestureend", 1 / f);
    await tick();
    const returned = scale();
    const wheel = !root.dispatchEvent(
      new WheelEvent("wheel", {
        cancelable: true,
        bubbles: true,
        ctrlKey: true,
        clientX: x,
        clientY: y,
        deltaY: f > 1 ? -20 : 20,
      }),
    );
    await tick();
    return {
      pageScale,
      end: visualViewport.scale,
      before,
      after,
      returned,
      final: scale(),
      canceled,
      wheel,
    };
  });
  assert(result.wheel && result.canceled);
  assert.equal(result.pageScale, result.end);
  assert(
    Math.abs(result.after - result.before) > 0.001,
    JSON.stringify(result),
  );
  assert(
    Math.abs(result.returned - result.before) < 0.001,
    JSON.stringify(result),
  );
  assert.notEqual(result.final, result.returned);
}

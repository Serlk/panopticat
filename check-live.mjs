// Test harness only. The pairing code goes to the fixture through a private pipe.
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(Number.isInteger(port) && port > 1024 && port < 65536 && port !== 8765);
const burst = Number(process.argv[3] || 0);
const missLast = process.argv[4] === "miss-last";
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 950 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  await page.addInitScript((missLast) => {
    window.arrivals = [];
    window.EventSource = class extends EventSource {
      constructor(...args) {
        super(...args);
        this.addEventListener("open", () => {
          window.streaming = (window.streaming || 0) + 1;
        });
        this.addEventListener("message", (ev) => {
          const x = JSON.parse(ev.data);
          if (
            (x.agent_id === "codex-mcp" &&
              ["CARD_UPDATED", "CARD_CREATED"].includes(x.event_type)) ||
            (x.agent_id === "fixture-worker" &&
              x.event_type === "TASK_PROGRESS")
          ) {
            window.arrivals.push({
              id: x.event_id,
              at: performance.timeOrigin + performance.now(),
            });
            if (missLast && window.arrivals.length === 6) {
              // Keep the connection alive and withhold the last notification
              // from the application. The watchdog must recover from silence.
              ev.stopImmediatePropagation();
              window.withheld = true;
            }
          }
        });
      }
    };
  }, missLast);
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  await page.locator(".activity-overview").waitFor({ timeout: 23000 });
  await page.waitForFunction(() => window.streaming);
  const started = await page.evaluate(() => performance.now());
  for (let i = burst ? burst - 1 : 0; i < (burst || 6); i++) {
    await page.waitForTimeout(100 + i * 70);
    console.log("ready");
    const frame = await page.waitForFunction(
      (n) => {
        const item = document.querySelector(
          '.activity-overview button[title="Timing ' + n + '"]',
        );
        if (
          !item ||
          !item.getClientRects().length ||
          !item.innerText.includes("Timing " + n)
        )
          return false;
        return new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() =>
              resolve(performance.timeOrigin + performance.now()),
            ),
          ),
        );
      },
      i,
      { polling: "raf" },
    );
    const shown = await frame.jsonValue();
    await frame.dispose();
    await page.waitForFunction((n) => window.arrivals.length > n, i);
    const arrival = await page.evaluate((n) => window.arrivals[n], i);
    if (missLast && i === 5) {
      assert.equal(await page.evaluate(() => window.withheld), true);
      assert(shown - arrival.at > 4000 && shown - arrival.at < 9500);
    }
    const stats = await page.evaluate((start) => {
      const reads = performance
        .getEntriesByType("resource")
        .filter((x) => x.startTime >= start && x.name.endsWith("/api/monitor"));
      return {
        opens: window.streaming,
        seen: window.arrivals.map((x) => x.id),
        reads: reads.length,
        bytes: reads.reduce((b, x) => b + x.encodedBodySize, 0),
      };
    }, started);
    console.log(JSON.stringify({ ...arrival, shown, ...stats }));
  }
  assert.equal(await page.evaluate(() => window.arrivals.length), burst || 6);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

import { chromium } from "playwright";
import assert from "node:assert/strict";

const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  await page
    .locator("nav")
    .getByRole("button", { name: "Память", exact: true })
    .click();
  await page.locator(".codex-memory-row-toggle").click();
  await page.locator(".codex-memory-chart svg").waitFor();
  assert.match(await page.locator(".codex-memory").innerText(), /qemu/);
  assert.match(await page.locator(".codex-memory").innerText(), /6 ГиБ/);
  for (const [label, range] of [
    ["Сутки", "day"],
    ["Неделя", "week"],
  ]) {
    const response = page.waitForResponse((r) =>
      r.url().endsWith("?range=" + range),
    );
    await page.getByRole("button", { name: label, exact: true }).click();
    assert.equal((await response).status(), 200);
    await page.locator(".codex-memory-chart svg").waitFor();
  }
  assert.equal(await page.locator(".codex-memory-settings").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Web read-only, totals, consumer and history ranges OK");
} finally {
  await browser.close();
}

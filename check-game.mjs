import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { join } from "node:path";
const port = Number(process.argv[2]),
  out = process.argv[3];
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1040 },
  });
  page.setDefaultTimeout(13000);
  const errors = [],
    sources = [];
  page.on("pageerror", (err) => errors.push(err.name));
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (
      url.pathname.startsWith("/api/vehicledemo") ||
      /\/assets\/(VehicleDemo|ModelPreview)-/.test(url.pathname)
    )
      sources.push(url.pathname);
    if (url.protocol !== "data:" && url.origin !== "http://127.0.0.1:" + port)
      errors.push("external");
  });
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  async function nav(i) {
    const parent = i === 4 ? 3 : [2, 5].includes(i) ? 8 : i;
    const button = page.locator(`nav button[data-page="${parent}"]`);
    if (![0, 1, 3, 8].includes(parent) && !(await button.count()))
      await page.locator(".advanced-toggle").click();
    await button.click();
    if (parent !== i)
      await page.locator(`.view-switch [data-view="${i}"]`).first().click();
  }
  const projects = page.getByRole("combobox", { name: "Project", exact: true });
  async function pick(query) {
    await projects.click();
    await projects.fill(query);
    await page.getByRole("option").first().waitFor();
    await projects.press("Enter");
  }
  const search = page.getByLabel("Search", { exact: true });
  await nav(4);
  assert(await page.getByText("Новая задача", { exact: true }).isDisabled());
  await page.getByText("Подключить заново").waitFor();
  await nav(1);
  await pick("control");
  await search.fill("control-fixture");
  assert.equal(sources.length, 0);
  assert.equal(await page.locator(".loc").count(), 0);
  await page
    .locator(".tiles .card")
    .first()
    .screenshot({
      path: join(out, "control.png"),
      mask: [page.locator(".tiles .card > p:first-of-type")],
      maskColor: "#25303b",
    });
  await pick("vehicledemo");
  const panel = page.locator(".loc");
  await panel.waitFor();
  assert.equal(await panel.locator("[data-view]").count(), 12);
  await panel
    .locator(".loc-links button")
    .filter({ hasText: "bridge" })
    .first()
    .click();
  await panel.locator(".loc-focus h3").filter({ hasText: "bridge" }).waitFor();
  await panel.locator(".loc-doc").last().locator("pre").waitFor();
  await panel.screenshot({ path: join(out, "vehicledemo.png") });
  for (const name of [
    "subsystems",
    "gameplay",
    "rendering",
    "physics",
    "assets",
    "benchmarks",
    "debt",
    "bugs",
    "milestones",
    "review",
  ]) {
    await panel.locator('[data-view="' + name + '"]').click();
    if (name !== "review")
      await panel
        .locator(".loc-doc pre")
        .first()
        .waitFor({ state: "attached" });
    else await panel.locator(".loc-runs").waitFor();
  }
  await panel.locator("[data-view=preview]").click();
  await panel
    .locator("[data-preview-status]:not([data-preview-status=loading])")
    .waitFor({ timeout: 30000 });
  const state = await panel
    .locator("[data-preview-status]")
    .getAttribute("data-preview-status");
  console.log("Preview", state);
  await panel.screenshot({ path: join(out, "preview.png") });
  if (state === "ready") {
    const canvas = panel.locator("canvas");
    const a = await canvas.screenshot();
    await canvas.press("ArrowRight");
    await page.waitForTimeout(300);
    assert(!a.equals(await canvas.screenshot()));
  }
  await pick("control");
  await panel.waitFor({ state: "detached" });
  const count = sources.length;
  await page.waitForTimeout(3200);
  assert.equal(sources.length, count);
  assert.deepEqual(errors, []);
  console.log(
    "12 views, read-only, scope and switch checks passed; assets",
    sources.filter((x) => x.startsWith("/api/vehicledemo/asset/")).length,
  );
  assert.equal(state, "ready");
} finally {
  await browser.close();
}

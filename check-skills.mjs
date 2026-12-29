import { chromium } from "playwright";
import assert from "node:assert/strict";
const port = Number(process.env.SKILL_UI_PORT);
assert(port > 1024 && port !== 8765);
const base = `http://127.0.0.1:${port}`;
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const inputs = [];
  const digests = new Map();
  page.on("response", async (response) => {
    if (
      new URL(response.url()).pathname === "/api/skill-library" &&
      response.request().postDataJSON().action === "list"
    ) {
      for (const row of (await response.json()).projects)
        for (const item of row.items) digests.set(item.name, item.digest);
    }
  });
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/skill-library")
      inputs.push(req.postDataJSON());
  });
  await page.goto(base);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  const skills = page.getByRole("button", { name: "Навыки", exact: true });
  await skills.click();
  const lib = page.getByRole("region", { name: "Каталог навыков" });
  await lib.getByText("Системные навыки Codex").waitFor();
  await lib
    .locator(".skill-library-review")
    .getByText(/fixture-alpha-skill ↔ other · fixture-beta-skill/)
    .waitFor();
  const review = lib.locator(".skill-library-review");
  await review.getByText("Только локальный поиск", { exact: true }).waitFor();
  await review.getByText(/включая ожидание и обработку NPU/).waitFor();
  await review.getByText("Сравнить описания").click();
  assert.equal(
    await review
      .locator(".skill-library-item")
      .getByText(/SHA-256/)
      .count(),
    2,
  );
  await review.getByText("проверка бета").waitFor();
  assert(inputs.some((req) => req.action === "list" && req.after));
  const [a, b, c] = ["alpha", "beta", "gamma"].map((n) =>
    digests.get("fixture-" + n + "-skill"),
  );
  assert(a && b && c);
  await review.getByText("Проверить пропуски на своей выборке").click();
  const labels = review.getByLabel("Пары навыков в JSON");
  await labels.fill(
    JSON.stringify([
      { a, b, similar: true },
      { a, b: c, similar: false },
    ]),
  );
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Рассчитать локально" }).click();
  await review
    .getByRole("status")
    .getByText(/Пар в выборке 2/)
    .waitFor();
  assert.equal(await review.getByText("100%").count(), 4);
  assert.equal(inputs.filter((x) => x.action === "evaluate").length, 1);
  await labels.fill("[]");
  assert.equal(await review.getByText(/Пар в выборке 2/).count(), 0);
  await review.getByRole("button", { name: "Рассчитать локально" }).click();
  await review.getByRole("alert").waitFor();
  await review.getByRole("button", { name: "Выключить обход" }).click();
  await labels.waitFor({ state: "detached" });
  const catalogFilter = lib.getByRole("searchbox", { name: "Фильтр каталога" });
  await catalogFilter.fill("изолированная проверка альфа");
  assert.equal(await lib.locator(".skill-library-project").count(), 1);
  await lib.locator(".skill-library-project > summary").click();
  await lib.getByText("fixture-alpha-skill", { exact: true }).waitFor();
  assert.equal(
    await lib.getByText("fixture-beta-skill", { exact: true }).count(),
    0,
  );
  assert.equal(await lib.getByText(/fixture-only-instruction/).count(), 0);
  await lib.getByRole("button", { name: "Перейти к проекту" }).click();
  const query = lib.getByRole("searchbox", { name: "Поиск по навыкам" });
  await query.fill("fixture-alpha-skill");
  const resultPromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/skill-library") &&
      response.request().postDataJSON().action === "search",
  );
  await lib.getByRole("button", { name: "Поиск NPU" }).click();
  const result = await resultPromise;
  assert.equal(result.status(), 200);
  assert.equal((await result.json()).mode, "EXACT");
  const readPromise = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/skill-library") &&
      response.request().postDataJSON().action === "read",
  );
  await lib
    .getByRole("button", { name: "Открыть навык fixture-alpha-skill" })
    .click();
  const read = await readPromise;
  assert.equal(read.status(), 200);
  const dialog = page.getByRole("dialog", { name: "fixture-alpha-skill" });
  await dialog.getByText(/fixture-only-instruction/).waitFor();
  assert.equal(await dialog.locator("img,script").count(), 0);
  await dialog.getByRole("button", { name: "Копировать" }).click();
  await dialog.getByText("Скопировано").waitFor();
  assert.match(
    await page.evaluate(() => navigator.clipboard.readText()),
    /fixture-only-instruction/,
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await lib.getByText("Покрытие по категориям и агентам").click();
  await lib
    .getByRole("table")
    .getByText("Пробел", { exact: true })
    .first()
    .waitFor();
  assert.equal(
    await lib.getByRole("button", { name: "Включить проверку Codex" }).count(),
    0,
  );
  await lib.getByRole("button", { name: "Все проекты", exact: true }).click();
  const toggle = lib.getByRole("button", { name: "Включить проверку Codex" });
  const second = await context.newPage();
  second.setDefaultTimeout(12000);
  second.on("pageerror", (e) => errors.push(e.message));
  const peerCalls = [];
  second.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/skill-library")
      peerCalls.push(r.postDataJSON().action);
  });
  let releasePage;
  const waitForPage = new Promise((resolve) => {
    releasePage = resolve;
  });
  let unavailable = false;
  await second.route("**/api/skill-library", async (route) => {
    const body = route.request().postDataJSON();
    if (body.action === "list" && body.after) await waitForPage;
    if (body.action === "review" && unavailable) {
      unavailable = false;
      return route.fulfill({ status: 503, body: "Unavailable" });
    }
    await route.continue();
  });
  await second.goto(base);
  const midPage = second.waitForRequest(
    (r) => r.url().endsWith("/api/skill-library") && !!r.postDataJSON().after,
  );

  await second.getByRole("button", { name: "Навыки", exact: true }).click();
  const peer = second.locator(".skill-library-review");
  await midPage;
  const paged = peerCalls.filter((x) => x === "list").length;
  await review
    .getByRole("button", { name: "Включить локальный поиск" })
    .click();
  await review.getByText("Только локальный поиск", { exact: true }).waitFor();
  releasePage();
  await peer.getByText("Только локальный поиск", { exact: true }).waitFor();
  assert.equal(peerCalls.filter((x) => x === "list").length, paged);
  assert(peerCalls.includes("review"));
  unavailable = true;
  page.once("dialog", (confirmation) => confirmation.dismiss());
  await toggle.click();
  assert.equal(inputs.filter((r) => r.action === "configure").length, 2);
  page.once("dialog", (confirmation) => confirmation.accept());
  await toggle.click();
  await review.getByText("Поиск и проверка Codex", { exact: true }).waitFor();
  await second.getByText(/Данные обхода недоступны/).waitFor();
  await second.getByText("Системные навыки Codex").waitFor();

  await review
    .getByRole("button", { name: "Перейти на локальный поиск" })
    .click();
  await review.getByText("Только локальный поиск", { exact: true }).waitFor();
  await peer.getByText("Только локальный поиск", { exact: true }).waitFor();
  assert.equal(peerCalls.filter((x) => x === "list").length, paged);
  await second.close();
  page.once("dialog", (confirmation) => confirmation.accept());
  await toggle.click();
  await review.getByText("Поиск и проверка Codex", { exact: true }).waitFor();
  console.log("fixture-scan");
  await review.getByText(/На ревью/).waitFor();
  console.log("fixture-finish");
  await review.getByText("Оставить раздельными", { exact: true }).waitFor();
  await review.getByText("Разные ограничения", { exact: true }).waitFor();
  const disable = lib.getByRole("button", { name: "Выключить обход" });
  await disable.click();
  await review
    .getByText("Ежедневный обход выключен", { exact: true })
    .waitFor();
  assert.deepEqual(
    inputs.filter((r) => r.action === "configure").map((r) => r.mode),
    ["OFF", "LOCAL", "CODEX", "LOCAL", "CODEX", "OFF"],
  );

  const locked = await context.newPage();
  await locked.setViewportSize({ width: 385, height: 750 });
  locked.on("pageerror", (error) => errors.push(error.message));
  const scopedRequests = [];
  locked.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/skill-library")
      scopedRequests.push(r.postDataJSON());
  });
  await locked.addInitScript(() => {
    localStorage.setItem("lang", "en");
    const key = "b".repeat(32);
    localStorage.setItem(
      "pc.workspace.v1.web",
      JSON.stringify({
        v: 1,
        active: key,
        tabs: [
          { key: "home", page: 0, project: "" },
          { key, page: 19, project: "demo" },
        ],
      }),
    );
  });
  await locked.goto(base);
  const scoped = locked.getByRole("region", { name: "Skill catalog" });
  await scoped
    .getByRole("button", { name: "Open skill fixture-alpha-skill" })
    .waitFor();
  assert.equal(
    await scoped.getByRole("button", { name: "All projects" }).count(),
    0,
  );
  assert.equal(await scoped.getByText(/fixture-beta-skill/).count(), 0);
  assert.equal(await scoped.getByText(/Check misses/).count(), 0);
  assert.equal(
    await scoped.getByRole("button", { name: "Enable local search" }).count(),
    0,
  );
  assert(
    scopedRequests.length && scopedRequests.every((r) => r.project === "demo"),
  );
  assert(
    await locked.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.clientWidth,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Paginated group list, scoped exact search, safe reader and copy, coverage, local-only, Codex consent, SSE peer refresh and delayed verdict, project lock and narrow screen OK",
  );
} finally {
  await browser.close();
}

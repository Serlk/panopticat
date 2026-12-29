import { assertPinch } from "./check-pinch.mjs";
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const b = await chromium.launch({ headless: true, chromiumSandbox: true });
try {
  const p = await b.newPage({ viewport: { width: 1440, height: 950 } });
  p.setDefaultTimeout(7500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.name));
  let streams = 0;
  let recovering = false;
  let renewedSession = false;
  await p.route(
    "**/api/monitor",
    async (route) => {
      recovering = true;
      await route.fulfill({
        status: 409,
        json: { detail: "fixture state changed" },
      });
    },
    { times: 1 },
  );
  p.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/events") streams++;
    if (recovering && new URL(r.url()).pathname === "/api/session")
      renewedSession = true;
  });
  await p.goto("http://127.0.0.1:" + port);
  console.log((await p.locator("pre").innerText()).split(" ").at(-1));
  async function nav(i) {
    const parent = i === 4 ? 3 : [2, 5].includes(i) ? 8 : i;
    const button = p.locator(`nav button[data-page="${parent}"]`);
    if (![0, 1, 3, 8].includes(parent) && !(await button.count()))
      await p.locator(".advanced-toggle").click();
    await button.click();
    if (parent !== i)
      await p.locator(`.view-switch [data-view="${i}"]`).first().click();
  }
  const search = p.getByLabel("Search", { exact: true });
  const projects = p.getByRole("combobox", { name: "Project", exact: true });
  const list = p.getByRole("listbox");
  const options = list.getByRole("option");
  async function pick(field, query) {
    await field.click();
    await field.fill(query);
    await options.first().waitFor();
    await field.press("Enter");
    await list.waitFor({ state: "detached" });
  }
  async function countProjects() {
    await projects.click();
    assert.equal(await options.count(), 3);
    await projects.press("Escape");
  }
  await projects.waitFor({ timeout: 15000 });
  assert.equal(recovering, true);
  assert.equal(renewedSession, false);
  recovering = false;
  await p
    .locator(".activity-overview")
    .getByText("Нет отмеченных задач")
    .waitFor();
  await p
    .locator(".activity-overview")
    .getByTitle("Состояние последнего хода чата")
    .click();
  await p.getByText(/Переписка остаётся/).waitFor();
  await p.keyboard.press("Escape");
  assert.deepEqual(
    await p
      .locator("nav button[data-page]")
      .evaluateAll((buttons) => buttons.map((b) => Number(b.dataset.page))),
    [0, 1, 3, 8, 18, 14, 19],
  );
  assert.equal(await p.locator("nav .attention-nav").count(), 1);
  await nav(18);
  await p.locator(".codex-memory").waitFor();
  await nav(13);
  const supervisor = p.locator(".supervisor");
  await supervisor.getByText("Фоновый контроль").waitFor();
  await supervisor.getByText(/Правила и история проверок/).click();
  await supervisor.getByText(/Каждые 20 с/).waitFor();
  await supervisor.getByText(/Адаптивное распределение/).click();
  await supervisor.getByText(/сравниваем последние 10 оценок/).waitFor();
  await nav(7);
  await p.locator(".model-usage").getByText("Codex · чат").waitFor();
  await p
    .locator(".model-usage")
    .getByText(/1\s?240/)
    .waitFor();
  assert.match(
    await p.locator("[data-usage-coverage]").innerText(),
    /Полные замеры\s+1.*Частичные\s+0.*Без счётчиков\s+0/,
  );
  await p
    .locator(".model-usage")
    .getByText(/Прерванные ходы без события/)
    .waitFor();
  // Tab switches must reuse the original event stream.
  await nav(1);
  const demo = p.locator(".tiles section").filter({ hasText: "repo" }).first();
  await demo.getByRole("button", { name: "Профиль", exact: true }).click();
  const files = p.locator(".project-files");
  await files.locator("summary").click();
  await files.getByLabel("Поиск по пути").fill("app.py");
  await files.getByText("Найти", { exact: true }).click();
  await files.getByText("app.py", { exact: true }).click();
  await files.getByText(/def add/).waitFor();
  await p.getByLabel("Закрыть профиль").click();
  await p.getByText("Таблица", { exact: true }).click();
  const watch = p.locator(".project-line").filter({ hasText: "watch" });
  await watch.getByLabel("В избранное watch").click();
  await p.getByText("Избранное", { exact: true }).click();
  assert.equal(await p.locator(".project-line").count(), 1);
  await watch.getByTitle("Доска в новой вкладке").click();
  const tabs = p.locator(".workspace-tabs [role=tab]");
  assert.equal(await tabs.count(), 2);
  assert.equal(await projects.inputValue(), "watch");
  assert.equal(
    await p.locator('nav [data-page="4"], nav [data-page="5"]').count(),
    0,
  );
  const allStages = p.getByRole("button", { name: "Все стадии", exact: true });
  const boardColumns = p.locator(".task-board-populated > [data-lane]");
  assert.equal(await allStages.getAttribute("aria-pressed"), "false");
  await allStages.click();
  assert.equal(await boardColumns.count(), 9);
  await nav(5);
  await nav(4);
  assert.equal(await allStages.getAttribute("aria-pressed"), "true");
  assert.equal(await boardColumns.count(), 9);
  await allStages.click();
  assert.equal(await boardColumns.count(), 0);
  await p.getByText("Нет карточек по этим фильтрам", { exact: true }).waitFor();
  await p.getByText("Новая задача", { exact: true }).click();
  const projectInput = p
    .locator(".editor")
    .getByRole("combobox", { name: "Проект", exact: true });
  assert.equal(await projectInput.isDisabled(), true);
  await p.keyboard.press("Control+j");
  assert.equal(await p.locator(".workspace-dock").count(), 0);
  await p.keyboard.press("Escape");
  await p.locator(".task-editor-drawer").waitFor({ state: "detached" });
  await p.locator(".view-switch").getByLabel("Список").click();
  await p.locator(".task-board-list").waitFor();
  await nav(8);
  await p.keyboard.press("Alt+ArrowLeft");
  await p.locator(".task-board-list").waitFor();
  await p.keyboard.press("Control+j");
  const dock = p.locator(".workspace-dock");
  await dock.waitFor();
  await dock.getByText("Очередь", { exact: true }).click();
  assert.equal(
    await dock.locator(".dock-rows").getByText("demo", { exact: true }).count(),
    0,
  );
  await p.keyboard.press("Control+j");
  await dock.waitFor({ state: "detached" });
  await search.fill("transient tab filter");
  await tabs.last().focus();
  await p.keyboard.press("ArrowLeft");
  assert.equal(await search.inputValue(), "");
  await p.getByText("Карточки", { exact: true }).click();
  await tabs.last().click();
  assert.equal(await search.inputValue(), "transient tab filter");
  await p.getByLabel("Закрыть вкладку").click();
  await p.getByLabel("Вернуть вкладку").click();
  assert.equal(await search.inputValue(), "transient tab filter");
  assert.equal(streams, 1);
  await p.getByLabel("Закрепить", { exact: true }).click();
  await p.reload();
  await tabs.last().waitFor();
  assert.equal(await projects.inputValue(), "watch");
  assert.equal(await search.inputValue(), "");
  await p.getByLabel("Открепить", { exact: true }).click();
  await p.getByLabel("Закрыть вкладку").click();
  await nav(0);
  await p.keyboard.press("Control+p");
  await list.waitFor();
  assert(await projects.evaluate((input) => input === document.activeElement));
  await p.keyboard.press("Escape");
  await nav(3);
  await p.setViewportSize({ width: 640, height: 435 });
  const graph = p.locator(".graph");
  await graph.locator(".react-flow__node").first().waitFor();
  const graphRect = await graph.boundingBox();
  assert(
    graphRect &&
      graphRect.height >= 140 &&
      graphRect.y + graphRect.height <= 435,
    JSON.stringify(graphRect),
  );
  await p.getByText("Развернуть", { exact: true }).click();
  await p.locator(".graph-focus").waitFor();
  assert((await graph.boundingBox()).height > 350);
  await p.keyboard.press("Escape");
  await p.locator(".graph-focus").waitFor({ state: "detached" });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    640,
  );
  await p.setViewportSize({ width: 1440, height: 950 });
  await nav(0);

  await p.keyboard.press("Control+k");
  const palette = p.locator("dialog.command-palette[open]");
  await palette.locator("input").fill("demo");
  await palette.locator(".palette-results button").first().waitFor();
  await p.keyboard.press("Escape");
  await palette.waitFor({ state: "detached" });
  await pick(projects, "DeMo");
  await nav(13);
  const ratingPanel = supervisor.locator("[data-current-ratings]");
  const adaptive = supervisor.getByText(/Адаптивное распределение/);
  if (!(await ratingPanel.isVisible())) await adaptive.click();
  const response = p.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/providers/ratings/demo",
  );
  await ratingPanel
    .getByRole("button", { name: "Проверить оценки проекта" })
    .click();
  assert.equal((await response).status(), 200);
  await ratingPanel.getByText(/Снимок на/).waitFor();
  await ratingPanel.getByText("panopticat routing-indexes build").waitFor();
  await ratingPanel.getByText(/нет подтверждённых оценок/).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await ratingPanel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  if (process.env.RATING_SCREENSHOT)
    await ratingPanel.screenshot({ path: process.env.RATING_SCREENSHOT });
  await p.setViewportSize({ width: 1440, height: 950 });
  await nav(0);
  await pick(p.getByRole("combobox", { name: "Agent", exact: true }), "codex");
  await pick(
    p.getByRole("combobox", { name: "Status", exact: true }),
    "completed",
  );
  await pick(p.getByRole("combobox", { name: "Time", exact: true }), "1 h");
  await search.fill("transient dashboard query");
  await nav(1);
  assert.equal(await search.inputValue(), "");
  await search.fill("  WaTcH ");
  assert.equal(await p.locator(".tiles section").count(), 1);
  await countProjects();
  await p.getByRole("button", { name: "Профиль", exact: true }).click();
  const dialog = p.locator("dialog.profile-drawer");
  const toml = dialog.getByLabel("Profile TOML");
  await toml.waitFor();
  assert.equal(await dialog.getByText("Предложить профиль").isDisabled(), true);
  const template = dialog.getByLabel("Шаблон");
  await template.click();
  await template.fill("web_ap");
  assert.equal(await options.count(), 1);
  await template.press("Escape");
  assert(await dialog.isVisible());
  await pick(template, "web_application");
  await pick(dialog.getByLabel("Приоритет"), "3");
  assert.equal(await dialog.getByLabel("Приоритет").inputValue(), "3");
  const demand = dialog.getByLabel("Нагрузка на память");
  await pick(demand, "Высокая");
  assert.match(await toml.inputValue(), /^ram_class = "high"$/m);
  await dialog.getByText("Проверить изменения").click();
  await dialog.locator(".profile-diff").waitFor();
  await dialog.getByText("Настройки и источники").click();
  await dialog.locator(".profile-effective").waitFor();
  await dialog.getByText("TOML", { exact: true }).click();
  await dialog.getByText("Сохранить профиль").click();
  await dialog.getByText("Профиль сохранён.").waitFor();
  assert.equal(await demand.inputValue(), "Высокая");
  assert.equal((await toml.inputValue()).match(/^ram_class = /gm)?.length, 1);
  await dialog.getByText("Контекст проекта").click();
  await dialog.locator(".profile-modules").waitFor();
  await dialog.getByText("Версии", { exact: true }).click();
  await dialog.getByLabel("Закрыть профиль").click();
  await p.getByText("Приостановить", { exact: true }).click();
  await p.getByText("Возобновить", { exact: true }).click();
  await p.getByText("Приостановить", { exact: true }).waitFor();
  await nav(3);
  assert.equal(await search.inputValue(), "");
  await p.getByText("Сбросить фильтры").click();
  await search.fill("WATCH");
  await p.locator(".react-flow__node").first().waitFor();
  assert.equal(await p.locator(".react-flow__node").count(), 1);
  await search.fill("no-result-here");
  await p.locator(".empty").waitFor();
  await p.getByText("Сбросить фильтры").click();

  const nodes = p.locator(".react-flow__node");
  await nodes.filter({ hasText: "watch (0)" }).waitFor();
  assert.equal(await nodes.count(), 2);
  await p.getByLabel(/Показывать завершённые ходы/).check();
  await p.waitForFunction(
    () => document.querySelectorAll(".react-flow__node").length === 4,
  );
  assert.equal(await nodes.count(), 4);
  const movableNode = nodes.filter({ hasText: "watch (0)" });
  await movableNode.scrollIntoViewIfNeeded();
  const bounds = await movableNode.boundingBox();
  await p.mouse.move(bounds.x + 40, bounds.y + 22);
  await p.mouse.down();
  await p.mouse.move(bounds.x + 80, bounds.y + 44, { steps: 10 });
  await p.mouse.up();
  const pinKey = "pc.graph.pins.v1.all";
  await p.waitForFunction((k) => !!localStorage.getItem(k), pinKey);
  const transform = await movableNode.evaluate((n) => n.style.transform);
  await nav(4);
  await nav(3);
  await movableNode.waitFor();
  assert.equal(await movableNode.evaluate((n) => n.style.transform), transform);
  await p.getByText("Сбросить позиции").click();
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), pinKey), null);
  await assertPinch(p, ".graph");
  await nav(4);
  const chatToggle = p.getByLabel(/Показывать ходы Codex/);
  assert.equal(await chatToggle.isChecked(), false);
  assert.equal(await p.locator("[data-lane=COMPLETED] button").count(), 0);
  await chatToggle.check();
  const card = p.locator("[data-lane=CREATED] button");
  await search.fill("intentionally hidden");
  await pick(p.getByRole("combobox", { name: "Agent", exact: true }), "codex");
  await pick(
    p.getByRole("combobox", { name: "Status", exact: true }),
    "COMPLETED",
  );
  await p.keyboard.press("Control+Shift+n");
  const edit = p.locator(".editor");
  const title = edit.getByLabel("Задача", { exact: true });
  const projectField = edit.getByLabel("Проект", { exact: true });
  const owner = edit.getByLabel("Исполнитель", { exact: true });
  await title.fill("<img src=x onerror=alert(1)>");
  const initial = await projectField.inputValue();
  await projectField.click();
  await projectField.fill("unlisted-project-zz");
  await list.getByText("Ничего не найдено").waitFor();
  await projectField.press("Enter");
  await projectField.press("Escape");
  assert.equal(await projectField.inputValue(), initial);
  assert.match(await title.inputValue(), /onerror/);
  await projectField.click();
  await projectField.press("ArrowDown");
  await projectField.press("Enter");
  assert.notEqual(await projectField.inputValue(), initial);
  await projectField.click();
  await projectField.fill("  WaTcH ");
  assert.equal(await options.count(), 1);
  await options.first().click();
  assert.equal(await projectField.inputValue(), "watch");
  assert.equal(await title.inputValue(), "");
  await title.fill("<img src=x onerror=alert(1)>");
  await owner.click();
  await owner.fill("kimi");
  assert.equal(await options.first().getAttribute("aria-disabled"), "true");
  await options.first().click({ force: true });
  await owner.press("Enter");
  await owner.press("Escape");
  assert.equal(await owner.inputValue(), "Не назначен");
  await edit.locator("textarea").fill("Check");
  await pick(edit.getByLabel("Приоритет"), "4");
  await edit.getByRole("button", { name: "Сохранить", exact: true }).click();
  await card.waitFor();
  assert.equal(await card.locator("img").count(), 0);
  await card.dragTo(p.locator("[data-lane=IN_PROGRESS]"));
  const active = p.locator("[data-lane=IN_PROGRESS] button");
  await active.waitFor();
  assert.match(await active.innerText(), /P\+4/);
  await active.click();
  await p.locator(".drawer").getByText("Подзадача", { exact: true }).click();
  await title.fill("child");
  await edit.getByRole("button", { name: "Сохранить", exact: true }).click();
  await card.waitFor();
  await nav(3);
  await nodes.filter({ hasText: "watch (2)" }).waitFor();
  assert.equal(await nodes.count(), 6);
  assert.equal(await p.locator(".react-flow__edge").count(), 5);
  assert.equal(await p.locator(".react-flow__node img").count(), 0);
  await nodes.filter({ hasText: "watch (2)" }).click();
  await nodes.filter({ hasText: "child" }).waitFor({ state: "detached" });
  assert.equal(await nodes.count(), 4);
  await nav(4);
  await p.reload();
  await nav(4);
  await active.waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await active.click();
  const phase = edit.getByLabel("Стадия");
  await phase.click();
  const rect = await list.boundingBox();
  assert(
    rect.x >= 0 &&
      rect.x + rect.width <= 390 &&
      rect.y >= 0 &&
      rect.y + rect.height <= 844,
  );
  await phase.fill("заверш");
  await phase.press("Enter");
  await edit.getByRole("button", { name: "Сохранить", exact: true }).click();
  await active.waitFor({ state: "detached" });
  assert.equal(await p.locator("[data-lane=COMPLETED] button").count(), 2);
  await p.setViewportSize({ width: 1440, height: 950 });
  await search.fill("onerror");
  await p
    .getByText("Нет открытых задач в этом представлении", { exact: true })
    .waitFor();
  assert.equal(await boardColumns.count(), 1);
  assert.equal(
    await boardColumns.first().getAttribute("data-lane"),
    "COMPLETED",
  );
  await allStages.click();
  assert.equal(await boardColumns.count(), 9);
  await allStages.click();
  await search.fill("child");
  await card.waitFor();
  assert.equal(await p.locator("[data-lane=COMPLETED] button").count(), 0);
  await nav(1);
  await search.fill("child");
  await p.locator(".empty").waitFor();
  await countProjects();
  await search.fill("WaTcH");
  await p.getByRole("button", { name: "Профиль", exact: true }).click();
  await toml.waitFor();
  const current = await toml.inputValue();
  const milestone = 'milestones = ["Ship"]';
  await toml.fill(
    /^milestones\s*=/m.test(current)
      ? current.replace(/^milestones\s*=.*$/m, milestone)
      : milestone + "\n" + current,
  );
  await dialog.getByText("Проверить изменения").click();
  await dialog.locator(".profile-diff").waitFor();
  await dialog.getByText("Сохранить профиль").click();
  await dialog.getByText("Профиль сохранён.").waitFor();
  await dialog.getByLabel("Закрыть профиль").click();
  await nav(4);
  await card.click();
  await pick(edit.getByLabel("Этап проекта"), "shi");
  await edit.getByRole("button", { name: "Сохранить", exact: true }).click();
  await edit.waitFor({ state: "detached" });
  await nav(3);
  await search.fill("watch");
  await nodes.filter({ hasText: "Ship (1)" }).waitFor();
  assert.equal(await p.locator(".react-flow__edge").count(), 4);
  await search.clear();
  await nav(8);
  assert.equal(await search.inputValue(), "");
  await search.fill("turn completed");
  const completed = p.locator(".event").filter({ hasText: "TURN COMPLETED" });
  await completed.first().waitFor();
  const measured = completed.filter({
    has: p
      .locator('[data-usage-field="input_tokens"]')
      .filter({ hasText: /1\s?240/ }),
  });
  assert.match(
    await measured
      .locator('[data-usage-field="cached_input_tokens"]')
      .innerText(),
    /200/,
  );
  assert.match(
    await measured.locator('[data-usage-field="output_tokens"]').innerText(),
    /37/,
  );
  const usage = p.getByRole("region", { name: "Codex usage" });
  assert.match(await usage.innerText(), /Ходов с данными о токенах\s+1\//);
  await search.fill("child");
  await p.locator(".events .empty").waitFor();
  await nav(7);
  assert.equal(await search.count(), 0);
  assert.match(
    await usage.locator('[data-usage-field="input_tokens"]').innerText(),
    /1\s?240/,
  );
  await p.getByText("Внести остаток").click();
  await p.locator('input[name="week"]').fill("37");
  await p.getByText("Сохранить снимок").click();
  await p.getByText("37% осталось").waitFor();
  await p.reload();
  await nav(7);
  await p.getByText("37% осталось").waitFor();
  await nav(4);
  await pick(projects, "watch");
  await p.getByText("Новая задача", { exact: true }).click();
  assert.equal(await projectField.inputValue(), "watch");
  await title.fill("Задача выбранного проекта");
  await edit.getByRole("button", { name: "Сохранить", exact: true }).click();
  await p.getByText("Задача выбранного проекта").waitFor();
  await p.reload();
  await nav(4);
  await p.getByText("Задача выбранного проекта").waitFor();
  // Extra local fixtures exercise long menus without enrolling other directories.
  await p.route("**/api/monitor", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const source = data.projects.find((proj) => !proj.allowed);
    for (let i = 0; i < 60; i++)
      data.projects.push({
        ...source,
        id: "fixture-" + i,
        name: "Отчёт",
        root: "~/sample/team-" + i,
        archived: i === 59,
      });
    await route.fulfill({ response, json: data });
  });
  await p.reload();
  await nav(4);
  await projects.click();
  await options.nth(62).waitFor({ state: "attached" });
  await projects.fill("fixture-58");
  assert.equal(await options.count(), 1);
  await projects.press("Tab");
  assert.equal(await projects.inputValue(), "Все проекты");
  await p.getByText("Новая задача", { exact: true }).click();
  await projectField.click();
  assert.equal(await options.count(), 61);
  await projectField.fill("оТчет  team-58");
  assert.equal(await options.count(), 1);
  await projectField.press("Enter");
  assert.equal(await projectField.inputValue(), "Отчёт · ~/sample/team-58");
  await projectField.click();
  await projectField.press("ArrowUp");
  await projectField.press("Enter");
  assert.equal(await projectField.inputValue(), "Отчёт · ~/sample/team-57");
  await p.unrouteAll({ behavior: "wait" });
  await p.reload();
  await nav(0);
  const recent = p
    .locator(".activity-overview")
    .getByRole("button")
    .filter({ hasText: "Fixture feature" });
  console.log("implementation");
  await recent.getByText("Реализация").waitFor();
  console.log("testing");
  await recent.getByText("Тестирование").waitFor();
  assert.equal(await recent.count(), 1);
  await recent.click();
  await p.getByText(/Этап отмечен агентом/).waitFor();
  await p.keyboard.press("Escape");
  await nav(3);
  await nodes
    .filter({ hasText: "Fixture feature" })
    .getByText(/Тестирование/)
    .waitFor();
  console.log("results");
  console.log("Memory class persisted after profile validation and save");
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await nav(4);
  const review = p.locator("[data-lane=REVIEW_PENDING]");
  const inspector = p.locator(".worker-inspector .drawer");
  const fileDialog = p.locator("dialog.result-files-dialog[open]");
  const body = fileDialog.locator("pre");
  await review.getByText("Fixture single result", { exact: true }).click();
  await inspector
    .getByRole("button", { name: "PROJECT_OVERVIEW.md", exact: true })
    .click();
  await body.getByText("<script>fixture</script>", { exact: false }).waitFor();
  assert.equal(await fileDialog.locator("script").count(), 0);
  await fileDialog
    .getByRole("button", { name: "Копировать путь", exact: true })
    .click();
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    "PROJECT_OVERVIEW.md",
  );
  // Exercise the fallback used when WebKit denies the async clipboard API.
  const copied = await p.evaluateHandle(() => {
    const clipboard = navigator.clipboard;
    const nativeWrite = clipboard.writeText.bind(clipboard);
    const original = clipboard.writeText;
    clipboard.writeText = () =>
      Promise.reject(new Error("Fixture uses the fallback"));
    return { clipboard, original, nativeWrite };
  });
  await fileDialog
    .getByRole("button", { name: "Копировать текст", exact: true })
    .click();
  await fileDialog.getByText("Скопировано", { exact: true }).waitFor();
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    "# Result\n<script>fixture</script>\n",
  );
  await copied.evaluate(({ clipboard, original }) => {
    clipboard.writeText = original;
  });
  await copied.dispose();
  await p.keyboard.press("Escape");
  await fileDialog.waitFor({ state: "detached" });
  assert(await inspector.isVisible());
  const ok = inspector.getByRole("button", { name: "Всё ок", exact: true });
  const notes = inspector.getByLabel("Замечания к задаче");
  await notes.fill("Fixture feedback");
  assert(await ok.isDisabled());
  await notes.fill("");
  await ok.click();
  await inspector.getByRole("button", { name: "Отмена", exact: true }).click();
  await ok.click();
  await inspector.getByRole("button", { name: "Принять предложение" }).click();
  await inspector.getByText("Принято без замечаний", { exact: true }).waitFor();
  await p.keyboard.press("Escape");
  await p
    .locator("[data-lane=COMPLETED]")
    .getByText("Fixture single result", { exact: true })
    .click();
  await inspector
    .getByRole("button", { name: "PROJECT_OVERVIEW.md", exact: true })
    .click();
  await body.getByText("<script>fixture</script>", { exact: false }).waitFor();
  await p.keyboard.press("Escape");
  await fileDialog.waitFor({ state: "detached" });
  await p.keyboard.press("Escape");
  await inspector.waitFor({ state: "detached" });
  await review.getByText("Fixture multiple results", { exact: true }).click();
  await inspector
    .getByRole("button", { name: "Открыть файлы · 4" })
    .or(inspector.getByRole("button", { name: "Открыть файлы 4" }))
    .click();
  const searchFile = fileDialog.getByRole("searchbox", {
    name: "Поиск по файлам результата",
  });
  await searchFile.fill("project_overview");
  await fileDialog
    .getByRole("checkbox", { name: "Выбрать путь PROJECT_OVERVIEW.md" })
    .check();
  await searchFile.fill("test_app.py");
  await fileDialog
    .getByRole("checkbox", { name: "Выбрать путь test_app.py" })
    .check();
  await fileDialog.getByRole("button", { name: /test_app\.py Удалён/ }).click();
  await fileDialog.getByText("Содержимое до удаления").waitFor();
  assert.match(await body.innerText(), /def test_add/);
  await fileDialog.getByRole("button", { name: "Копировать пути · 2" }).click();
  assert.equal(
    await p.evaluate(() => navigator.clipboard.readText()),
    "PROJECT_OVERVIEW.md\ntest_app.py",
  );
  await p.setViewportSize({ width: 390, height: 844 });
  await searchFile.fill("roadmap");
  await fileDialog.getByRole("button", { name: /docs\/roadmap-/ }).click();
  await body.getByText("Fixture with a long path.").waitFor();
  assert(await fileDialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await fileDialog
    .getByRole("button", { name: "Закрыть файлы результата" })
    .click();
  assert(await inspector.isVisible());
  await ok.click();
  await inspector.getByText(/Вы отметили, что замечаний нет/).waitFor();
  assert.equal(await ok.count(), 0);
  assert(
    await inspector
      .getByRole("button", { name: "Запустить тесты" })
      .isVisible(),
  );
  await inspector.locator(".related-tasks summary").click();
  await inspector.getByText(/Косинус 0.90 · пакет NPU/).waitFor();
  await inspector.getByRole("button", { name: /Похожая задача/ }).click();
  await inspector
    .locator("h3")
    .filter({ hasText: "Fixture single result" })
    .waitFor();
  await p.keyboard.press("Escape");
  await nav(3);
  await p
    .locator(".graph-stage")
    .getByRole("button", { name: /Детали/ })
    .click();
  await p
    .locator(".react-flow__edge.task-similarity")
    .waitFor({ state: "attached" });
  await p.setViewportSize({ width: 1440, height: 950 });
  await p.keyboard.press("Control+j");
  await dock.getByText("Вывод", { exact: true }).click();
  await dock
    .locator(".task-output pre")
    .filter({ hasText: "last line" })
    .waitFor();
  assert.equal(await dock.locator(".task-output script").count(), 0);
  assert.match(
    await dock.locator(".task-output pre").innerText(),
    /<script>blocked/,
  );
  const outputField = dock.getByRole("combobox", { name: "Вывод" });
  await pick(outputField, "Проверка 1");
  await dock.getByText("first log", { exact: true }).waitFor();
  await pick(outputField, "Команда 1");
  await dock.getByText("command line", { exact: true }).waitFor();
  await dock.getByRole("button", { name: "Скрыть панель" }).click();
  await dock.waitFor({ state: "detached" });
  await p.keyboard.press("Control+k");
  await palette.getByText("Вывод команд и проверок").click();
  await palette.getByText("SHA-256 совпадает", { exact: true }).waitFor();
  await pick(palette.getByRole("combobox", { name: "Вывод" }), "Проверка 1");
  await palette.getByText("first log", { exact: true }).waitFor();
  await p.route(
    "**/api/output/**",
    (route) => route.fulfill({ json: { output: "wrong legacy run" } }),
    { times: 1 },
  );
  await pick(palette.getByRole("combobox", { name: "Вывод" }), "Проверка 2");
  await palette.getByText("Для истории проверок обновите службу").waitFor();
  assert.equal(await palette.locator("pre").count(), 0);
  await p.keyboard.press("Escape");
  assert.deepEqual(errors, []);
  console.log(
    "Project and event search, Codex usage, board, chat, mobile, graph, task snapshot previews and task output history passed",
  );
} finally {
  await b.close();
}

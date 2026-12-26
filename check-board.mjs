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
  await p.goto("http://127.0.0.1:" + port);
  console.log((await p.locator("pre").innerText()).split(" ").at(-1));
  const nav = (i) => p.locator("nav button").nth(i).click();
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
  await pick(projects, "DeMo");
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
  await p.getByText("Профиль", { exact: true }).click();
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
  await dialog.getByText("Проверить изменения").click();
  await dialog.locator(".profile-diff").waitFor();
  await dialog.getByText("Настройки и источники").click();
  await dialog.locator(".profile-effective").waitFor();
  await dialog.getByText("TOML", { exact: true }).click();
  await dialog.getByText("Сохранить профиль").click();
  await dialog.getByText("Профиль сохранён.").waitFor();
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
  assert.equal(await nodes.count(), 4);
  await nav(4);
  const card = p.locator("[data-lane=CREATED] button");
  await search.fill("intentionally hidden");
  await pick(p.getByRole("combobox", { name: "Agent", exact: true }), "codex");
  await pick(
    p.getByRole("combobox", { name: "Status", exact: true }),
    "COMPLETED",
  );
  await p.getByText("Новая задача", { exact: true }).click();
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
  await owner.click();
  await owner.fill("kimi");
  assert.equal(await options.first().getAttribute("aria-disabled"), "true");
  await options.first().click({ force: true });
  await owner.press("Enter");
  await owner.press("Escape");
  assert.equal(await owner.inputValue(), "Не назначен");
  await edit.locator("textarea").fill("Check");
  await pick(edit.getByLabel("Приоритет"), "4");
  await edit.getByText("Сохранить").click();
  await card.waitFor();
  assert.equal(await card.locator("img").count(), 0);
  await card.dragTo(p.locator("[data-lane=IN_PROGRESS]"));
  const active = p.locator("[data-lane=IN_PROGRESS] button");
  await active.waitFor();
  assert.match(await active.innerText(), /P\+4/);
  await active.click();
  await p.locator(".drawer").getByText("Подзадача", { exact: true }).click();
  await title.fill("child");
  await edit.getByText("Сохранить").click();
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
  await edit.getByText("Сохранить").click();
  await active.waitFor({ state: "detached" });
  assert.equal(await p.locator("[data-lane=COMPLETED] button").count(), 2);
  await p.setViewportSize({ width: 1440, height: 950 });
  await search.fill("child");
  await card.waitFor();
  assert.equal(await p.locator("[data-lane=COMPLETED] button").count(), 0);
  await nav(1);
  await search.fill("child");
  await p.locator(".empty").waitFor();
  await countProjects();
  await search.fill("WaTcH");
  await p.getByText("Профиль", { exact: true }).click();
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
  await edit.getByText("Сохранить").click();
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
  await edit.getByText("Сохранить").click();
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
  assert.deepEqual(errors, []);
  console.log(
    "Project and event search, Codex usage, board, drag, persistence, watch-only, chat, mobile, graph and HTML checks passed",
  );
} finally {
  await b.close();
}

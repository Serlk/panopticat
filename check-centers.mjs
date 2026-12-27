import { assertPinch } from "./check-pinch.mjs";
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
const base = "http://127.0.0.1:" + port;
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));

  async function visit(name) {
    await page
      .locator("nav")
      .getByRole("button", { name, exact: true })
      .click();
    await page.getByRole("heading", { name, exact: true, level: 1 }).waitFor();
  }
  async function choose(label, query) {
    const field = page.getByRole("combobox", { name: label, exact: true });
    await field.click();
    await field.fill(query);
    await field.press("Enter");
  }

  await page.locator(".advanced-toggle").click();
  await visit("Квоты и расход");
  const rag = page.locator(".rag-usage");
  await rag.getByText("Память проектов и RAG").waitFor();
  await rag.getByRole("button", { name: /Индекс проектов/ }).click();
  await rag.getByText("Что дали подсказки агентам").click();
  await rag.getByText(/Повторные чтения страниц/).waitFor();
  await page.getByText("Учтено токенов", { exact: true }).waitFor();
  await page.getByText("Как считается экономия", { exact: true }).click();
  await page.getByText(/Сравниваем только положительно/).waitFor();
  await visit("Порядок");
  const order = page.locator(".order-center");
  await order.locator(".local-order").getByText("Локальный анализ").waitFor();
  const issue = order.locator("article").filter({ hasText: "Лишние пробелы" });
  await issue.getByText("Проверить", { exact: true }).click();
  await order
    .locator(".local-order")
    .getByText("EmbeddingGemma · NPU")
    .waitFor();
  await order.locator(".local-order").getByText("Похожие задачи").waitFor();
  await page.keyboard.press("Control+Shift+f");
  const memory = page.getByRole("dialog", { name: "Память проекта" });
  await memory.getByRole("searchbox").fill("app.py");
  await memory.getByRole("button", { name: "Найти", exact: true }).click();
  await memory.locator("summary").filter({ hasText: "app.py" }).first().click();
  await memory.locator("pre").filter({ hasText: "def add" }).first().waitFor();
  const route = "**/api/memory/demo";
  await page.route(route, async (r) => {
    assert.equal(r.request().postDataJSON().generate, true);
    await r.fulfill({
      json: {
        project: "demo",
        working: false,
        mode: "TEXT",
        revision: "a".repeat(40),
        untrusted_matches: [],
        answer: {
          status: "ANSWER",
          text: "<img src=x onerror=alert(1)>",
          citations: [
            { path: "app.py", line: 1, end_line: 1, quote: "def add" },
          ],
        },
      },
    });
  });
  await memory.getByRole("button", { name: "Спросить Strata" }).click();
  await memory
    .locator(".memory-answer")
    .getByText("<img src=x onerror=alert(1)>")
    .waitFor();
  assert.equal(await memory.locator(".memory-answer img").count(), 0);
  await memory.locator(".memory-answer summary").click();
  await memory.locator("blockquote").getByText("def add").waitFor();
  await page.unroute(route);
  await page.route(route, async (r) => {
    assert.equal(r.request().postDataJSON().auto_answer, true);
    await r.fulfill({
      json: {
        project: "demo",
        working: false,
        mode: "NPU",
        revision: "a".repeat(40),
        local_source: true,
        route: { strata: "SKIPPED", result: "EXTRACT" },
        untrusted_matches: [],
        answer: {
          status: "EXTRACT",
          citations: ["Motor A", "Motor B"].map((quote, i) => ({
            quote,
            path: "local.md",
            line: i + 1,
            end_line: i + 1,
          })),
        },
      },
    });
  });
  await memory.getByRole("searchbox").fill("какие двигатели у обеих машин?");
  await memory.getByRole("searchbox").press("Enter");
  await memory.getByText("Данные из таблицы").waitFor();
  await memory.getByText("Strata · без вызова").waitFor();
  await memory.getByText("Текст + NPU").waitFor();
  assert.deepEqual(await memory.locator(".memory-answer p").allTextContents(), [
    "Motor A",
    "Motor B",
  ]);
  assert.equal(await memory.locator(".memory-answer summary").count(), 0);
  await page.unroute(route);
  await page.route(route, async (r) => {
    await r.fulfill({
      json: {
        project: "demo",
        working: false,
        mode: "TEXT",
        revision: "a".repeat(40),
        route: { strata: "SKIPPED", result: "LIST" },
        untrusted_matches: [
          { kind: "doc", text: "irrelevant duplicate", match: "text" },
        ],
        answer: {
          status: "LIST",
          ...(r.request().postDataJSON().query.startsWith("сколько")
            ? { count: 11, partial: true }
            : {}),
          more: true,
          citations: ["Export", "<img src=x onerror=alert(1)>"].map(
            (quote, i) => ({
              quote,
              path: "app.py",
              line: i + 1,
              end_line: i + 1,
            }),
          ),
        },
      },
    });
  });
  await memory.getByRole("searchbox").fill("перечисли модули");
  await memory.getByRole("searchbox").press("Enter");
  await memory.getByText("В найденных источниках").waitFor();
  await memory.getByText(/Показана часть списка/).waitFor();
  assert.equal(await memory.locator(".memory-answer summary").count(), 2);
  assert.equal(await memory.locator(".memory-answer img").count(), 0);
  assert.equal(await memory.getByText("irrelevant duplicate").count(), 0);
  await memory.getByRole("searchbox").fill("сколько модулей?");
  await memory.getByRole("searchbox").press("Enter");
  await memory
    .getByText("Разных названий в источниках — не менее 11")
    .waitFor();
  assert.equal(await memory.locator(".memory-answer summary").count(), 2);
  await page.unroute(route);
  await memory.getByLabel(/Автоответы Strata/).uncheck();
  await memory.getByRole("searchbox").fill("сколько сил в кедре");
  await memory.getByRole("button", { name: "Найти", exact: true }).click();
  await memory.getByRole("button", { name: "Проверить рабочую копию" }).click();
  await memory.getByText("176,8 л. с.").waitFor();
  await memory.locator("summary").filter({ hasText: "app.py" }).first().click();
  await memory.locator("pre").filter({ hasText: "130000" }).first().waitFor();
  await memory.getByRole("searchbox").fill("какой момент у кедра");
  await memory.getByRole("button", { name: "Найти", exact: true }).click();
  await memory.getByText("245 Н·м").waitFor();
  await memory.getByRole("button", { name: "Закрыть", exact: true }).click();
  await memory.waitFor({ state: "detached" });
  await order.locator(".local-order summary").click();
  await order
    .locator(".local-category")
    .getByText("Тесты", { exact: true })
    .waitFor();
  await order.getByText("Что проверить сначала?", { exact: true }).waitFor();
  await issue.getByText("Исправить пробелы").click();
  await issue.waitFor({ state: "detached" });
  await order.getByText(/История/).click();
  await order.getByText("Отменить правку").click();
  await issue.waitFor();
  await order.getByText("Отметить сходство").click();
  await order.getByText("Отмечено", { exact: true }).waitFor();
  const search = page.getByLabel("Search", { exact: true });
  await search.fill("совпадают");
  assert.equal(await order.locator("article").count(), 1);
  await search.clear();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await choose("Project", "Все проекты");
  await visit("Провайдеры");
  const node = page.locator(".strata-node");
  await node.getByText("Strata GPU", { exact: true }).waitFor();
  await node.getByText("Блокировка Steam").waitFor();
  assert.equal(await node.getByRole("button").count(), 4);
  assert.equal(await node.locator("button:disabled").count(), 4);
  await node.getByText(/Нет общей блокировки/).waitFor();
  await node.getByText("43 °C").waitFor();
  const kimi = page
    .locator(".center-provider")
    .filter({ hasText: "Kimi Code" });
  await kimi.waitFor();
  await kimi.getByRole("button", { name: "Подключить", exact: true }).waitFor();
  await kimi.getByRole("button", { name: "Подключить", exact: true }).click();
  await kimi.getByRole("button", { name: "Отключить", exact: true }).waitFor();
  await kimi.getByRole("button", { name: "Отключить", exact: true }).click();
  await kimi.getByRole("button", { name: "Подключить", exact: true }).waitFor();

  await visit("Центр задач");
  const openJob = () =>
    page
      .locator(".center-view")
      .getByRole("button", { name: "Новая задача", exact: true })
      .click();
  await openJob();
  const form = page.locator(".center-form");
  await choose("Проект", "repo");
  const requirements = form.getByLabel("Требования", { exact: true });
  await requirements.fill("Local draft on first project");
  await choose("Проект", "local-grant");
  assert.equal(await requirements.inputValue(), "");
  await requirements.fill("Separate local project draft");
  await choose("Проект", "repo");
  assert.equal(await requirements.inputValue(), "Local draft on first project");
  await page
    .locator(".task-editor-drawer")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await form.waitFor({ state: "detached" });
  await openJob();
  await choose("Проект", "repo");
  assert.equal(await requirements.inputValue(), "Local draft on first project");
  await form
    .getByLabel("Требования", { exact: true })
    .fill("Check dry-run independent queue");
  await form
    .getByLabel("Критерии приёмки · по одному на строку", { exact: true })
    .fill("A queue entry exists");
  const drawer = page.locator(".task-editor-drawer");
  const localOnly = form.getByRole("checkbox", {
    name: "Только локальные провайдеры",
  });
  await localOnly.check();
  await drawer.getByRole("button", { name: "Карточка", exact: true }).click();
  assert(
    await drawer
      .getByRole("button", { name: "Сохранить", exact: true })
      .isDisabled(),
  );
  assert.equal(
    await drawer.getByRole("button", { name: /Запустить/ }).count(),
    0,
  );
  await drawer
    .getByRole("button", { name: "Расширенный запуск", exact: true })
    .click();
  assert(await localOnly.isChecked());
  await localOnly.uncheck();
  await form.getByRole("button", { name: "Поставить в очередь" }).click();
  const job = page
    .locator(".center-job")
    .filter({ hasText: "Check dry-run independent queue" });
  await job.locator("summary").click();
  await job.getByText("WAITING FOR PROVIDER", { exact: true }).waitFor();
  await job.getByRole("button", { name: "Остановить", exact: true }).click();
  await job.getByText("CANCELLED", { exact: true }).waitFor();

  await openJob();
  await choose("Проект", "local-grant");
  const provider = page.getByRole("combobox", {
    name: "Предпочтительный провайдер",
    exact: true,
  });
  assert.equal(await provider.inputValue(), "Strata");
  assert(await provider.isDisabled());
  assert.equal(await requirements.inputValue(), "Separate local project draft");
  await form.getByLabel("Требования", { exact: true }).fill("Strata read only");
  await form
    .getByLabel("Критерии приёмки · по одному на строку", { exact: true })
    .fill("Stay local");
  const pending = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/api/providers"),
  );
  await form.getByRole("button", { name: "Поставить в очередь" }).click();
  const request = (await pending).postDataJSON();
  assert.equal(request.provider, "strata");
  assert.equal(request.role, "researcher");
  assert.equal(request.local_only, true);
  assert.equal(request.kind, "analyze");
  const localJob = page
    .locator(".center-job")
    .filter({ hasText: "Strata read only" });
  await localJob.locator("summary").click();
  await localJob.getByText("WAITING FOR PROVIDER", { exact: true }).waitFor();
  await localJob
    .getByRole("button", { name: "Остановить", exact: true })
    .click();
  await localJob.getByText("CANCELLED", { exact: true }).waitFor();
  await openJob();
  await choose("Проект", "local-grant");
  await choose("Вид работы", "Черновик скрипта");
  await requirements.fill("Local script fixture");
  await form
    .getByLabel("Критерии приёмки · по одному на строку", { exact: true })
    .fill("Only a draft");
  const name = form.getByPlaceholder("example.py");
  await name.fill("../outside.py");
  const launchDraft = form.getByRole("button", { name: "Поставить в очередь" });
  assert(await launchDraft.isDisabled());
  await name.fill("sample.py");
  const submitted = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/api/providers"),
  );
  await launchDraft.click();
  const draft = (await submitted).postDataJSON();
  assert.equal(draft.script_name, "sample.py");
  assert.equal(draft.local_only, true);
  assert.equal(draft.kind, "task");
  assert.equal(draft.provider, "strata");
  const draftJob = page
    .locator(".center-job")
    .filter({ hasText: "Local script fixture" });
  await draftJob.locator("summary").click();
  await draftJob.getByText("WAITING FOR PROVIDER", { exact: true }).waitFor();
  await draftJob
    .getByRole("button", { name: "Остановить", exact: true })
    .click();
  await draftJob.getByText("CANCELLED", { exact: true }).waitFor();
  await page.locator("nav [data-page='3']").click();
  await page.locator(".view-switch").getByLabel("Канбан").click();
  await page.getByText("Новая задача", { exact: true }).click();
  const editor = page.locator(".editor");
  await editor
    .getByLabel("Задача", { exact: true })
    .fill("Direct backlog launch");
  const runLocal = editor.getByRole("button", { name: /Запустить анализ/ });
  assert(await runLocal.isDisabled());
  await editor.locator("textarea").fill("Read only");
  const queued = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/control") &&
      r.request().postDataJSON().action === "card_launch",
  );
  await runLocal.click();
  const launch = await queued;
  assert.equal(launch.status(), 200);
  assert.equal(launch.request().postDataJSON().card.owner, "strata");
  await editor.waitFor({ state: "detached" });
  await page.locator(".board").getByText("Direct backlog launch").waitFor();
  await visit("Репозитории");
  await page.getByRole("button", { name: "repo", exact: true }).first().click();
  await page
    .getByRole("button", { name: "Diff рабочего дерева", exact: true })
    .click();
  await page
    .locator(".center-diffs")
    .getByText("+# local observation", { exact: true })
    .waitFor();
  await choose("Вид diff", "Раздельный");
  await page.locator(".center-split").waitFor();
  await page.getByRole("button", { name: "Коммиты", exact: true }).click();
  const graph = page.locator(".git-graph");
  await graph.locator(".react-flow__node").first().waitFor();
  await assertPinch(page, ".git-graph");
  await graph.getByText("centers fixture").click();
  await page
    .locator(".center-detail")
    .getByText("Fixture", { exact: true })
    .first()
    .waitFor();
  await page
    .getByRole("button", { name: "Синхронизация", exact: true })
    .click();
  await page.getByText("NO_REMOTE", { exact: true }).first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );

  const reader = await browser.newPage();
  reader.setDefaultTimeout(12000);
  await reader.goto(base);
  console.log((await reader.locator("pre").innerText()).split(" ").at(-1));
  await reader.locator(".advanced-toggle").click();
  await reader
    .locator("nav")
    .getByRole("button", { name: "Провайдеры", exact: true })
    .click();
  await reader.locator(".center-provider").first().waitFor();
  assert.equal(await reader.locator(".center-provider button").count(), 0);
  await reader
    .locator(".strata-node")
    .getByText("Strata GPU", { exact: true })
    .waitFor();
  assert.equal(await reader.locator(".strata-node button").count(), 0);
  await reader
    .locator("nav")
    .getByRole("button", { name: "Центр задач", exact: true })
    .click();
  await reader.locator(".center-job").first().waitFor();
  assert.equal(await reader.locator(".center-form").count(), 0);
  assert.equal(
    await reader
      .locator(".center-view")
      .getByRole("button", { name: "Новая задача", exact: true })
      .count(),
    0,
  );
  await reader
    .locator("nav")
    .getByRole("button", { name: "Порядок", exact: true })
    .click();
  await reader
    .locator(".order-center article")
    .filter({ hasText: "Лишние пробелы" })
    .getByText("Проверить", { exact: true })
    .click();
  await reader.getByText("Отмечено", { exact: true }).waitFor();
  assert.equal(await reader.getByText("Исправить пробелы").count(), 0);
  assert.equal(await reader.getByText("Что проверить сначала?").count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "Provider controls, independent queued job and cancellation, Git diff/graph, mobile and reader permissions passed",
  );
} finally {
  await browser.close();
}

import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1250, height: 1520 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(11000);
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  const nav = page.locator("nav");
  await nav.getByRole("button", { name: "Поиск и карта", exact: true }).click();
  const memory = page.getByRole("region", { name: "Память проекта" });
  const picker = memory.getByRole("combobox", { name: "Проект для поиска" });
  await picker.click();
  await picker.fill("repo");
  await picker.press("Enter");
  await memory.getByRole("button", { name: "Семантика", exact: true }).click();
  const versions = memory.locator(".index-versions");
  async function open() {
    await versions.waitFor();
    if (!(await versions.evaluate((el) => el.open)))
      await versions.locator("summary").click();
  }
  const button = (name) => versions.getByRole("button", { name, exact: true });
  async function change(name) {
    await button(name).click();
    const response = page.waitForResponse((r) =>
      r.url().endsWith("/api/index/demo"),
    );
    await button("Подтвердить").click();
    assert.equal((await response).status(), 200);
  }
  await open();
  await change("Подготовить эксперимент");
  await versions.locator(".optimization-state").waitFor({ state: "attached" });
  await open();
  const queries = "storage | storage.py\nretry | retry.py";
  await versions.locator("textarea").fill(queries);
  await change("Зафиксировать вопросы");
  await versions
    .getByText("Вопросы зафиксированы", { exact: true })
    .waitFor({ state: "attached" });
  await open();
  await change("Начать эксперимент");
  await versions
    .locator("summary")
    .filter({ hasText: /BUILDING|READY/ })
    .waitFor();
  for (let i = 0; i < 15; i++) {
    if ((await versions.locator("summary").innerText()).includes("READY"))
      break;
    await page.waitForTimeout(300);
    await memory
      .locator(".sem-panel")
      .getByRole("button", { name: "Обновить", exact: true })
      .click();
    await versions.waitFor();
  }
  await open();
  assert.equal(await versions.locator("textarea").inputValue(), queries);
  await change("Сравнить на NPU");
  await versions.locator("summary").filter({ hasText: "EVALUATED" }).waitFor();
  await open();
  await versions.getByText("Проверки пройдены", { exact: true }).waitFor();
  const hybrid = versions.locator(".packed-replay");
  await hybrid.getByText("Гибридный подбор контекста").waitFor();
  assert.match(await hybrid.innerText(), /Объём ссылок по всем вопросам/);
  const proof = await hybrid.innerText();
  await change("Применить индекс");
  await versions.locator("summary").filter({ hasText: "ACTIVE" }).waitFor();
  await open();
  await change("Вернуть предыдущую версию");
  await versions
    .locator("summary")
    .filter({ hasText: "ROLLED_BACK" })
    .waitFor();
  await page.locator(".advanced-toggle").click();
  await nav.getByRole("button", { name: "Эффективность", exact: true }).click();
  const history = page.getByRole("region", { name: "Наблюдения за работой" });
  await history
    .locator("summary")
    .filter({ hasText: "Оптимизация индекса Atlas" })
    .click();
  await history
    .locator("summary")
    .filter({ hasText: "Возвращён прежний индекс" })
    .click();
  assert.equal(await history.locator("ol li").count(), 8);
  assert.equal(await history.locator(".packed-replay").innerText(), proof);
  assert(!(await history.innerText()).includes("storage.py"));
  if (process.env.PLAN_SCREENSHOT)
    await history.screenshot({ path: process.env.PLAN_SCREENSHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

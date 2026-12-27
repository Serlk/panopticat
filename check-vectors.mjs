import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  await page.locator(".advanced-toggle").click();
  await page
    .locator("nav")
    .getByRole("button", { name: "Квоты и расход", exact: true })
    .click();
  await page.locator(".rag-usage").getByText("Карта векторов").click();
  const dialog = page.getByRole("dialog", { name: "Память проекта" });
  const dots = dialog.locator(".vm-dot");
  const picker = dialog.getByRole("combobox", { name: "Проект для поиска" });
  await picker.click();
  await picker.fill("repo");
  await picker.press("Enter");
  await dots.first().waitFor();
  const n = await dots.count();
  assert(n > 90);
  await dialog.locator(".vm-source summary").click();
  await dialog.locator("pre span").first().waitFor();
  await dialog.locator(".vm-source summary").click();
  const start = await dots.first().getAttribute("transform");
  await dialog.getByLabel("Увеличить", { exact: true }).click();
  assert.notEqual(await dots.first().getAttribute("transform"), start);
  await dialog.getByLabel("Вписать граф").click();
  await dialog
    .getByLabel("Фраза для карты")
    .fill("повторная обработка событий");
  await dialog.getByRole("button", { name: /Показать на карте/ }).click();
  await dialog.locator(".vm-dot path").waitFor();
  assert.equal(await dots.count(), n + 1);
  assert.equal(await dialog.locator(".vm-match").count(), 5);
  const badges = await dialog.locator(".vm-rank").evaluateAll((nodes) =>
    nodes.map((node) => {
      const { x, y } = node.getBoundingClientRect();
      return { x, y };
    }),
  );
  assert.equal(badges.length, 5);
  for (const [i, p] of badges.entries())
    for (const other of badges.slice(i + 1))
      assert(Math.hypot(p.x - other.x, p.y - other.y) > 20);
  await page.mouse.move(0, 0);
  if (process.env.MAP_SCREENSHOT)
    await dialog.screenshot({ path: process.env.MAP_SCREENSHOT });
  await dialog.locator(".vm-match").first().click();
  await dialog.getByText("К запросу").click();
  await dialog.getByText("Найти точку").click();
  await dialog.getByLabel("Файл или символ").fill("test_add");
  await dialog.locator(".vm-find button").first().click();
  await dialog
    .locator(".vm-focus")
    .getByText("test_add", { exact: true })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 840 });
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await dialog.getByRole("button", { name: "Поиск", exact: true }).click();
  await dialog.getByRole("searchbox").waitFor();
  assert.equal(await dots.count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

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
  await page.locator(".advanced-toggle").click();
  await visit("Центр задач");
  const task = page.locator(".center-job").filter({ hasText: "Fix add" });
  await task.locator("summary").getByText("Интеграция отменена").waitFor();
  await task.locator("summary").click();
  const undo = await task
    .locator("dt")
    .filter({ hasText: "Коммит отката" })
    .locator("..")
    .locator("code")
    .getAttribute("title");
  assert.match(undo, /^[a-f0-9]{40,64}$/);
  await visit("Репозитории");
  await page.getByRole("button", { name: "repo", exact: true }).first().click();
  await page
    .getByLabel("Сведения Git")
    .getByRole("button", { name: "Задачи", exact: true })
    .click();
  const entry = page
    .locator(".center-job")
    .filter({ hasText: "Интеграция отменена" });
  await entry.locator("summary").click();
  assert.equal(
    await entry.locator("code[title]").first().getAttribute("title"),
    undo,
  );
  await entry.getByRole("button", { name: "Diff отката", exact: true }).click();
  const diff = page.locator(".center-diffs");
  await diff.getByText("+def add(a,b): return a-b", { exact: true }).waitFor();
  await diff.getByText("-def add(a,b): return a+b", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Read-only task and Git Center agree on rollback commit and inverse diff",
  );
} finally {
  await browser.close();
}

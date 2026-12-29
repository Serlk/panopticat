import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(11000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  await page.locator(".advanced-toggle").click();
  await page
    .locator("nav")
    .getByRole("button", { name: "Эффективность", exact: true })
    .click();
  async function choose(label, name) {
    const picker = page.getByRole("combobox", { name: label, exact: true });
    await picker.click();
    await picker.fill(name);
    await picker.press("Enter");
  }
  await choose("Проект лаборатории", "demo");
  const region = page.getByRole("region", {
    name: "Проверенные расширения проекта",
  });
  const button = "Сравнить с рабочей версией v1";
  for (const [name, text] of [
    ["review-list", "Изменён порядок общих проверок"],
    [
      "summary",
      "Общих входов · 125 · Независимых · 123 · Разных ответов · 125",
    ],
  ]) {
    const entry = region
      .locator("details.lab-record")
      .filter({ hasText: name + " v2" });
    await entry.locator("summary").first().click();
    await entry.getByRole("button", { name: button }).click();
    await entry.getByText(text, { exact: true }).waitFor();
    await entry.getByText("Версии и отпечатки").click();
    assert.equal(
      await entry.getByText("recipe-contract-v1", { exact: true }).count(),
      1,
    );
    await entry.getByText("Версии и отпечатки").click();
  }
  assert.equal((await region.innerText()).includes("98531967"), false);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  if (process.env.RECIPE_SCREENSHOT) {
    await page.setViewportSize({ width: 1024, height: 1650 });
    await region.screenshot({ path: process.env.RECIPE_SCREENSHOT });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page.getByText("Shared checks reordered", { exact: true }).waitFor();
  await page.getByText(/Paired inputs · 125/).waitFor();
  await page.getByRole("button", { name: "RU", exact: true }).click();
  await region.waitFor();
  let ready, release;
  const waiting = new Promise((resolve) => {
    ready = resolve;
  });
  const delay = new Promise((resolve) => {
    release = resolve;
  });
  await page.route("**/api/lab/demo", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    ready();
    await delay;
    await route.fulfill({ response }).catch(() => {});
  });
  await region.getByRole("button", { name: button }).last().click();
  await waiting;
  await choose("Project", "other");
  await page
    .locator(".lab-summary")
    .getByText("other", { exact: true })
    .waitFor();
  release();
  await region.waitFor({ state: "detached" });
  assert.equal(await page.locator(".lab-recipe").count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

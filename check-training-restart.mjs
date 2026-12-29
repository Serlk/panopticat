import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const port = Number(process.argv[2]);
const phase = process.argv[3];
assert(
  port > 1024 &&
    port !== 8765 &&
    port !== 8766 &&
    ["lose", "recover"].includes(phase),
);
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(14000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  let posts = 0;
  let committed;
  const full = "**/api/lab/demo";
  await page.route(full, async (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.continue();
    assert.equal(req.postDataJSON().guard, "receipt-v1");
    assert.equal(req.postDataJSON().confirmed, true);
    posts++;
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    committed = (await response.json()).id;
    assert.match(committed, /^[0-9a-f]{32}$/);
    if (phase === "lose") return route.abort("connectionclosed");
    return route.fulfill({ response });
  });
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  const button = (name, root = page) =>
    root.getByRole("button", { name, exact: true });
  async function pick(name, query) {
    const box = page.getByRole("combobox", { name, exact: true });
    await box.click();
    await box.fill(query);
    await box.press("Enter");
  }
  await page.locator(".advanced-toggle").click();
  await button("Лаборатория моделей", page.locator("nav")).click();
  await pick("Проект лаборатории", "demo");
  const receipts = page.getByRole("region", { name: "Квитанции запусков" });
  let original;
  if (phase === "recover") {
    await receipts.waitFor();
    original = await receipts.locator("code").innerText();
    assert.match(original, /^[a-f0-9]{32}$/);
    await receipts.getByText("COMPLETED", { exact: true }).waitFor();
    assert.equal(posts, 0);
    await button("Отметить прочитанной", receipts).click();
    await receipts.waitFor({ state: "detached" });
    assert.equal(posts, 0);
  }
  await pick("Версия датасета", "fixture");
  await page.getByLabel("Эпохи", { exact: true }).fill("1");
  const dialog = page.getByRole("dialog");
  const confirm = button("Подтвердить", dialog);
  const start = button("Запустить обучение");
  if (phase === "recover") {
    // Never allow a failed check to downgrade to an unchecked launch.
    const check = "**/api/lab/demo/training-check";
    await page.route(check, (route) => route.fulfill({ status: 503 }));
    await start.click();
    await dialog.getByRole("alert").waitFor();
    assert.ok(await confirm.isDisabled());
    await button("Назад", dialog).click();
    await page.unroute(check);
  }
  await start.click();
  if (phase === "recover") {
    await dialog.getByText(original, { exact: true }).waitFor();
    assert.ok(await confirm.isDisabled());
    assert.equal(posts, 0);
    await dialog.getByRole("checkbox", { name: /Запустить ещё раз/ }).check();
  }
  await confirm.click();
  if (phase === "lose") {
    await page.getByText(/Служба не подтвердила запуск/).waitFor();
    await receipts.waitFor();
    assert.equal(await receipts.locator("code").innerText(), committed);
  } else {
    await page.getByText(/Запрос принят службой/).waitFor();
    assert.notEqual(committed, original);
    await page
      .locator('[data-job="' + committed + '"]')
      .getByText("COMPLETED", { exact: true })
      .waitFor({ timeout: 40000 });
    await receipts.waitFor({ state: "detached" });
  }
  assert.equal(posts, 1);
  assert.deepEqual(errors, []);
  console.log(original ?? committed);
} finally {
  await browser.close();
}

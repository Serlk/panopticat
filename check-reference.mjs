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
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (r) => {
    if (r.url().endsWith("/reference") && r.postDataJSON().action !== "inspect")
      writes.push(r.postDataJSON().action);
  });
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  const order = page
    .locator("nav")
    .getByRole("button", { name: "Порядок", exact: true });
  const section = page.getByRole("region", { name: "Оптимизация RAG" });
  const link = section.locator(".rag-spec:not(.rag-archive) .rag-reference");
  async function show() {
    const more = page.locator(".advanced-toggle");
    if ((await more.getAttribute("aria-expanded")) === "false")
      await more.click();
    await order.click();
    await section
      .locator("summary")
      .filter({ hasText: "ТЗ · Проверить кэш MCP" })
      .click();
    await link.locator("summary").click();
  }
  const press = (name) =>
    link.getByRole("button", { name, exact: true }).click();
  await show();
  await link.getByText("Нет связи с ТЗ").waitFor();
  await press("Добавить ссылку на опыт");
  await press("Отмена");
  assert.deepEqual(writes, []);
  await press("Добавить ссылку на опыт");
  await press("Подтвердить");
  await link.getByText("Стенд сопоставлен вручную").waitFor();
  await page.reload();
  await show();
  await link.getByText("Стенд сопоставлен вручную").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await link.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.getBoundingClientRect().right <= innerWidth,
    ),
  );
  const archive = section.locator(".rag-archive");
  await archive.locator("summary").first().click();
  await archive.locator(".rag-reference summary").click();
  await archive.getByText("Стенд сопоставлен вручную").waitFor();
  await archive.getByRole("button", { name: "Снять связь" }).click();
  await archive.getByRole("button", { name: "Подтвердить" }).click();
  await archive.getByText("На этой странице совпадений нет.").waitFor();
  await link.getByText("Связь снята").waitFor();
  assert.deepEqual(writes, ["attach", "withdraw"]);
  const plan = section.locator(".rag-spec:not(.rag-archive) .mcp-trial");
  await plan.locator("summary").click();
  const clickPlan = (name) =>
    plan.getByRole("button", { name, exact: true }).click();
  await clickPlan("Зарегистрировать протокол");
  await clickPlan("Назад");
  await plan.getByText("Нет регистрации", { exact: true }).waitFor();
  await clickPlan("Зарегистрировать протокол");
  await clickPlan("Подтвердить решение");
  const owner = plan.locator("code");
  await owner.waitFor();
  const cmd = await owner.innerText();
  assert.match(
    cmd,
    /^bash tests\/mcp_cache_pilot.sh --registered [a-f0-9]{32} [a-f0-9]{64}$/,
  );
  assert(
    await plan.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.getBoundingClientRect().right <= innerWidth,
    ),
  );
  await clickPlan("NPU");
  await plan.getByText("Нет регистрации", { exact: true }).waitFor();
  assert.equal(await owner.count(), 0);
  await clickPlan("CPU");
  await owner.waitFor();
  assert.equal(await owner.innerText(), cmd);
  await archive.getByRole("button", { name: "Протоколы CPU" }).click();
  const saved = archive.locator(".mcp-trial");
  await saved.locator("summary").click();
  await saved.getByText("Протокол зарегистрирован", { exact: true }).waitFor();
  await saved.getByRole("button", { name: "Отменить регистрацию" }).click();
  await saved.getByRole("button", { name: "Подтвердить решение" }).click();
  await saved.getByText("Регистрация отменена", { exact: true }).waitFor();
  await plan.getByText("Регистрация отменена", { exact: true }).waitFor();
  await saved.getByText("Регистрация отменена", { exact: true }).waitFor();
  assert.equal(await owner.count(), 0);
  console.log(
    "Trial registration, cancellation, CPU/NPU isolation and SSE verified",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Explicit MCP comparison, cancellation, reload, narrow layout and withdrawal passed",
  );
} finally {
  await browser.close();
}

import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { strict as assert } from "node:assert";
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  p.setDefaultTimeout(13000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.name + " " + e.message.slice(0, 100)));
  await p.goto("http://127.0.0.1:8765");
  await p.locator("pre").waitFor();
  const code = (await p.locator("pre").innerText()).split(" ").at(-1);
  assert.match(code, /^[a-f0-9]{10}$/);
  execFileSync("panopticat", ["pair", code, "--read"], { stdio: "ignore" });
  await p.locator("nav").waitFor();
  await p.waitForTimeout(600);
  const v = await p.evaluate(
    async () => await (await fetch("/api/monitor")).json(),
  );
  console.log("Projects", v.projects.length, "tasks", v.tasks.length);
  assert(v.projects.length >= 1 && v.tasks.length >= 1);
  console.log(
    "Kimi enabled",
    v.projects.filter((x) => x.allowed).length,
    "observation only",
    v.projects.filter((x) => !x.allowed).length,
  );
  await p.locator("tbody tr").first().click();
  await p.locator(".drawer").waitFor();
  await p.keyboard.press("Escape");
  async function nav(i) {
    const parent = i === 4 ? 3 : [2, 5].includes(i) ? 8 : i;
    const button = p.locator(`nav button[data-page="${parent}"]`);
    if (![0, 1, 3, 8].includes(parent) && !(await button.count()))
      await p.locator(".advanced-toggle").click();
    await button.click();
    if (parent !== i)
      await p.locator(`.view-switch [data-view="${i}"]`).first().click();
  }
  for (let i = 1; i < 10; i++) {
    await nav(i);
    if (i === 1) {
      await p.getByText("Карточки", { exact: true }).click();
      await p
        .getByRole("button", { name: "Профиль", exact: true })
        .first()
        .click();
      const dlg = p.locator("dialog.profile-drawer");
      await dlg.getByText("Настройки и источники").click();
      await dlg.locator(".profile-effective").waitFor();
      assert.equal(await dlg.getByText("Сохранить профиль").count(), 0);
      await dlg.getByLabel("Закрыть профиль").click();
    }
    if (i === 3) {
      await p.locator(".react-flow__node").first().waitFor();
      const expected = v.projects.filter((x) => !x.archived).length;
      await p.waitForFunction(
        (count) =>
          document.querySelectorAll('.react-flow__node[data-id^="p:"]')
            .length === count,
        expected,
      );
      console.log("Graph project nodes", expected);
    }
    await p.waitForTimeout(80);
  }
  await p.locator('nav button[data-page="13"]').click();
  await p.locator(".order-center").waitFor();
  const total = await p.locator(".order-center article").count();
  console.log("Order findings", total);
  if (total) {
    await p
      .locator(".order-center article")
      .first()
      .getByRole("button", { name: "Проверить" })
      .click();
    await p.waitForTimeout(500);
    assert.equal(await p.locator(".order-center [role=alert]").count(), 0);
  }
  await p.getByText("EN", { exact: true }).click();
  await p.getByLabel("Theme").click();
  await p.locator("nav button").first().click();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload();
  await p.locator("nav").waitFor();
  const sse = await p.evaluate(async () => {
    const r = await fetch("/api/events", { headers: { "Last-Event-ID": "1" } });
    const v = await r.body.getReader().read();
    return new TextDecoder().decode(v.value).split("\n")[0];
  });
  assert.equal(sse, "id: 2");
  console.log("SSE replay", sse, "browser errors", errors);
  assert.equal(errors.length, 0);
} finally {
  await browser.close();
}

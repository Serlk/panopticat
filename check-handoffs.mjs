import { chromium } from "playwright";
import { strict as assert } from "node:assert";
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  for (const role of ["read", "control"]) {
    const page = await browser.newPage({
      viewport: { width: 1360, height: 900 },
    });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    await page.goto("http://127.0.0.1:" + port);
    console.log((await page.locator("pre").innerText()).split(" ").at(-1));
    await page.locator(".attention-nav").click();
    await page.locator(".attention-header").waitFor();
    const card = page.locator(".attention-handoffs");
    if (role === "read") {
      assert.equal(await card.count(), 0);
    } else {
      await card.getByText("Use revision field for version queries").waitFor();
      const decision = page.waitForResponse((response) =>
        response.url().endsWith("/api/coordination/decision"),
      );
      await card.getByRole("button", { name: /^Передать/ }).click();
      const response = await decision;
      assert.equal(response.status(), 200);
      assert.equal((await response.json()).state, "SENT");
      await card.waitFor({ state: "detached" });
      await page.getByText(/В почте получателя · #\d+/).waitFor();
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("Read-only isolation and explicit cross-project handoff passed");
} finally {
  await browser.close();
}

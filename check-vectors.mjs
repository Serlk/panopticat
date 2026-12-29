import { chromium } from "playwright";
import { once } from "node:events";
import { strict as assert } from "node:assert";
async function checkZoom(page, svg) {
  await svg.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const result = await svg.evaluate(async (el) => {
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width * 0.42,
      y = rect.top + rect.height * 0.44;
    const a = new DOMPoint(x, y).matrixTransform(el.getScreenCTM().inverse());
    const snapshot = () => {
      const m = el
        .querySelector(".vm-dot")
        .transform.baseVal.consolidate().matrix;
      return { x: m.e, y: m.f };
    };
    const tick = () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const native = (phase, k, cx = x, cy = y) =>
      window.dispatchEvent(
        new CustomEvent("panopticat-pinch", { detail: [phase, cx, cy, k] }),
      );
    const pageZoom = visualViewport.scale;
    const start = snapshot();
    native(0, 1, -1, -1);
    native(1, 2);
    native(2, 2);
    await tick();
    const outside = snapshot();
    native(0, 1);
    native(1, 1.3);
    await tick();
    native(1, 2);
    native(2, 2);
    await tick();
    const doubled = snapshot();
    function gesture(name, scale) {
      return !el.dispatchEvent(
        Object.assign(
          new MouseEvent("gesture" + name, {
            clientX: x,
            clientY: y,
            cancelable: true,
            bubbles: true,
          }),
          { scale },
        ),
      );
    }
    const cancelled =
      gesture("start", 1) && gesture("change", 0.5) && gesture("end", 0.5);
    await tick();
    const reset = snapshot();
    const wheel = !el.dispatchEvent(
      new WheelEvent("wheel", {
        ctrlKey: true,
        cancelable: true,
        bubbles: true,
        clientX: x,
        clientY: y,
        deltaY: -25,
      }),
    );
    await tick();
    return {
      a: { x: a.x, y: a.y },
      start,
      outside,
      doubled,
      cancelled,
      reset,
      wheel,
      after: snapshot(),
      pageZoom,
      finalZoom: visualViewport.scale,
    };
  });
  assert.deepEqual(result.start, result.outside);
  assert(result.wheel && result.cancelled);
  assert.deepEqual(result.start, result.reset);
  assert.notDeepEqual(result.reset, result.after);
  for (const key of ["x", "y"])
    assert(
      Math.abs(result.doubled[key] - (2 * result.start[key] - result.a[key])) <
        0.01,
      JSON.stringify(result),
    );
  assert.equal(result.pageZoom, result.finalZoom);
  await page.getByLabel("Вписать граф").click();
  const before = await svg.locator(".vm-dot").first().getAttribute("transform");
  const box = await svg.boundingBox();
  // An unrelated contact on the side panel must not be a map gesture.
  await svg.evaluate(async (el) => {
    const rect = el.getBoundingClientRect();
    const mixed = (type, dx) =>
      el.dispatchEvent(
        new TouchEvent(type, {
          cancelable: true,
          bubbles: true,
          touches: dx
            ? [
                new Touch({
                  identifier: 1,
                  target: el,
                  clientX: rect.right - dx,
                  clientY: rect.top + 90,
                }),
                new Touch({
                  identifier: 2,
                  target: document.querySelector(".vm-side"),
                  clientX: rect.right + 18,
                  clientY: rect.top + 90,
                }),
              ]
            : [],
        }),
      );
    mixed("touchstart", 70);
    mixed("touchmove", 180);
    mixed("touchend", 0);
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
  assert.equal(
    await svg.locator(".vm-dot").first().getAttribute("transform"),
    before,
  );
  const session = await page.context().newCDPSession(page);
  const touch = (type, delta) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: delta
        ? [-delta, delta].map((dx, i) => ({
            x: box.x + box.width / 2 + dx,
            y: box.y + box.height / 2,
            id: i + 1,
          }))
        : [],
    });
  await touch("touchStart", 35);
  await touch("touchMove", 70);
  await touch("touchEnd", 0);
  await page.waitForFunction(
    (value) =>
      document.querySelector(".vm-dot")?.getAttribute("transform") !== value,
    before,
  );
  assert.equal(
    await page.evaluate(() => visualViewport.scale),
    result.pageZoom,
  );
  await session.detach();
  await page.getByLabel("Вписать граф").click();
}
const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const browser = await chromium.launch({
  headless: true,
  chromiumSandbox: true,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    hasTouch: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.goto("http://127.0.0.1:" + port);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));
  const originalTitle = await page.title();
  const nav = page
    .locator("nav")
    .getByRole("button", { name: "Поиск и карта", exact: true });
  await nav.click();
  const memory = page.getByRole("region", { name: "Память проекта" });
  await memory.waitFor();
  assert.equal(await nav.getAttribute("aria-current"), "page");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  const project = memory.getByRole("combobox", { name: "Проект для поиска" });
  assert(await project.evaluate((el) => el === document.activeElement));
  await page.locator(".advanced-toggle").click();
  await page
    .locator("nav")
    .getByRole("button", { name: "Квоты и расход", exact: true })
    .click();
  await page.locator(".rag-usage").getByText("Карта векторов").click();

  const dots = memory.locator(".vm-dot");
  const picker = memory.getByRole("combobox", { name: "Проект для поиска" });
  await picker.click();
  await picker.fill("repo");
  await picker.press("Enter");
  await dots.first().waitFor();
  const n = await dots.count();
  assert(n > 90);
  await memory.locator(".vm-source summary").click();
  await memory.locator("pre span").first().waitFor();
  await memory.locator(".vm-source summary").click();
  await checkZoom(page, memory.locator(".vm-plot svg"));
  const start = await dots.first().getAttribute("transform");
  await memory.getByLabel("Увеличить", { exact: true }).click();
  assert.notEqual(await dots.first().getAttribute("transform"), start);
  await memory.getByLabel("Вписать граф").click();
  await memory
    .getByLabel("Фраза для карты")
    .fill("повторная обработка событий");
  await memory.getByRole("button", { name: /Показать на карте/ }).click();
  await memory.locator(".vm-dot path").waitFor();
  assert.equal(await dots.count(), n + 1);
  assert.equal(await memory.locator(".vm-match").count(), 5);
  const badges = await memory.locator(".vm-rank").evaluateAll((nodes) =>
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
    await page.screenshot({ path: process.env.MAP_SCREENSHOT });
  await memory.locator(".vm-match").first().click();
  await memory.getByText("К запросу").click();
  await memory.getByText("Найти точку").click();
  await memory.getByLabel("Файл или символ").fill("test_add");
  await memory.locator(".vm-find button").first().click();
  await memory
    .locator(".vm-focus")
    .getByText("test_add", { exact: true })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 840 });
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await page.keyboard.press("Control+f");
  const input = memory.getByRole("searchbox");
  await input.waitFor();
  assert(await input.evaluate((el) => el === document.activeElement));
  await page.waitForFunction((t) => document.title === t, originalTitle);
  await memory.getByRole("button", { name: "Семантика", exact: true }).click();
  await memory.locator(".sem-panel").getByText("embed-gemma:300m").waitFor();
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  const panel = memory.locator(".sem-panel");
  await input.fill("fixture-alpha");
  await panel
    .getByRole("button", { name: "Подобрать навыки", exact: true })
    .click();
  await panel.getByText("Бюджет инструкций").waitFor();
  const skillBudget = await panel.locator(".sem-skill-budget").innerText();
  assert.match(skillBudget, /По правилам · 0 байт/);
  assert.match(skillBudget, /С рекомендациями · [1-9]\d* байт/);
  assert.match(skillBudget, /Лимит · 32768 байт/);
  assert.match(await panel.innerText(), /Добавятся зависимости · guide/);
  assert.match(
    await panel.innerText(),
    /Исключён · fixture-beta · конфликт инструкций/,
  );
  assert.ok(!(await panel.innerText()).includes("Private instructions."));
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.SKILLS_SCREENSHOT)
    await panel
      .locator(".sem-skill-budget")
      .filter({ hasText: "Бюджет инструкций" })
      .screenshot({ path: process.env.SKILLS_SCREENSHOT });
  await panel
    .getByRole("button", { name: "Весь каталог навыков · CPU" })
    .click();
  await panel.getByText(/Пробный поиск по всем/).waitFor();
  assert.match(await panel.innerText(), /Точное имя · Редкость/);
  assert.match(await panel.innerText(), /FULL_TEXT/);
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await input.fill("");
  await panel.getByText("Бюджет инструкций").waitFor({ state: "hidden" });
  console.log(
    "Scoped skill dependencies, joint conflicts and byte budget verified",
  );
  {
    const trial = panel.locator(".skill-trial");
    await trial.locator("summary").first().click();
    const labels = trial.getByRole("textbox", { name: "Разметка навыков" });
    const reserve = trial.getByRole("button", { name: "Закрепить выборку" });
    assert(await reserve.isDisabled());
    await labels.fill(
      Array.from(
        { length: 20 },
        (_, i) =>
          `f${i} | ${i < 2 ? "fixture-alpha" : "-"} | ${i}${"я".repeat(220)}`,
      ).join("\n"),
    );
    await trial.getByText(/больше 8192 байт/).waitFor();
    assert(await reserve.isDisabled());
    await labels.fill(
      "mesh | fixture-alpha | alpha\nwheel | fixture-beta | beta\nmissing | - | missing\nzero | - | zero",
    );
    await trial.getByRole("checkbox", { name: /Разметка независимая/ }).check();
    await reserve.click();
    await trial.getByText("Выборка закреплена").waitFor();
    await trial
      .getByRole("button", { name: "Запустить сравнение навыков" })
      .click();
    await trial.getByText("Сравнение завершено").waitFor();
    assert.equal(await labels.inputValue(), "");
    assert.match(await trial.innerText(), /Правила и текст/);
    assert.deepEqual(await trial.locator(".sem-cards b").allTextContents(), [
      "Правила",
      "Правила и текст",
      "Весь каталог",
      "Каталог с приоритетами",
    ]);
    assert.match(await trial.innerText(), /Доступных описаний · 3/);
    assert.equal(await trial.getByText(/К тексту/).count(), 2);
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await trial.getByRole("button", { name: "История подбора" }).click();
    await trial.getByText("Сравнение завершено").waitFor();
    await trial.getByText("Версии и квитанция").click();
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await trial.getByText("Версии и квитанция").click();
    assert.equal(await trial.getByText(/Интервал Уилсона/).count(), 4);
    if (process.env.TRIAL_SCREENSHOT) {
      await page.setViewportSize({ width: 1280, height: 1000 });
      await trial
        .locator("article")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
      await trial
        .locator("article")
        .screenshot({ path: process.env.TRIAL_SCREENSHOT });
      await page.setViewportSize({ width: 390, height: 840 });
    }
    const compare = async (rows) => {
      await labels.fill(rows);
      await trial
        .getByRole("checkbox", { name: /Разметка независимая/ })
        .check();
      await reserve.click();
      await trial.getByText("Выборка закреплена").waitFor();
      await trial
        .getByRole("button", { name: "Запустить сравнение навыков" })
        .click();
      await trial.getByText("Сравнение завершено").waitFor();
    };
    await compare(
      "a1 | fixture-beta | wheelbase\na2 | fixture-beta | tire size\na3 | - | glass\na4 | - | metal",
    );
    await trial.getByText(/Предложение · проверить/).waitFor();
    await trial
      .getByRole("button", { name: "Проверить другое описание" })
      .click();
    assert(
      await trial.getByRole("checkbox", { name: "Добавить NPU" }).isDisabled(),
    );
    await trial
      .getByRole("textbox", { name: "Имя проектного навыка" })
      .fill("fixture-beta");
    const replacement = trial.getByRole("textbox", {
      name: "Новое описание навыка",
    });
    await replacement.fill("traction friction");
    await compare(
      "b1 | fixture-beta | traction\nb2 | fixture-beta | friction\nb3 | - | weights\nb4 | - | clock",
    );
    await trial.getByText(/Можно передать на независимое/).waitFor();
    const proof = trial.getByRole("region", {
      name: "Проверка конкретного навыка",
    });
    await proof.getByText("Нужный навык выбран · 2 / 2").waitFor();
    await proof.getByText("Нужный навык выбран · 0 / 2").waitFor();
    await proof
      .getByRole("button", { name: "Сверить с рабочими задачами" })
      .click();
    await proof.getByText(/Попытки с той же базовой ревизией/).waitFor();
    assert.equal(
      await proof
        .getByText("Нет подтверждённых назначений этой версии.")
        .count(),
      2,
    );
    await proof.getByText(/Пакет ещё не подготовлен/).waitFor();
    if (process.env.TEST_SKILL_HANDOFF === "1") {
      const confirmation = once(process.stdin, "data");
      console.log("skill-review-ready");
      const [ack] = await confirmation;
      process.stdin.pause();
      assert.equal(ack.toString(), "recorded");
      await proof.getByRole("button", { name: "Обновить наблюдения" }).click();
      await proof.getByText(/Рецензент поддержал описание/).waitFor();
      await proof.getByText(/Описание активно · v1/).waitFor();
    }
    assert.equal(await replacement.count(), 0);
    assert(!(await trial.innerText()).includes("traction"));
    assert.match(await trial.innerText(), /К тексту · \+2/);
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.SHADOW_SCREENSHOT) {
      await page.setViewportSize({ width: 1400, height: 1000 });
      await proof.evaluate((el) => el.scrollIntoView({ block: "center" }));
      await proof.screenshot({ path: process.env.SHADOW_SCREENSHOT });
      await page.setViewportSize({ width: 390, height: 840 });
    }
    await trial.getByRole("button", { name: "История подбора" }).click();
    await trial.getByText(/Можно передать на независимое/).waitFor();
    await trial.locator("article").nth(2).waitFor();
    assert.equal(await trial.locator("article").count(), 3);
    await proof
      .getByRole("button", { name: "Сверить с рабочими задачами" })
      .click();
    await proof.getByText(/Попытки с той же базовой ревизией/).waitFor();
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.TEST_SKILL_HANDOFF === "1") {
      await proof.getByText(/Рецензент поддержал описание/).waitFor();
      await proof.getByText(/Описание активно · v1/).waitFor();
    }
    await trial.locator("summary").first().click();
  }
  const wait = memory
    .locator(".sem-panel details")
    .filter({ hasText: "Ожидание NPU" });
  await wait.locator("summary").click();
  assert.match(await wait.innerText(), /Фоновые сравнения · нет измерений/);
  assert.match(await wait.innerText(), /Отказов из-за заполнения · 0/);
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  const warm = memory
    .locator(".sem-panel summary")
    .filter({ hasText: "Прогрев NPU" });
  assert.match(await warm.innerText(), /Выключен/);
  await warm.click();
  await memory.getByText("Прогретая модель", { exact: false }).waitFor();
  const trial = memory.locator(".cache-trial");
  await trial.locator("summary").click();
  const act = async (name) =>
    trial.getByRole("button", { name, exact: true }).click();
  await act("TTL · 120 → 60 с");
  await act("Начать наблюдение");
  await trial.getByText("Идёт наблюдение", { exact: false }).waitFor();
  await input.fill("повторная обработка событий");
  const reply = page.waitForResponse(
    (r) =>
      r.url().includes("/api/memory/demo") && r.request().method() === "POST",
  );
  await memory.getByRole("button", { name: "По смыслу", exact: true }).click();
  const response = await reply;
  assert.equal(response.status(), 200);
  await act("Обновить замер");
  await trial.getByText(/Запросы · 1\/128/).waitFor();
  assert.match(await trial.innerText(), /Пробный · 384 · TTL 60 с/);
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await act("Завершить замер");
  await trial.getByText("Мало наблюдений", { exact: false }).waitFor();
  await act("Удалить замер");
  await act("Начать наблюдение");
  await act("Отменить наблюдение");
  await trial.getByText("Не запущено", { exact: false }).waitFor();
  await trial.locator("summary").click();
  await input.fill("");
  const compare = memory.locator(".rag-compare");
  await compare.locator("summary").first().click();
  const submit = compare.getByRole("button", { name: "Сравнить стратегии" });
  await compare
    .locator("textarea")
    .first()
    .fill("storage | storage.py\nretry | retry.py\nmissinggalaxy | ∅");
  assert(await submit.isDisabled());
  const consent = compare.getByRole("checkbox", { name: /Разметку сделал/ });
  await consent.check();
  await submit.click();
  await compare.locator("tbody tr").nth(6).waitFor();
  assert.equal(await compare.locator("tbody tr").count(), 7);
  await compare
    .getByText("Фильтр слабых совпадений", { exact: true })
    .waitFor();
  assert.match(await compare.innerText(), /RRF/);
  const report = JSON.parse(
    await compare.locator("textarea[readonly]").inputValue(),
  );
  assert.equal(report.cases, 3);
  assert.equal(report.controls, 1);
  assert.equal(report.budget, undefined);
  await compare.getByText(/Пилот B · ранжирование/).click();
  if (process.env.TEST_ISOLATION === "1" && process.env.TEST_RERANK === "1") {
    const runRank = compare.getByRole("button", {
      name: /Проверить ранжирование/,
    });
    assert(await runRank.isDisabled());
    await consent.check();
    await runRank.click();
    const card = compare.getByLabel("Проверка ранжирования");
    await card.locator("tbody tr").nth(1).waitFor();
    assert.equal(await card.locator("tbody tr").count(), 2);
    const shadow = JSON.parse(
      await card.getByLabel("Отчёт ранжирования").inputValue(),
    );
    assert.equal(shadow.protocol, "launcher-head-rerank-v1");
    assert.equal(shadow.search_ms.samples, 3);
    assert(shadow.prediction_ms.samples > 0);
    assert(!JSON.stringify(shadow).includes("storage.py"));
    assert(!(await consent.isChecked()));
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  } else {
    await compare.getByText(/Нет совместимой активной модели/).waitFor();
  }
  await compare.getByText(/Пилот B · ранжирование/).click();
  const budget = compare.getByLabel(/Второй лимит/);
  await budget.fill("127");
  await consent.check();
  assert(await submit.isDisabled());
  await budget.fill("128");
  assert(!(await consent.isChecked()));
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await compare.getByText(/Дополнительно · проверка пустой выдачи/).click();
  await compare
    .getByLabel("Вопросы для калибровки")
    .fill(Array.from({ length: 9 }, (_, i) => "unknownobject" + i).join("\n"));
  assert(await submit.isDisabled());
  await compare.getByText(/Дополнительно · проверка пустой выдачи/).click();
  await compare.getByRole("checkbox", { name: /Сохранить сводку/ }).check();
  await consent.check();
  await submit.click();
  await compare.locator("tbody tr").nth(8).waitFor();
  await compare.getByLabel("Сравнение бюджетов").waitFor();
  await compare.getByText(/Архив #1/).waitFor();
  await compare.locator("textarea").first().fill("");
  await compare.getByRole("button", { name: "История сравнений" }).click();
  await compare.getByLabel("Последние версии").waitFor();
  const saved = JSON.parse(
    await compare.locator("textarea[readonly]").inputValue(),
  );
  assert.equal(saved.archive.version, 1);
  assert.equal(saved.calibration.controls, 9);
  assert.equal(saved.budget.limit, 128);
  assert.equal(saved.budget.pack_ms.samples, 3);
  assert.equal(saved.arms.budget.measurements.latency_ms.p50, null);
  assert.match(
    await compare.getByLabel("Сравнение бюджетов").innerText(),
    /2400 → 128/,
  );
  assert(
    !/storage\.py|unknownobject|case_digest|ranking_digest/.test(
      JSON.stringify(saved),
    ),
  );
  assert.equal(await compare.locator("tbody tr").count(), 9);
  assert.deepEqual(saved.guard, report.guard);
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.COMPARISON_SCREENSHOT) {
    await page.setViewportSize({ width: 1550, height: 1650 });
    await compare.screenshot({ path: process.env.COMPARISON_SCREENSHOT });
    await page.setViewportSize({ width: 390, height: 840 });
  }
  assert.equal(report.arms.vector.false_hits, 1);
  assert(!JSON.stringify(report).includes("storage.py"));
  assert.equal(report.arms.current.measurements.latency_ms.samples, 2);
  await compare.getByText(/Дополнительно · проверка пустой выдачи/).click();
  await compare.getByLabel("Вопросы для калибровки").fill("");
  await compare
    .locator("textarea")
    .first()
    .fill("queue_7 | queue.py\nevents_9 | events.py\nmissingcontroltrial | ∅");
  await compare.getByRole("checkbox", { name: /Сохранить сводку/ }).check();
  await compare
    .getByText("Зарегистрировать условия до измерения", { exact: true })
    .click();
  const declare = compare.getByRole("button", {
    name: "Зафиксировать без запуска",
  });
  await consent.check();
  assert(await declare.isDisabled());
  await compare.getByRole("checkbox", { name: /Разметка независима/ }).check();
  assert(await submit.isDisabled());
  await declare.click();
  const receipt = compare.getByRole("region", { name: "Протокол Atlas" });
  await receipt
    .getByText("Условия зарегистрированы", { exact: true })
    .waitFor();
  assert.equal(await compare.locator("tbody tr").count(), 0);
  await compare.getByRole("button", { name: "Запустить по квитанции" }).click();
  await compare.getByText(/Архив #2/).waitFor();
  const atlasTrial = JSON.parse(
    await compare.locator("textarea[readonly]").inputValue(),
  ).trial;
  assert.equal(atlasTrial.candidate, "budget");
  assert.equal(atlasTrial.status, "RECORDED");
  assert(["REVIEW_REQUIRED", "NOT_MET"].includes(atlasTrial.verdict));
  await compare.getByRole("button", { name: "История сравнений" }).click();
  await compare.getByLabel("Последние версии").waitFor();
  assert.deepEqual(
    JSON.parse(await compare.locator("textarea[readonly]").inputValue()).trial,
    atlasTrial,
  );
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.TEST_ISOLATION === "1" && process.env.TEST_RERANK === "1") {
    await budget.fill("");
    await compare
      .locator("textarea")
      .first()
      .fill(
        "queue_6 | queue.py\nevents_2 | events.py\nretry_3 | retry.py\nstorage_1 | storage.py\ntests_4 | tests.py\nmissingrankcontrol | ∅",
      );
    await compare.getByRole("checkbox", { name: /Сохранить сводку/ }).check();
    await compare
      .getByText("Зарегистрировать условия до измерения", { exact: true })
      .click();
    await compare.getByRole("checkbox", { name: /Пилот B · сравнить/ }).check();
    assert(await submit.isDisabled());
    await consent.check();
    await compare
      .getByRole("checkbox", { name: /Разметка независима/ })
      .check();
    await declare.click();
    await receipt.getByText(/Условия зарегистрированы/).waitFor();
    assert.match(await receipt.innerText(), /до 20 фрагментов/);
    assert(
      await compare
        .getByRole("button", { name: "История сравнений" })
        .isDisabled(),
    );
    assert(await compare.locator("textarea").first().isDisabled());
    await compare
      .getByRole("button", { name: "Запустить по квитанции" })
      .click();
    await compare.getByText(/Архив #3/).waitFor();
    const card = compare.getByLabel("Проверка ранжирования");
    const readRank = async () =>
      JSON.parse(await card.getByLabel("Отчёт ранжирования").inputValue());
    const liveRank = await readRank();
    assert.equal(liveRank.trial.candidate, "rerank");
    assert.equal(liveRank.trial.status, "RECORDED");
    assert.equal(liveRank.search_ms.samples, 6);
    await compare.getByRole("button", { name: "История сравнений" }).click();
    const picker = compare.getByLabel("Последние версии");
    await picker.waitFor();
    await card.getByText(/Архив #3/).waitFor();
    const savedRank = await readRank();
    assert.deepEqual(savedRank.trial, liveRank.trial);
    assert(
      !/storage\.py|missingrankcontrol|case_digest|ranking_digest/.test(
        JSON.stringify(savedRank),
      ),
    );
    await picker.selectOption("2");
    await compare.getByText(/Архив #2/).waitFor();
    assert.equal(await card.count(), 0);
    await picker.selectOption("3");
    await card.getByText(/Архив #3/).waitFor();
    assert.equal(await picker.inputValue(), "3");
    await compare.getByRole("checkbox", { name: /Сохранить сводку/ }).check();
    await compare
      .getByText("Зарегистрировать условия до измерения", { exact: true })
      .click();
    await consent.check();
    await compare
      .getByRole("checkbox", { name: /Разметка независима/ })
      .check();
    await compare
      .getByRole("button", { name: "Восстановить квитанцию пилота B" })
      .click();
    await receipt.getByText(/Результат уже сохранён/).waitFor();
    assert.equal(await card.count(), 0);
    assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  }
  await compare.locator("summary").first().click();
  const versions = memory.locator(".index-versions");
  const button = (name) => versions.getByRole("button", { name, exact: true });
  async function changeIndex(name, state) {
    await button(name).click();
    await button("Подтвердить").click();
    await versions.locator("summary").filter({ hasText: state }).waitFor();
    if (!(await versions.evaluate((el) => el.open)))
      await versions.locator("summary").click();
  }
  await versions.locator("summary").click();
  await button("Пересчитать все векторы").click();
  await button("Отмена").click();
  await changeIndex("Пересчитать все векторы", /BUILDING|READY/);
  for (let i = 0; i < 24; i++) {
    if ((await versions.locator("summary").innerText()).includes("READY"))
      break;
    await page.waitForTimeout(300);
    await memory
      .locator(".sem-panel")
      .getByRole("button", { name: "Обновить", exact: true })
      .click();
    await versions.waitFor();
  }
  await versions.locator("summary").filter({ hasText: "READY" }).waitFor();
  if (!(await versions.evaluate((el) => el.open)))
    await versions.locator("summary").click();
  await versions
    .locator("textarea")
    .fill("storage | storage.py\nretry | retry.py");
  await changeIndex("Сравнить на NPU", "EVALUATED");
  await changeIndex("Применить индекс", "ACTIVE");
  await changeIndex("Вернуть предыдущую версию", "ROLLED_BACK");
  assert(await memory.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  const profilePicker = memory.getByRole("combobox", {
    name: "Профиль поиска",
  });
  await profilePicker.click();
  await profilePicker.fill("docu");
  await page
    .getByRole("option", { name: "documentation", exact: true })
    .click();
  assert.equal(await profilePicker.inputValue(), "documentation");
  await input.fill("old query");
  await page.keyboard.press("Control+f");
  assert.equal(
    await input.evaluate((el) => el.selectionEnd - el.selectionStart),
    9,
  );
  await page
    .locator(".view-switch")
    .getByRole("button", { name: "Карта векторов" })
    .click();
  await memory.getByRole("button", { name: /^Сравнить ·/ }).click();
  await memory
    .getByRole("button", { name: /^Сравнить ·/, pressed: true })
    .waitFor();
  await memory.getByRole("button", { name: /^Действующая ·/ }).click();
  await memory
    .getByRole("button", { name: /^Действующая ·/, pressed: true })
    .waitFor();
  await dots.first().waitFor();
  await page
    .locator(".view-switch")
    .getByRole("button", { name: "Поиск", exact: true })
    .click();
  await memory.getByRole("searchbox").waitFor();
  assert.equal(await dots.count(), 0);
  const switcher = page.getByRole("combobox", { name: "Project", exact: true });
  await switcher.click();
  await switcher.fill("standalone");
  await switcher.press("Enter");
  await memory
    .getByRole("button", { name: "Включить локальный поиск" })
    .click();
  await memory.getByLabel("Включить Markdown из .engineering").check();
  await memory.getByRole("button", { name: "Индексировать папку" }).click();
  await memory.getByLabel("Запрос к памяти").fill("IndependentCylinderGuide");
  await memory.getByLabel("Запрос к памяти").press("Enter");
  await memory.getByText("readme.md", { exact: false }).first().waitFor();
  await memory.getByLabel("Запрос к памяти").fill("IndependentProjectNotes");
  await memory.getByLabel("Запрос к памяти").press("Enter");
  await memory
    .getByText(".engineering/notes.md", { exact: false })
    .first()
    .waitFor();
  assert.equal(await memory.getByText("Спросить Strata").count(), 0);
  await memory
    .getByRole("button", { name: "Отключить и удалить индекс" })
    .click();
  await memory
    .getByRole("button", { name: "Удалить индекс", exact: true })
    .click();
  await memory
    .getByRole("button", { name: "Включить локальный поиск" })
    .waitFor();
  assert.equal(await memory.getByLabel("Запрос к памяти").count(), 0);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

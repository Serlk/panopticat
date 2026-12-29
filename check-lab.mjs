import { chromium } from "playwright";
import { strict as assert } from "node:assert";

const port = Number(process.argv[2]);
assert(port > 1024 && port !== 8765);
const base = "http://127.0.0.1:" + port;
const browser = await chromium.launch({ chromiumSandbox: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(18_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base);
  console.log((await page.locator("pre").innerText()).split(" ").at(-1));

  async function visit(name) {
    await page
      .locator("nav")
      .getByRole("button", { name, exact: true })
      .click();
    await page.getByRole("heading", { name, level: 1, exact: true }).waitFor();
  }
  async function choose(label, query) {
    const field = page.getByRole("combobox", { name: label, exact: true });
    await field.click();
    await field.fill(query);
    await field.press("Enter");
  }

  await page.locator(".advanced-toggle").click();
  await visit("Лаборатория моделей");
  const feed = "**/api/lab/demo/nodes";
  let nodeReads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/lab/demo/nodes")) nodeReads++;
  });
  // Simulate the last released backend which did not advertise a live feed.
  const full = "**/api/lab/demo";
  await page.route(full, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.reservation_feed;
    await route.fulfill({ response, json });
  });
  await choose("Проект лаборатории", "demo");
  const nodes = page.getByRole("region", { name: "Вычислительные узлы" });
  await nodes.getByText(/Резервы обновляются вместе/).waitFor();
  await nodes.getByText("Запрос Strata", { exact: true }).waitFor();
  assert.equal(nodeReads, 0);
  await page.unroute(full);
  const started = page.waitForResponse((r) =>
    r.url().endsWith("/api/lab/demo/nodes"),
  );
  await page.getByRole("button", { name: "Обновить лабораторию" }).click();
  assert.equal((await started).status(), 200);
  await nodes.getByText("Резервы узла · 1", { exact: true }).first().waitFor();
  await nodes.getByText("Запрос Strata", { exact: true }).waitFor();
  await nodes.getByText("Проверка оператором", { exact: true }).waitFor();
  await nodes
    .getByText("Проверяется остановка", { exact: true })
    .first()
    .waitFor();
  assert.ok(!(await nodes.innerText()).includes("secret-oth"));
  await nodes.getByText("Рендер", { exact: true }).waitFor();
  await nodes.getByText("Зарезервировано", { exact: true }).waitFor();
  await nodes.getByText("Процессы ОС", { exact: true }).waitFor();
  assert.ok(!/[a-f0-9]{32}/.test(await nodes.innerText()));
  assert.ok(
    await page
      .getByRole("button", { name: "Запустить обучение", exact: true })
      .isDisabled(),
  );
  {
    const trial = page.locator("[data-strata-pair]");
    await trial.locator("summary").first().click();
    let attempts = 0;
    let prepared = 0,
      reads = 0;
    const plan = { key: "c".repeat(32), digest: "e".repeat(64) };
    const draft = "f".repeat(32);
    const prepareUrl = "**/api/lab/demo/strata-prepare/2";
    const summaryUrl = "**/api/lab/demo/strata-summary/" + plan.key;
    await page.route(prepareUrl, async (route) => {
      const req = route.request();
      assert.equal(req.postDataJSON().position, prepared);
      assert.equal(
        req.headers()["x-strata-draft"],
        prepared ? draft : undefined,
      );
      assert.ok(req.headers()["x-csrf"]);
      assert.equal(attempts, 0);
      await route.fulfill({ json: ++prepared === 2 ? plan : { draft } });
    });
    await page.route(summaryUrl, async (route) => {
      assert.equal(route.request().method(), "GET");
      reads++;
      const score = {
        both: 0,
        losses: 1,
        neither: 0,
        wins: 0,
        delta: -1,
        exact_p: null,
        wilson95: null,
        outcomes: { none: { EXACT: 1 }, high: { FORMAT: 1 } },
      };
      const mode = {
        ms: 225,
        input_tokens: null,
        output_tokens: null,
        latency: { p50: 225, p95: 225 },
      };
      const cost = {
        posts: 1,
        ms: 225,
        input_tokens: { observed: null },
        output_tokens: { observed: null },
        unknown_posts: 0,
      };
      await route.fulfill({
        json: {
          ...plan,
          version: 1,
          total: 2,
          minimum: 30,
          positions:
            attempts === 0 ? ["missing", "missing"] : ["miss", "paired"],
          complete: attempts === 2,
          invalid: 0,
          started: 0,
          interrupted: 0,
          missing: attempts === 0 ? 2 : 0,
          miss: 1,
          empty_control: 0,
          paired: 1,
          first_high: 1,
          controls: 0,
          first: score,
          final: {
            ...score,
            both: 1,
            losses: 0,
            delta: 0,
            outcomes: { none: { EXACT: 1 }, high: { EXACT: 1 } },
          },
          matched: {
            measured: 0,
            none: mode,
            high: { ...mode, ms: 450, latency: { p50: 450, p95: 450 } },
          },
          refusals: { first: score, final: score },
          spend: { none: cost, high: { ...cost, posts: 2, ms: 450 } },
        },
      });
    });
    const trialUrl = "**/api/lab/demo/strata-pair";
    await page.route(trialUrl, async (route) => {
      assert.equal(route.request().headers()["x-strata-plan"], plan.digest);
      attempts++;
      const req = route.request().postDataJSON();
      assert.equal(req.confirmed, true);
      assert.equal(req.independent_rights, true);
      assert.equal(req.position, attempts - 1);
      const sample = {
        outcome: "EXACT",
        posts: 1,
        ms: 225,
        budget_peak: 1500,
        reasoning_tokens: null,
      };
      if (req.position === 1) {
        await route.fulfill({
          json: {
            cached: false,
            retrieval: "EVIDENCE",
            arms: {
              none: [sample],
              high: [{ ...sample, outcome: "FORMAT" }, sample],
            },
          },
        });
        return;
      }
      await route.fulfill({
        json: { cached: false, retrieval: "RETRIEVAL_MISS", arms: {} },
      });
    });
    const series = {
      protocol: "grounded-pair-v1",
      project: "demo",
      series: "b".repeat(32),
      revision: "a".repeat(40),
      paths: ["demo.md"],
      cases: [
        {
          id: "one",
          query: "<b>test</b>",
          expected: {
            answers: ["A"],
            required: [{ path: "demo.md", line: 1 }],
            no_answer: false,
          },
        },
      ],
    };
    async function loadTrial(data) {
      await trial.locator('input[type="file"]').setInputFiles({
        name: "trial.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    }
    series.cases.push({
      ...series.cases[0],
      id: "two",
      query: "Second synthetic question",
    });
    await loadTrial({ ...series, project: "other" });
    await trial.getByRole("alert").waitFor();
    await loadTrial(series);
    const submit = trial.getByRole("button", { name: "Сравнить режимы" });
    const prepare = trial.getByRole("button", { name: "Закрепить выборку" });
    await prepare.waitFor();
    assert.ok(await prepare.isDisabled());
    await trial.getByRole("checkbox").check();
    await prepare.click();
    await submit.waitFor();
    assert.equal(prepared, 2);
    assert.equal(reads, 0);
    assert.equal(attempts, 0);
    assert.ok(await submit.isDisabled());
    assert.equal(await trial.locator("b").count(), 0);
    await trial.getByRole("checkbox").check();
    assert.equal(attempts, 0);
    await submit.click();
    await trial.getByText(/Пропуски поиска · 1/).waitFor();
    await trial.getByText(/high · С первой попытки 0\/1/).waitFor();
    assert.equal(attempts, 2);
    assert.ok(await submit.isDisabled());
    await trial.getByText("Отчёты без запуска модели").click();
    await trial.getByRole("button", { name: /Текущая выборка/ }).click();
    const overview = trial.getByRole("region", { name: "Отчёт по выборке" });
    await overview.getByText(/Серия завершена/).waitFor();
    assert.match(await overview.innerText(), /Пары с ответами 1 \/ 2/);
    assert.equal(reads, 2);
    assert.equal(attempts, 2);
    await page.unroute(prepareUrl);
    await page.unroute(summaryUrl);
    await page.unroute(trialUrl);
    // Reopen a series after the first pair lost its connection. Its position
    // remains consumed even if the remaining questions are still runnable.
    let resumed = [];
    await page.route(summaryUrl, async (route) => {
      await route.fulfill({
        json: {
          ...plan,
          version: 1,
          total: 2,
          positions: ["interrupted", "missing"],
          invalid: 0,
          started: 0,
          interrupted: 1,
        },
      });
    });
    await page.route(trialUrl, async (route) => {
      resumed.push(route.request().postDataJSON().position);
      await route.fulfill({
        json: { cached: false, retrieval: "RETRIEVAL_MISS", arms: {} },
      });
    });
    await trial.getByRole("checkbox").check();
    await submit.click();
    await trial.getByText(/Пропускаем уже начатые/).waitFor();
    await trial.getByText(/Пропуски поиска · 1/).waitFor();
    assert.deepEqual(resumed, [1]);
    await trial.getByText("Результаты по вопросам").click();
    await trial.getByText("two", { exact: true }).waitFor();
    await page.unroute(summaryUrl);
    await page.unroute(trialUrl);
    await trial.locator("summary").first().click();
  }
  console.log("release-test-reservation");
  for (const [provider, label] of [
    ["p100", "Подключение к P100"],
    ["strata", "Подключение к Strata"],
  ]) {
    await nodes.getByText(label, { exact: true }).waitFor();
    assert.ok(!/[a-f0-9]{32}/.test(await nodes.innerText()));
    console.log("release-" + provider + "-bridge");
    await nodes
      .getByText(label, { exact: true })
      .waitFor({ state: "detached" });
  }
  await page.getByRole("button", { name: "Обновить лабораторию" }).click();
  await nodes.getByText("Резервы узла · 0", { exact: true }).waitFor();
  // Denial clears the full operator view even if its slower response was valid.
  await page.route(feed, (route) => route.fulfill({ status: 403 }));
  await nodes.waitFor({ state: "detached" });
  await page.unroute(feed);
  await nodes.getByText("Резервы узла · 0", { exact: true }).waitFor();
  const hardware = page.getByRole("region", { name: "Проверки оборудования" });
  await hardware.getByText("compute-01", { exact: true }).waitFor();
  await hardware.getByText(/Причины блокировки/).click();
  await hardware.getByText(/В проверенной сборке PyTorch нет HIP/).waitFor();
  assert.ok(!(await hardware.innerText()).includes("192.168."));
  assert.match(
    await hardware.locator("code").first().innerText(),
    /^[a-f0-9]{64}$/,
  );
  assert.equal(await hardware.getByRole("button").count(), 0);
  assert.equal(
    await hardware
      .locator("dl")
      .first()
      .evaluate((el) => getComputedStyle(el).display),
    "grid",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await hardware.getByText(/Причины блокировки/).click();
  console.log("Passive hardware and blocked CPU-only PyTorch verified");
  const inputs = page.getByRole("region", { name: "Подготовка пилотов" });
  await inputs.getByText("Пилот A", { exact: true }).waitFor();
  assert.equal(await inputs.locator("article").count(), 3);
  assert.equal(await inputs.getByRole("button").count(), 0);
  for (const track of ["A", "B"]) {
    const row = inputs.locator('[data-pilot="' + track + '"]');
    assert.match(
      await row.innerText(),
      track === "A"
        ? /Контроль уже зарезервирован/
        : /Контроль пересекается с ранее использованными данными/,
    );
    assert.deepEqual((await row.locator("dd").allTextContents()).slice(0, 3), [
      "1",
      "1",
      "1",
    ]);
  }
  const cInputs = inputs.locator('[data-pilot="C"]');
  assert.equal((await cInputs.locator("dd").allTextContents())[2], "0");
  assert.doesNotMatch(await cInputs.innerText(), /Совпадения по метаданным/);
  const bInputs = inputs.locator('[data-pilot="B"]');
  await bInputs.locator("summary").click();
  assert.match(await bInputs.innerText(), /Минимум независимых групп · 30/);
  assert.match(await bInputs.innerText(), /fusion_rank/);
  assert.match(await bInputs.innerText(), /без допуска к выдаче · 1/);
  assert.deepEqual(await bInputs.locator("details dd").allTextContents(), [
    "0",
    "1",
    "0",
    "0",
  ]);
  await bInputs.locator("summary").click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await inputs.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.INPUT_SCREENSHOT)
    await inputs.screenshot({ path: process.env.INPUT_SCREENSHOT });
  const datasets = page.getByRole("region", {
    name: "Датасеты и происхождение",
  });
  await datasets.getByText("fixture v1", { exact: true }).waitFor();
  await datasets
    .getByText("Происхождение и хеш", { exact: true })
    .first()
    .click();
  assert.match(
    await datasets.locator("code").first().innerText(),
    /^[a-f0-9]{64}$/,
  );

  const classification = page.getByRole("region", {
    name: "Пилот A · классификация задач",
  });
  await classification.getByText("Сравнение сохранено").waitFor();
  assert.match(await classification.innerText(), /92 строк · 92 групп/);
  assert.match(await classification.innerText(), /Пик памяти процесса/);
  await classification.locator("summary").click();
  assert.match(await classification.innerText(), /Минимум групп · 30/);
  assert.match(await classification.innerText(), /Отпечаток плана/);
  assert.equal(await classification.locator("button, input").count(), 0);
  const paired = page.getByRole("region", { name: "Парные замеры CPU" });
  await paired.getByText(/Медиана разницы B − A/).waitFor();
  assert.equal(await paired.locator("tbody tr:visible").count(), 2);
  await paired.getByText("Изменения качества B − A", { exact: true }).click();
  const tradeoffs = paired.getByRole("region", {
    name: "Изменения качества B − A",
  });
  assert.equal(await tradeoffs.locator("tbody tr").count(), 11);
  assert.match(await tradeoffs.innerText(), /Ошибка калибровки .ECE. ↓/);
  assert.match(await tradeoffs.innerText(), /Полнота ↑/);
  assert.match(await tradeoffs.innerText(), /Ложные срабатывания .FP. ↓/);
  await paired.getByText("Изменения качества B − A", { exact: true }).click();
  assert.match(await paired.innerText(), /60 строк · 60 групп/);
  assert.match(await paired.innerText(), /20 пар · AB .* · BA /);
  assert.equal(await paired.getByRole("button").count(), 0);
  const trial = paired.getByRole("region", { name: "Проверка гипотезы" });
  await trial.getByText("Критерии не выполнены", { exact: true }).waitFor();
  assert.match(await trial.innerText(), /Прирост F1 ≥ 0,01/);
  assert.equal(await trial.locator("li").count(), 4);
  assert.equal(
    await trial.locator("li").first().getAttribute("data-ok"),
    "false",
  );
  if (process.env.PAIR_SCREENSHOT)
    await paired.screenshot({ path: process.env.PAIR_SCREENSHOT });
  await paired.getByText("Условия и версии").click();
  assert.match(await paired.innerText(), /paired-cpu-v1/);
  assert.match(await paired.innerText(), /Отпечаток плана/);
  console.log(
    "Paired CPU scoring, two models, 20 pairs, private evidence verified",
  );
  const comparisons = page.getByRole("region", {
    name: "Сравнения на контрольной выборке",
  });
  await comparisons.getByText("reference v1", { exact: true }).waitFor();
  await comparisons
    .getByText("Объединение текстовых и векторных оценок", { exact: true })
    .waitFor();
  await comparisons.getByText("nDCG@5", { exact: true }).first().waitFor();
  assert.match(await comparisons.innerText(), /30/);
  const selector = comparisons
    .getByRole("article")
    .filter({ hasText: "Отбор контекста · офлайн" });
  await selector.getByText("Объём фрагментов, байт", { exact: true }).waitFor();
  await selector
    .getByText("Сохранность ограничений", { exact: true })
    .waitFor();
  assert.match(await selector.innerText(), /Только офлайн/);
  const diagnostics = comparisons
    .getByRole("article")
    .filter({ hasText: "Диагностика · Нехватка памяти" });
  await diagnostics
    .getByText("Ошибка калибровки (ECE)", { exact: true })
    .waitFor();
  await diagnostics
    .getByText("Ложные срабатывания (FP)", { exact: true })
    .waitFor();
  assert.match(await diagnostics.innerText(), /Наблюдаемый признак/);
  await diagnostics
    .getByText("Замер прогноза ещё не сохранён.", { exact: true })
    .waitFor();
  console.log("record-test-benchmark");
  const measured = diagnostics.getByRole("region", { name: "Замер прогноза" });
  await measured
    .getByText("Запрос p95", { exact: true })
    .waitFor({ timeout: 11000 });
  assert.equal(await comparisons.locator(".lab-inference").count(), 1);
  assert.match(await measured.innerText(), /Размер пакета · 8/);
  assert.match(await measured.innerText(), /20 повторов/);
  assert.equal(await measured.locator("meter").count(), 5);
  assert.match(await measured.innerText(), /Повторная проверка/);
  assert.equal(await measured.getByRole("button").count(), 0);
  assert.equal(
    await measured.locator(".lab-inference-values strong").count(),
    4,
  );
  if (process.env.LAB_SCREENSHOT)
    await measured.screenshot({ path: process.env.LAB_SCREENSHOT });
  await measured.getByText("Методика и версия модели", { exact: true }).click();
  assert.match(await measured.innerText(), /cpu-request-v1/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await measured.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log(
    "Fresh owner benchmark on one assessment, 20 repeats, mobile width verified",
  );
  await choose("Версия датасета", "Нехватка памяти");
  await page
    .getByRole("button", { name: "Запустить обучение", exact: true })
    .click();
  const review = page.getByRole("dialog");
  await review
    .getByRole("heading", {
      name: /training1 v1.*Нехватка памяти.*diag_memory/,
    })
    .waitFor();
  await review.getByRole("button", { name: "Назад", exact: true }).click();
  await choose("Версия датасета", "fixture");
  await page.getByLabel("Эпохи", { exact: true }).fill("2");
  await page
    .getByRole("button", { name: "Запустить обучение", exact: true })
    .click();
  const confirm = page.getByRole("dialog");
  await confirm.getByRole("heading", { name: /fixture v1/ }).waitFor();
  // A transient failure must leave the dialog open but block a stale start.
  await page.route(feed, (route) => route.fulfill({ status: 503 }));
  const warning = confirm.getByText(/Запуск недоступен/);
  await warning.waitFor();
  assert.ok(
    await confirm
      .getByRole("button", { name: "Подтвердить", exact: true })
      .isDisabled(),
  );
  await page.unroute(feed);
  await warning.waitFor({ state: "detached" });
  // The service commits the first start, but the client never receives
  // its receipt. A second confirmation in a new tab must reuse the ID.
  const posts = [];
  let committed, releaseStart, signalCommit;
  const acceptedStart = new Promise((resolve) => {
    signalCommit = resolve;
  });
  const deliverFailure = new Promise((resolve) => {
    releaseStart = resolve;
  });
  await page.route(full, async (route) => {
    const req = route.request();
    if (req.method() === "GET" && committed) {
      // The service has committed, but the currently visible projection
      // does not yet include the new job. Do not lose the retry warning.
      const current = await route.fetch();
      const json = await current.json();
      json.jobs = json.jobs.filter((job) => job.id !== committed);
      return route.fulfill({ response: current, json });
    }
    if (req.method() !== "POST") return route.continue();
    posts.push(req.postDataJSON());
    if (posts.length === 1) {
      const first = await route.fetch();
      assert.equal(first.status(), 200);
      committed = (await first.json()).id;
      signalCommit();
      await deliverFailure;
      return route.fulfill({ status: 502 });
    }
    if (posts[0].request_id !== posts[1].request_id)
      return route.fulfill({ status: 409 });
    return route.continue();
  });
  const replyToStart = () =>
    page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/lab/demo") &&
        response.request().method() === "POST",
    );
  const firstReply = replyToStart();
  await confirm
    .getByRole("button", { name: "Подтвердить", exact: true })
    .click();
  const duplicate = page.getByRole("button", {
    name: "Открыть в новой вкладке",
    exact: true,
  });
  const closeTab = page.getByRole("button", {
    name: "Закрыть вкладку",
    exact: true,
  });
  await acceptedStart;
  await duplicate.click();
  const epochs = page.getByLabel("Эпохи", { exact: true });
  await epochs.waitFor();
  assert.equal(await epochs.inputValue(), "5");
  await choose("Версия датасета", "fixture");
  await epochs.fill("2");
  await page
    .getByText("Служба принимает запуск с этими параметрами.")
    .waitFor();
  assert.ok(
    await page
      .getByRole("button", { name: "Запустить обучение", exact: true })
      .isDisabled(),
  );
  releaseStart();
  assert.equal((await firstReply).status(), 502);
  assert.match(committed, /^[a-f0-9]{32}$/);
  await page.getByText(/Служба не подтвердила запуск/).waitFor();
  await page
    .getByRole("button", { name: "Запустить обучение", exact: true })
    .click();
  await confirm.getByText(/Повтор с прежним идентификатором/).waitFor();
  assert.equal(posts.length, 1);
  const sent = replyToStart();
  await confirm
    .getByRole("button", { name: "Подтвердить", exact: true })
    .click();
  const response = await sent;
  assert.equal(posts.length, 2);
  assert.ok(
    posts[0].request_id === posts[1].request_id,
    "new request id after tab change",
  );
  assert.deepEqual(posts[0], posts[1]);
  assert.equal(response.status(), 200);
  const payload = response.request().postDataJSON();
  assert.equal(payload.confirmed, true);
  assert.equal(payload.dataset, "fixture");
  assert.equal(payload.epochs, 2);
  assert.equal(payload.method, "linear");
  assert.match(payload.digest, /^[a-f0-9]{64}$/);

  const { id } = await response.json();
  assert.equal(id, committed);
  await page.getByText(/Запрос принят службой/).waitFor();
  await page
    .getByText(/Служба уже приняла запуск с этими параметрами/)
    .waitFor();
  assert.equal(await page.locator("[data-job='" + id + "']").count(), 0);
  await page
    .getByRole("button", { name: "Запустить обучение", exact: true })
    .click();
  await confirm.getByText(/Будет создано новое задание/).waitFor();
  await confirm.getByRole("button", { name: "Назад", exact: true }).click();
  assert.equal(posts.length, 2);
  await page.unroute(full);
  assert.equal(
    await page.evaluate(
      (id) => Object.values(localStorage).some((entry) => entry.includes(id)),
      payload.request_id,
    ),
    false,
  );
  await closeTab.click();
  assert.match(id, /^[a-f0-9]{32}$/);
  const job = page.locator("[data-job='" + id + "']");
  await job
    .getByText("COMPLETED", { exact: true })
    .waitFor({ timeout: 55_000 });
  await job.getByText("2 / 2", { exact: true }).waitFor();
  await job.getByText("История обучения", { exact: true }).click();
  await job.getByText("Потери за эпоху", { exact: true }).waitFor();
  const models = page.getByRole("region", { name: "Реестр моделей" });
  await models.getByText(id + " v1", { exact: true }).waitFor();

  if (process.env.LAB_TEST_RUNTIME) {
    await choose("Версия датасета", "arithmetic-pairs");
    await page.getByLabel("Ранг LoRA", { exact: true }).fill("2");
    await page.getByLabel("Эпохи", { exact: true }).fill("1");
    await page
      .getByRole("button", { name: "Запустить обучение", exact: true })
      .click();
    await confirm
      .getByRole("heading", { name: /LoRA Q.*r=2.*SHA-256/ })
      .waitFor();
    const answer = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/lab/demo") && r.request().method() === "POST",
    );
    await confirm
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    const res = await answer;
    assert.equal(res.status(), 200);
    assert.equal(res.request().postDataJSON().adapter.rank, 2);
    const started = await res.json();
    await page
      .locator("[data-job='" + started.id + "']")
      .getByText("COMPLETED", { exact: true })
      .waitFor({ timeout: 65000 });
    await models.getByText(/Активация отключена/).waitFor();
    console.log("LoRA isolated CPU adapter verified");
    const independent = page.getByRole("region", {
      name: "Пилот C · проверка LoRA",
    });
    await independent
      .getByText("Недостаточно независимых групп")
      .waitFor({ timeout: 45000 });
    await cInputs.getByText("Есть результаты сравнения").waitFor();
    await cInputs.locator("summary").click();
    assert.match(await cInputs.innerText(), /Сравнения с результатом · 1/);
    await cInputs.locator("summary").click();
    assert.match(await independent.innerText(), /Группы 4 \/ 30/);
    assert.equal(await independent.locator("tbody tr").count(), 5);
    assert.equal(await independent.locator("button,input").count(), 0);
    await independent.locator("summary").click();
    assert.match(await independent.innerText(), /Методика/);
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    console.log(
      "Prospective LoRA comparison on external arithmetic control verified",
    );
    await choose("Версия датасета", "z-preferences");
    const start = page.getByRole("button", {
      name: "Запустить обучение",
      exact: true,
    });
    const beta = page.getByLabel("β DPO", { exact: true });
    assert.equal(await beta.inputValue(), "");
    assert(await start.isDisabled());
    await beta.fill("1.2");
    assert(await start.isDisabled());
    await beta.fill("0.2");
    await start.click();
    await confirm
      .getByRole("heading", { name: /DPO · β 0.2.*SHA-256/ })
      .waitFor();
    const dpo = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/lab/demo") && r.request().method() === "POST",
    );
    await confirm
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    const answerDpo = await dpo;
    assert.equal(answerDpo.status(), 200);
    const startBody = answerDpo.request().postDataJSON();
    assert.equal(startBody.method, "dpo");
    assert.equal(startBody.adapter.beta, 0.2);
    const dpoJob = page.locator(
      "[data-job='" + (await answerDpo.json()).id + "']",
    );
    await dpoJob
      .getByText("COMPLETED", { exact: true })
      .waitFor({ timeout: 65000 });
    await dpoJob.getByText("История обучения", { exact: true }).click();
    await dpoJob
      .getByText("Доля пар с ростом отрыва", { exact: true })
      .waitFor();
    assert.equal(await models.getByText(/Активация отключена/).count(), 2);
    console.log(
      "DPO explicit coefficient, isolated CPU epoch, metrics and blocked activation passed",
    );
  }
  await visit("Эффективность");
  const spendStrata = page.getByRole("region", {
    name: "Затраты на сравнение режимов Strata",
  });
  await spendStrata.getByText("Прервано · 1", { exact: true }).waitFor();
  const firstMode = spendStrata.locator('[data-strata-cost="none"]');
  assert.match(await firstMode.innerText(), /Вход · 10/);
  assert.match(await firstMode.innerText(), /Выход · 8/);
  await firstMode.locator("summary").click();
  assert.match(await firstMode.innerText(), /3 · 1 из 1/);
  assert.ok(!(await spendStrata.innerText()).includes("app.py"));
  assert.equal(await spendStrata.locator("button,input").count(), 0);
  assert.equal(
    await spendStrata.locator('[data-strata-cost="high"]').count(),
    0,
  );
  const expenses = page.getByRole("region", {
    name: "Затраты на обучение и проверки",
  });
  const runCost = expenses.locator('[data-training-cost="' + id + '"]');
  await runCost.locator("summary").click();
  assert.match(await runCost.innerText(), /Подготовка эпох/);
  assert.match(await runCost.innerText(), /2 из 2/);
  const tested = expenses
    .locator('[data-training-method="rerank"]')
    .filter({ hasText: "nDCG@5" })
    .first();
  await tested.locator("summary").click();
  assert.match(await tested.innerText(), /Группы 30/);
  assert.match(await tested.innerText(), /VmHWM/);
  assert.match(await tested.innerText(), /ru_maxrss/);
  const arms = expenses
    .locator("[data-training-cost]")
    .filter({ hasText: "Парная проверка" });
  assert.equal(await arms.count(), 2);
  for (const arm of await arms.all()) {
    await arm.locator("details:not([open]) > summary").click();
    assert.match(await arm.innerText(), /среднее CPU.*× 20/);
    assert.ok(!(await arm.innerText()).includes("Доступных отчётов · 0"));
  }
  if (process.env.LAB_TEST_RUNTIME) {
    const lora = expenses.locator('[data-training-method="lora"]').first();
    await lora.locator("summary").click();
    assert.match(await lora.innerText(), /Точные ответы/);
    assert.match(await lora.innerText(), /INCONCLUSIVE/);
    assert.match(await lora.innerText(), /С песочницей/);
  }
  assert.equal(await expenses.locator("button,input").count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  if (process.env.COST_SCREENSHOT)
    await tested.screenshot({ path: process.env.COST_SCREENSHOT });
  console.log(
    "Training preparation, checkpoint cost and independent control on Efficiency verified",
  );
  const readsAtExit = nodeReads;
  assert.ok(readsAtExit >= 4);
  await page.waitForTimeout(2300);
  assert.equal(nodeReads, readsAtExit);
  const periods = page.getByRole("region", { name: "Сравнение периодов" });
  await choose("Добавить проект к сравнению", "periods");
  const calculate = periods.getByRole("button", { name: "Сравнить периоды" });
  const comparison = page.waitForResponse((r) =>
    r.url().endsWith("/api/lab/periods/compare"),
  );
  await calculate.click();
  const periodResponse = await comparison;
  assert.equal(periodResponse.status(), 200);
  assert.deepEqual(periodResponse.request().postDataJSON().projects, [
    "demo",
    "periods",
  ]);
  const sibling = periods.locator('[data-period-project="periods"]');
  await sibling.getByText(/Принято 1 → 1/).click();
  assert.equal(
    await sibling
      .locator("details[open]")
      .getByText(/Токены на принятый результат/)
      .count(),
    2,
  );
  assert.match(await sibling.innerText(), /малая выборка/);
  assert.equal(
    await sibling.locator("details[open] .lab-cost-breakdown").count(),
    0,
  );
  assert.equal(
    await sibling
      .locator("details[open]")
      .getByText("50", { exact: true })
      .count(),
    2,
  );
  await sibling.getByText(/Принято 0 → 1/).click();
  assert.match(
    await sibling.innerText(),
    /Подтверждённые оценки после очистки · 1/,
  );
  assert.match(
    await sibling.innerText(),
    /Без подтверждения после очистки · 1/,
  );
  assert.doesNotMatch(
    await periodResponse.text(),
    /assessment_v1|erased_analysis_v1/,
  );
  await sibling.getByText(/Принято 20 → 20/).click();
  const partialCosts = sibling
    .locator("details[open]")
    .filter({ hasText: "Принято 20 → 20" });
  assert.equal(await partialCosts.locator(".lab-model-only").count(), 2);
  assert.match(
    await partialCosts.innerText(),
    /Только эта модель на принятый результат\s+94,5/,
  );
  assert.match(
    await partialCosts.innerText(),
    /Задачи с данными для сравнения · 20 \/ 21/,
  );
  assert.match(await partialCosts.innerText(), /неполные счётчики · 1/);
  assert.equal(await partialCosts.locator(".lab-sensitivity").count(), 0);
  assert.equal(await partialCosts.locator(".lab-cost-breakdown").count(), 0);
  if (process.env.COVERAGE_SCREENSHOT)
    await partialCosts.screenshot({ path: process.env.COVERAGE_SCREENSHOT });
  await sibling.getByText(/Принято 24 → 18/).click();
  const actual = sibling
    .locator("details[open]")
    .filter({ hasText: "Принято 24 → 18" });
  await actual.getByText("Из чего складывается разница").click();
  assert.match(await actual.innerText(), /Δ -30 /);
  assert.match(await actual.innerText(), /Направление изменения сохраняется/);
  assert.equal(
    await actual.locator('[data-cost-stage="initial"] dd span').innerText(),
    "-58,33",
  );
  assert.equal(
    await actual.locator('[data-cost-stage="acceptance"] dd span').innerText(),
    "+28,33",
  );
  await sibling.getByText(/Принято 60 → 60/).click();
  if (process.env.DIRECT_SCREENSHOT)
    await actual.screenshot({ path: process.env.DIRECT_SCREENSHOT });
  const adjusted = sibling.locator("[data-fixed-mix]");
  await adjusted.waitFor();
  assert.match(await adjusted.innerText(), /Сопоставимых групп · 2/);
  assert.match(await adjusted.innerText(), /100 → 86,67 .*Δ -13,33/);
  assert.match(await adjusted.innerText(), /расчётная оценка/);
  assert.match(await adjusted.innerText(), /меньше необходимого минимума/);
  assert.doesNotMatch(
    await periodResponse.text(),
    /extremes|row_tokens|objective_costs/,
  );
  assert.match(await adjusted.innerText(), /p100 · gpt-oss:20b/);
  assert.match(await adjusted.innerText(), /0,63 → 1,27/);
  assert.equal(await sibling.getByText("Среда известна · 1 / 1").count(), 2);
  assert.doesNotMatch(
    await periodResponse.text(),
    /p100-v1:|diagnostic_runtimes/,
  );
  assert.match(await sibling.innerText(), /133,33/);
  assert.doesNotMatch(
    await periodResponse.text(),
    /another-private-file|private.py|execution_env/,
  );
  const effects = adjusted.locator(".lab-cost-breakdown");
  assert.equal(await effects.count(), 2);
  for (const effect of await effects.all()) {
    await effect.getByText("Из чего складывается оценка").click();
    assert.equal(await effect.locator("dd").count(), 5);
    assert.equal(
      await effect
        .locator('[data-cost-stage="acceptance"] dd span')
        .innerText(),
      "0",
    );
  }
  assert.equal(
    await effects
      .first()
      .locator('[data-cost-stage="initial"] dd span')
      .innerText(),
    "-13,33",
  );
  assert.equal(
    await effects
      .last()
      .locator('[data-cost-stage="diagnostic"] dd span')
      .innerText(),
    "+0,63",
  );
  if (process.env.MIX_SCREENSHOT)
    await adjusted.screenshot({ path: process.env.MIX_SCREENSHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await periods.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (process.env.PERIODS_SCREENSHOT)
    await periods.screenshot({ path: process.env.PERIODS_SCREENSHOT });
  await page.setViewportSize({ width: 1440, height: 900 });
  await periods.getByRole("button", { name: "Убрать periods" }).click();
  await sibling.waitFor({ state: "detached" });
  await periods.getByLabel("Дней в периоде").selectOption("7");
  await periods.getByLabel("Сколько полных дней пропустить").selectOption("0");
  await calculate.click();
  await periods.locator('[data-period-project="demo"]').waitFor();
  assert.equal(await sibling.count(), 0);
  const purposes = page.getByRole("region", { name: "Расход по назначению" });
  const billed = purposes
    .locator('[data-purpose="PRIMARY"]')
    .filter({ hasText: "gpt-0-fixture" });
  await billed.getByText("50", { exact: true }).waitFor();
  assert.match(await billed.innerText(), /1 \/ 1/);
  await billed.locator("summary").click();
  assert.match(await billed.innerText(), /routine_implementation/);
  await billed.locator("summary").click();
  const cohorts = page.getByRole("region", {
    name: "Результаты по группам задач",
  });
  await cohorts
    .getByText("Среда неизвестна", { exact: true })
    .first()
    .waitFor();
  await cohorts
    .getByText("Модель запроса · gpt-0-fixture", { exact: true })
    .first()
    .waitFor();
  await cohorts
    .locator('[data-model-pair="OBSERVED_ONLY"]')
    .filter({ hasText: "gpt-0-fixture" })
    .first()
    .waitFor();
  const env = cohorts
    .locator("details")
    .filter({ hasText: /Среда \d+ · рабочая копия · команд 60/ })
    .first();
  await env.locator("summary").click();
  assert.match(await env.innerText(), /Лимиты · CPU 100% · RAM 512 МБ · 120 с/);
  assert.match(await env.innerText(), /Версия весов неизвестна/);
  await env.locator("summary").click();
  const cards = page.getByRole("region", { name: "Карточки проекта" });
  await cards.getByText("test-cost", { exact: true }).waitFor();
  await cards.getByText("Учтённые токены", { exact: true }).waitFor();
  assert.deepEqual(await cards.locator("dd").allTextContents(), [
    "2",
    "100",
    "2",
    "2",
    "2",
    "2",
  ]);
  if (process.env.PLUGINS_SCREENSHOT)
    await cards.screenshot({ path: process.env.PLUGINS_SCREENSHOT });
  await cards.getByText("Источник и права").click();
  await cards.getByText("attempts.read · evaluation.read").waitFor();
  await cards.getByText("Доступные показатели SDK").click();
  await cards.getByText("machine.read").waitFor();
  assert.equal(await cards.locator(".lab-plugin-port").count(), 10);
  await cards.getByText("Доступные показатели SDK").click();
  const extensions = page.getByRole("region", {
    name: "Проверенные расширения проекта",
  });
  await extensions.getByText(/test-ranking v1 · evaluation · ACTIVE/).click();
  await extensions
    .getByText(/Пробные запуски · 1 · Рабочие запуски · 1/)
    .waitFor();
  await extensions.getByText(/Оценено примеров с повторами · 4/).waitFor();
  assert.equal((await extensions.innerText()).includes("PrivateQuery"), false);
  if (process.env.EVALUATION_SCREENSHOT)
    await extensions.screenshot({ path: process.env.EVALUATION_SCREENSHOT });
  const skills = page.getByRole("region", {
    name: "Навыки и ревью",
    exact: true,
  });
  const skill = skills.getByRole("row").filter({ hasText: "test-fixture" });
  await skill.getByText("codex · bbbbbbbbbbbb").waitFor();
  assert.deepEqual(await skill.locator("td").allTextContents(), [
    "1",
    "1Контекст",
    "—",
    "1",
    "—",
  ]);
  await skills.locator("summary").click();
  await skills.getByText(/Применение инструкции моделью неизвестно/).waitFor();
  if (process.env.SKILL_SCREENSHOT)
    await skills.screenshot({ path: process.env.SKILL_SCREENSHOT });
  const ragCosts = page.getByRole("region", {
    name: "RAG и расход на результат",
  });
  await ragCosts
    .getByText("Пока нет сопоставимых групп с полными замерами.")
    .waitFor();
  await ragCosts.getByText("Что входит в сравнение RAG").click();
  await ragCosts.getByText(/Пустая выдача остаётся/).waitFor();
  const spend = page.getByRole("region", { name: "Расход исполнителей" });
  await spend.getByText("Есть пропуски").first().waitFor();
  const gpu = spend.locator("tr").filter({ hasText: "Авторазбор ошибок" });
  assert.match(await gpu.innerText(), /gpt-oss:20b/);
  assert.match(await gpu.innerText(), /Среда известна · 1 \/ 1/);
  assert.equal(await gpu.locator("strong").innerText(), "38");
  await spend.locator("strong").filter({ hasText: /^50$/ }).waitFor();
  await page.getByText("Измерено · 0 / 1").first().waitFor();
  if (process.env.LIFECYCLE_SCREENSHOT) {
    await page
      .getByRole("region", { name: "Расход на принятый результат" })
      .screenshot({ path: process.env.LIFECYCLE_SCREENSHOT });
  }
  await page.getByRole("region", { name: "Наблюдения за работой" }).waitFor();
  const logRequests = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.includes("/api/lab/demo/output/"))
      logRequests.push(r.url());
  });
  const evaluations = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/lab/demo/evaluation")
      evaluations.push(r);
  });
  await page.getByRole("button", { name: "Показать историю" }).click();
  await page
    .getByText(/Текущая ревизия/)
    .first()
    .waitFor();
  const stream = page.getByRole("region", { name: "Лента истории" });
  {
    const panel = page.getByRole("region", { name: "История и опыт проекта" });
    const older = stream.getByRole("button", { name: "Более ранние" });
    const newer = stream.getByRole("button", { name: "Более поздние" });
    const reads = [];
    const historyUrl = "**/api/lab/demo/experience*";
    let busy = true;
    let expire = false;
    await page.route(historyUrl, (route) => {
      const cursor = new URL(route.request().url()).searchParams.has("cursor");
      reads.push(cursor);
      if (busy && cursor) {
        busy = false;
        return route.fulfill({ status: 429 });
      }
      if (expire && cursor) return route.fulfill({ status: 409 });
      return route.continue();
    });
    await older.click();
    await panel.getByRole("button", { name: "Повторить" }).click();
    await page.waitForFunction(() => {
      const later = [...document.querySelectorAll(".lab-replay button")].find(
        (el) => el.textContent === "Более поздние",
      );
      return later && !later.disabled;
    });
    await panel.getByLabel("Местное время").fill("2001-01-01T10:00:00");
    await panel.getByRole("button", { name: "Свернуть", exact: true }).click();
    await stream.waitFor({ state: "detached" });
    expire = true;
    await panel.getByRole("button", { name: "Показать историю" }).click();
    await stream.waitFor();
    assert.equal(await panel.getByLabel("Местное время").inputValue(), "");
    assert.ok(await newer.isDisabled());
    assert.deepEqual(reads, [true, true, false]);
    await older.click();
    await panel
      .getByRole("alert")
      .filter({ hasText: /Срез недоступен/ })
      .waitFor();
    assert.equal(
      await panel.getByRole("button", { name: "Повторить" }).count(),
      0,
    );
    await panel.getByRole("button", { name: "К последним событиям" }).click();
    await stream.waitFor();
    assert.deepEqual(reads, [true, true, false, true, false]);
    await page.unroute(historyUrl);
  }
  {
    const event = stream
      .getByRole("button", { name: /Оценка классификатора/ })
      .first();
    await event.click();
    assert.equal(evaluations.length, 0);
    const card = stream.getByRole("region", { name: "Результат эксперимента" });
    await card.getByRole("button", { name: "Показать показатели" }).click();
    await card.getByText("F1", { exact: true }).waitFor();
    assert.equal(evaluations.length, 1);
    assert.ok(evaluations[0].headers()["x-evaluation-reference"]);
    assert.equal(evaluations[0].method(), "GET");
    assert.equal(new URL(evaluations[0].url()).search, "");
    assert.match(await card.innerText(), /Отчёт · SHA-256 · [0-9a-f]{64}/);
    assert.equal(await card.locator("tbody tr").count(), 2);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    if (process.env.EVALUATION_SCREENSHOT)
      await card.screenshot({ path: process.env.EVALUATION_SCREENSHOT });
    await page.setViewportSize({ width: 1440, height: 900 });
    await stream
      .getByRole("button", { name: /Парное сравнение моделей/ })
      .first()
      .click();
    assert.equal(await card.locator("table").count(), 0);
    await card.getByRole("button", { name: "Показать показатели" }).click();
    await card.getByText("p95, мс", { exact: true }).waitFor();
    assert.equal(evaluations.length, 2);
  }
  await stream.getByRole("button", { name: /Смена ревизии Git/ }).click();
  const copy = stream.getByRole("region", { name: "Отдельная копия" });
  await copy.getByRole("button", { name: "Проверить состав копии" }).click();
  await copy.getByText("Текстовых файлов · 4").waitFor();
  await copy.getByRole("button", { name: "Отмена" }).click();
  await copy.getByRole("button", { name: "Проверить состав копии" }).click();
  await copy.getByRole("button", { name: "Создать отдельную копию" }).click();
  await copy.getByText("Копия создана").waitFor();
  await copy.getByText(/^history-snapshots\/[0-9a-f]{64}\/tree$/).waitFor();
  if (process.env.RESTORE_SCREENSHOT)
    await stream
      .locator("article")
      .screenshot({ path: process.env.RESTORE_SCREENSHOT });
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  const older = stream.getByRole("button", { name: "Более ранние" });
  const newer = stream.getByRole("button", { name: "Более поздние" });
  // The fixture uses a real isolated integration with a deterministic adapter.
  const reply = stream.getByRole("button", { name: /Ответ адаптера получен/ });
  if (!(await reply.count())) {
    await older.click();
    await reply.first().waitFor();
  }
  // Use the fixture worker, without reading any files while playing the timeline.
  const logButton = stream.getByRole("button", { name: /Открыть журнал/ });
  const command = stream
    .getByRole("button", { name: /Команда завершена/ })
    .first();
  const test = stream
    .getByRole("button", { name: /Проверки завершены/ })
    .first();
  if (!(await command.count())) await older.click();
  await command.click();
  await logButton.waitFor();
  assert.equal(logRequests.length, 0);
  await logButton.click();
  await stream.getByText("SHA-256 совпадает", { exact: true }).waitFor();
  await test.click();
  assert.equal(await stream.locator(".task-output").count(), 0);
  await logButton.click();
  await stream.getByText("SHA-256 совпадает", { exact: true }).waitFor();
  assert.equal(logRequests.length, 2);
  assert.notEqual(logRequests[0], logRequests[1]);
  // Several independent fixture jobs can share this page. Bind the cut
  // to the selected job rather than assuming a single adapter response.
  const selectedReply = reply.first();
  const replyId = (await selectedReply.innerText()).match(
    /kimi · ([a-f0-9]{8})/,
  );
  assert(replyId);
  await selectedReply.click();
  await stream
    .locator("article")
    .getByText("Попытка 1", { exact: true })
    .waitFor();
  await stream.getByText(/Возврат из адаптера/).waitFor();
  const selected = page.waitForResponse(
    (r) => r.url().includes("/experience?cursor=") && r.status() === 200,
  );
  await stream.getByRole("button", { name: "Срез на этот момент" }).click();
  const cut = (await (await selected).json()).timeline;
  assert.equal(cut[0].event, "LAB_ADAPTER_REPLY");
  assert.equal(cut[0].task_id.slice(0, 8), replyId[1]);
  assert(
    !cut.some(
      (v) =>
        v.task_id === cut[0].task_id &&
        v.attempt === cut[0].attempt &&
        v.delivery === "RETURNED",
    ),
  );
  await stream
    .locator("article")
    .getByText("Ответ адаптера получен", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "К последним событиям" }).click();
  await stream.getByRole("button", { name: /Смена ревизии Git/ }).waitFor();
  // Each optional CPU run adds real lifecycle events before the fixed handoff.
  const handoff = stream.getByRole("button", { name: /Смена исполнителя/ });
  async function findHandoff() {
    for (let i = 0; i < 5 && !(await handoff.count()); i++) {
      assert(
        await older.isEnabled(),
        "History ended before the provider handoff",
      );
      const current = await stream.elementHandle();
      await older.click();
      await current.waitForElementState("hidden");
      await stream.locator(".lab-event-list button").first().waitFor();
    }
    await handoff.waitFor();
  }
  await findHandoff();
  await handoff.click();
  await stream.getByText("kimi → codex").waitFor();
  assert.equal(await copy.count(), 0);
  if (process.env.REPLAY_SCREENSHOT)
    await stream.screenshot({ path: process.env.REPLAY_SCREENSHOT });
  await older.click();
  await handoff.waitFor({ state: "detached" });
  await stream.getByText(/На странице/).waitFor();
  await stream
    .getByRole("button", { name: /В очереди/ })
    .first()
    .waitFor();
  await newer.click();
  await stream.getByRole("button", { name: /Смена исполнителя/ }).waitFor();
  await stream.getByRole("button", { name: "Воспроизвести страницу" }).click();
  await stream.getByText("2 / 40", { exact: true }).waitFor();
  await stream.getByRole("button", { name: "Пауза" }).click();
  await stream.getByRole("button", { name: "Следующее событие" }).click();
  await stream.getByRole("button", { name: /Смена исполнителя/ }).click();
  await stream.getByRole("button", { name: "Срез на этот момент" }).click();
  await stream.getByText("kimi → codex").waitFor();
  await page.getByLabel("Местное время").fill("2001-01-01T10:00:00");
  await page.getByRole("button", { name: "На эту дату", exact: true }).click();
  await stream.getByText("kimi → codex").waitFor();
  await page.getByRole("button", { name: "К последним событиям" }).click();
  await stream.getByRole("button", { name: /Смена ревизии Git/ }).waitFor();
  await findHandoff();
  if (process.env.LAB_TEST_RUNTIME) {
    await visit("Лаборатория моделей");
    await page
      .getByRole("region", { name: "Локальные учителя" })
      .getByText("matrix v1")
      .waitFor();
    await choose("Версия датасета", "z-logits0");
    const start = page.getByRole("button", {
      name: "Запустить обучение",
      exact: true,
    });
    const temperature = page.getByLabel("Температура логитов", { exact: true });
    await page.getByLabel("Эпохи", { exact: true }).fill("1");
    assert(await start.isDisabled());
    await temperature.fill("11");
    assert(await start.isDisabled());
    await temperature.fill("2");
    await start.click();
    await confirm
      .getByRole("heading", {
        name: /Учитель matrix v1.*Полные логиты.*T 2.*SHA-256/,
      })
      .waitFor();
    const sentKD = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/lab/demo") && r.request().method() === "POST",
    );
    await confirm
      .getByRole("button", { name: "Подтвердить", exact: true })
      .click();
    const responseKD = await sentKD;
    assert.equal(responseKD.status(), 200);
    const kdBody = responseKD.request().postDataJSON();
    assert.equal(kdBody.method, "distillation");
    assert.equal(kdBody.adapter.distillation.temperature, 2);
    assert.equal(kdBody.adapter.distillation.teacher.id, "matrix");
    const kdJob = page.locator(
      "[data-job='" + (await responseKD.json()).id + "']",
    );
    await kdJob
      .getByText("COMPLETED", { exact: true })
      .waitFor({ timeout: 65000 });
    assert.equal(await models.getByText(/Активация отключена/).count(), 3);
    console.log(
      "Pinned teacher, explicit temperature and CPU distillation passed",
    );
    await visit("Эффективность");
    await extensions.getByText(/test-ranking v1 · evaluation · ACTIVE/).click();
  }
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await page
    .getByRole("heading", { name: "Efficiency", exact: true })
    .waitFor();
  await page
    .getByRole("region", { name: "Training and evaluation costs" })
    .waitFor();
  await page
    .getByRole("region", { name: "Project cards" })
    .getByText("Observed tokens", { exact: true })
    .waitFor();
  await page
    .getByRole("region", { name: "Usage by purpose", exact: true })
    .locator('[data-purpose="PRIMARY"]')
    .filter({ hasText: "gpt-0-fixture" })
    .getByText("Primary jobs", { exact: true })
    .waitFor();
  await page
    .getByRole("region", { name: "Skills and review", exact: true })
    .getByText("test-fixture")
    .waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );

  await page
    .getByRole("region", { name: "Reviewed project extensions" })
    .getByText(/Cases scored including repeats · 4/)
    .waitFor();
  assert.equal(await page.locator("[data-review-python]").count(), 0);
  await choose("Project", "risk-check");
  const riskEN = page.getByRole("region", {
    name: "Review signals",
    exact: true,
  });
  const toggle = riskEN
    .locator("summary")
    .filter({ hasText: "Check callers of changed public declarations" });
  if (!(await riskEN.locator("[data-review-python]").isVisible()))
    await toggle.click();
  await riskEN.getByText("Changed 1 · removed 0", { exact: true }).waitFor();
  await riskEN
    .locator("[data-review-calls]")
    .getByText("New signature rejects 1 of 1 calls", { exact: true })
    .waitFor();
  await riskEN.getByText("Check arguments", { exact: true }).waitFor();
  await page.getByText("Manual retries · 1", { exact: true }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.getByRole("button", { name: "RU", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const risk = page.getByRole("region", {
    name: "Риски перед ревью",
    exact: true,
  });
  if (!(await risk.locator("[data-review-python]").isVisible()))
    await risk
      .getByText(/Проверьте вызовы изменённых публичных объявлений/)
      .click();
  const retryTable = page.getByRole("region", { name: "Расход исполнителей" });
  const retried = retryTable
    .locator("tr")
    .filter({ hasText: "Ручные повторы · 1" });
  assert.match(await retried.innerText(), /1 \/ 1/);
  assert.equal(await retried.locator("strong").innerText(), "100");
  await ragCosts.getByText(/Ручные повторы 1/).waitFor();
  if (process.env.RETRY_SCREENSHOT)
    await page
      .getByRole("region", { name: "Расход на принятый результат" })
      .screenshot({ path: process.env.RETRY_SCREENSHOT });
  const evidence = risk.locator("[data-review-python]");
  await evidence.getByText("Изменено 1 · удалено 0", { exact: true }).waitFor();
  await evidence
    .getByText("Добавлено 1 · удалено 0", { exact: true })
    .waitFor();
  const boundCalls = risk.locator("[data-review-calls]");
  await boundCalls
    .getByText("Вызовы с несовместимыми аргументами — 1 из 1", { exact: true })
    .waitFor();
  await boundCalls
    .getByText("Файлы с вызовами — 1 из 2 · без вывода — 0", { exact: true })
    .waitFor();
  assert(!/app\.py|import math|add\(|unit/.test(await risk.innerText()));
  if (process.env.RISK_SCREENSHOT)
    await risk.screenshot({ path: process.env.RISK_SCREENSHOT });
  await choose("Project", "periods");
  await evidence.waitFor({ state: "detached" });
  await boundCalls.waitFor({ state: "detached" });

  const routeComparison = page.locator("[data-route-comparison]");
  await routeComparison
    .locator(":scope > summary")
    .filter({ hasText: "Расхождения 0 / 1" })
    .click();
  assert.match(await routeComparison.innerText(), /Учтены сбой или замечание/);
  assert.match(
    await routeComparison.innerText(),
    /Оценено · 1 \/ 1 · Принято 1/,
  );
  assert.doesNotMatch(await routeComparison.innerText(), /private|fixture/);
  const priorSize = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await routeComparison.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1,
    ),
  );
  if (process.env.ROUTE_SCREENSHOT)
    await routeComparison.screenshot({ path: process.env.ROUTE_SCREENSHOT });
  await page.setViewportSize(priorSize);
  await routeComparison.locator(":scope > summary").click();
  const previews = [];
  const adrLogs = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.includes("/lab/periods/output/"))
      adrLogs.push(r);
  });
  const comparisonsADR = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.endsWith("/decision-comparison"))
      comparisonsADR.push(r);
  });
  page.on("request", (r) => {
    if (new URL(r.url()).searchParams.has("decision_profile"))
      previews.push(r.url());
  });
  await page.getByRole("button", { name: "Показать историю" }).click();
  {
    const docs = page.getByRole("region", { name: "Архитектурные решения" });
    await docs.getByText("docs/adr/003.md").waitFor();
    assert.equal(previews.length, 0);
    await docs.getByRole("button", { name: "Обоснование · L2–3" }).click();
    await docs
      .locator("pre")
      .getByText(/window.adrInjected/)
      .waitFor();
    assert.equal(await docs.locator("script").count(), 0);
    assert.equal(await page.evaluate(() => window.adrInjected), undefined);
    assert.doesNotMatch(await docs.innerText(), /Alternative body/);
    await docs.getByRole("button", { name: "Альтернативы · L4–5" }).click();
    await docs
      .locator("pre")
      .getByText(/Alternative body/)
      .waitFor();
    assert.equal(previews.length, 1);
    assert.match(
      await docs.locator("button.accent[aria-pressed=true]").innerText(),
      /Альтернативы/,
    );
    assert.doesNotMatch(await docs.innerText(), /adrInjected/);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    assert.equal(comparisonsADR.length, 0);
    await docs
      .getByRole("button", { name: "Сравнить с предыдущим профилем" })
      .click();
    const diff = docs.getByRole("region", { name: "Сравнение документа" });
    await diff.getByText("Изменён", { exact: true }).waitFor();
    await diff.getByText("Без изменений", { exact: true }).waitFor();
    assert.match(await diff.innerText(), /v2 · [a-f0-9]{8} → v3 · [a-f0-9]{8}/);
    assert.equal(comparisonsADR.length, 1);
    assert.equal(new URL(comparisonsADR[0].url()).search, "");
    assert.ok(comparisonsADR[0].headers()["x-decision-reference"]);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      true,
    );
    const proof = diff.getByRole("region", { name: "Проверка изменения v3" });
    assert.equal(adrLogs.length, 0);
    await diff.getByText("v2 · Нет подтверждённой связи с ревью").waitFor();
    assert.match(await proof.innerText(), /Ревью #\d+ · codex/);
    await proof.getByRole("button", { name: /Открыть журнал/ }).click();
    await proof.getByText("SHA-256 совпадает").waitFor();
    assert.equal(adrLogs.length, 1);
    assert.ok(adrLogs[0].headers()["x-output-reference"]);
    assert.equal(new URL(adrLogs[0].url()).searchParams.has("ref"), false);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await proof.getByRole("button", { name: /Скрыть журнал/ }).click();
    if (process.env.DECISION_SCREENSHOT)
      await docs.screenshot({ path: process.env.DECISION_SCREENSHOT });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  {
    // The test provider completed this assignment before the project rename.
    const history = page.getByRole("region", { name: "Лента истории" });
    await history
      .getByRole("button", { name: /Назначен исполнитель/ })
      .filter({ hasText: /kimi/i })
      .first()
      .click();
    const details = history.locator("article.lab-record");
    await details.getByText("PROVIDER_ASSIGNED", { exact: true }).waitFor();
    assert.match(await details.innerText(), /Попытка 1/);
    assert.match(await details.innerText(), /Профиль v2/);
    assert.match(await details.innerText(), /kimi/i);
    assert.equal(adrLogs.length, 1);
    if (process.env.ASSIGNMENT_SCREENSHOT)
      await details.screenshot({ path: process.env.ASSIGNMENT_SCREENSHOT });
  }
  const pinned = page.getByRole("region", { name: "Архитектурные решения" });
  await pinned.getByRole("button", { name: "Закрепить для сравнения" }).click();
  const ledger = page.getByRole("region", { name: "Лента истории" });
  await ledger
    .getByRole("button", { name: /Профиль обновлён/ })
    .first()
    .click();
  await ledger.getByRole("button", { name: "Срез на этот момент" }).click();
  await pinned.getByRole("button", { name: "Сравнить с v3" }).click();
  const compared = pinned.getByRole("region", { name: "Сравнение документа" });
  await compared.getByText("Удалён", { exact: true }).waitFor();
  assert.match(
    await compared.innerText(),
    /v1 · [a-f0-9]{8} → v3 · [a-f0-9]{8}/,
  );
  assert.doesNotMatch(
    await pinned.innerText(),
    /private former paragraph|earlier sample|Alternative body/,
  );
  await compared
    .getByRole("region", { name: "Проверка изменения v3" })
    .waitFor();
  assert.equal(adrLogs.length, 1);
  assert.equal(comparisonsADR.length, 2);
  assert.ok(comparisonsADR[1].headers()["x-decision-baseline"]);
  // Delay consumption of an already delivered response. Aborting fetch
  // alone cannot retract a body the previous tab has already decoded.
  async function delayHistory(path) {
    await page.evaluate((path) => {
      window.historyBodyReleased = false;
      window.releaseOldHistory = undefined;
      const original = Response.prototype.json;
      Response.prototype.json = async function (...args) {
        const body = await original.apply(this, args);
        if (new URL(this.url, location.href).pathname === path) {
          Response.prototype.json = original;
          await new Promise((resolve) => {
            window.releaseOldHistory = resolve;
          });
          window.historyBodyReleased = true;
        }
        return body;
      };
    }, path);
  }
  async function releaseHistory() {
    await page.evaluate(() => window.releaseOldHistory());
    await page.waitForFunction(() => window.historyBodyReleased);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
  }
  await delayHistory("/api/lab/periods/experience");
  await page.getByRole("button", { name: "К последним событиям" }).click();
  await page.waitForFunction(
    () => typeof window.releaseOldHistory === "function",
  );
  await choose("Project", "demo");
  await page
    .getByRole("region", { name: "Карточки проекта" })
    .getByText("test-cost", { exact: true })
    .waitFor();
  assert.equal(
    await page.getByRole("region", { name: "Архитектурные решения" }).count(),
    0,
  );
  assert.equal(previews.length, 1);
  await page.getByRole("button", { name: "Показать историю" }).click();
  await stream.waitFor();
  const activeRows = await stream.locator(".lab-event-list").innerText();
  assert.ok(activeRows.length);
  await releaseHistory();
  assert.equal(await stream.locator(".lab-event-list").innerText(), activeRows);
  assert.equal(await pinned.count(), 0);
  // Same endpoint and project. Only the workspace tab identity changes.
  await delayHistory("/api/lab/demo/experience");
  const timeField = page.getByLabel("Местное время");
  await timeField.fill("2001-01-01T10:00:00");
  await stream.getByRole("button", { name: "Более ранние" }).click();
  await page.waitForFunction(
    () => typeof window.releaseOldHistory === "function",
  );
  await duplicate.click();
  const openHistory = page.getByRole("button", { name: "Показать историю" });
  await openHistory.click();
  await stream.waitFor();
  assert.equal(await timeField.inputValue(), "");
  assert.ok(
    await stream.getByRole("button", { name: "Более поздние" }).isDisabled(),
  );
  await releaseHistory();
  assert.equal(await stream.locator(".lab-event-list").innerText(), activeRows);
  await closeTab.click();
  await openHistory.click();
  await stream.waitFor();
  assert.equal(await timeField.inputValue(), "");
  assert.equal(await stream.locator(".lab-event-list").innerText(), activeRows);
  // Denial of the surrounding report closes the project history as well.
  await page.route(full, (route) => route.fulfill({ status: 403 }));
  await page.getByRole("button", { name: "Обновить лабораторию" }).click();
  await stream.waitFor({ state: "detached" });
  await page.unroute(full);
  const reader = await browser.newContext();
  try {
    assert.equal(
      (await reader.request.get(base + "/api/lab/demo")).status(),
      401,
    );
  } finally {
    await reader.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Lab navigation, provenance, confirmed real CPU job, checkpoint chart, model registry, efficiency, chronological replay, isolated history restore, reviewed SDK module, mobile and access passed",
  );
} finally {
  await browser.close();
}

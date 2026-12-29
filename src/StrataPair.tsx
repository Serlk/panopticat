import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";

import { StrataSeries, summary, type Recent, type Plan } from "./StrataSeries";

type Case = {
  id: string;
  query: string;
  expected: {
    answers: string[];
    required: { path: string; line: number }[];
    no_answer: boolean;
  };
};
type Series = {
  project: string;
  protocol: string;
  revision: string;
  series: string;
  paths: string[];
  cases: Case[];
};
type Sample = {
  outcome: string;
  ms: number;
  posts: number;
  budget_peak: number;
  input_tokens?: number;
  output_tokens?: number;
  reasoning_tokens: number | null;
};
type Result = {
  position: number;
  cached: boolean;
  retrieval: string;
  arms: Partial<Record<"none" | "high", Sample[]>>;
};

function shape(value: unknown, keys: string) {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).sort().join(" ") === keys
  );
}
function request(series: Series, position: number) {
  const { cases, ...meta } = series;
  return {
    ...meta,
    ...cases[position],
    position,
    confirmed: true,
    independent_rights: true,
  };
}
// Preflight the complete file before consuming a question. Authority, eligibility
// and evidence checks always run again on the service for each pair.
function parse(text: string, project: string): Series {
  const x: Series = JSON.parse(text);
  const id = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;
  if (
    !shape(x, "cases paths project protocol revision series") ||
    x.project !== project ||
    x.protocol !== "grounded-pair-v1" ||
    typeof x.series !== "string" ||
    !/^[a-f0-9]{32}$/.test(x.series) ||
    typeof x.revision !== "string" ||
    !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x.revision) ||
    !Array.isArray(x.paths) ||
    !x.paths.length ||
    x.paths.length > 4 ||
    new Set(x.paths).size !== x.paths.length ||
    x.paths.some(
      (p) =>
        typeof p !== "string" ||
        p.length > 220 ||
        /[\\\x00-\x1f]/.test(p) ||
        p.split("/").some((part) => !part || part === "." || part === ".."),
    ) ||
    !Array.isArray(x.cases) ||
    !x.cases.length ||
    x.cases.length > 50
  )
    throw Error();
  const ids = new Set<string>(),
    queries = new Set<string>();
  x.cases.forEach((c, i) => {
    if (
      !shape(c, "expected id query") ||
      typeof c.id !== "string" ||
      !id.test(c.id) ||
      ids.has(c.id) ||
      typeof c.query !== "string" ||
      !c.query.trim() ||
      c.query.length > 320 ||
      !shape(c.expected, "answers no_answer required")
    )
      throw Error();
    const q = c.query
      .normalize("NFKC")
      .toLowerCase()
      .trim()
      .replace(/\s+/g, " ");
    const { answers, required, no_answer } = c.expected;
    if (
      queries.has(q) ||
      !Array.isArray(answers) ||
      !Array.isArray(required) ||
      answers.length > 5 ||
      required.length > 3 ||
      no_answer !== !answers.length ||
      no_answer !== !required.length ||
      answers.some(
        (a) =>
          typeof a !== "string" ||
          !a.trim() ||
          a.trim() !== a ||
          a.length > 420,
      ) ||
      required.some(
        (r) =>
          !shape(r, "line path") ||
          !x.paths.includes(r.path) ||
          !Number.isInteger(r.line) ||
          r.line < 1 ||
          r.line > 1048576,
      ) ||
      new TextEncoder().encode(JSON.stringify(request(x, i))).length > 8192
    )
      throw Error();
    ids.add(c.id);
    queries.add(q);
  });
  return x;
}

function Report({ rows, t, cases }: { rows: Result[]; t: T; cases: Case[] }) {
  const count = (status: string) =>
    rows.filter((r) => r.retrieval === status).length;
  return (
    <>
      <p>
        {t("Ответы модели", "Model pairs")} · {count("EVIDENCE")} ·{" "}
        {t("Пропуски поиска", "Retrieval misses")} · {count("RETRIEVAL_MISS")} ·{" "}
        {t("Контроли без фрагментов", "Empty controls")} ·{" "}
        {count("NO_EVIDENCE_CONTROL")} · {t("Из истории", "Replayed")} ·{" "}
        {rows.filter((r) => r.cached).length}
      </p>
      {(["none", "high"] as const).map((mode) => {
        const groups = rows.flatMap((r) =>
          r.arms[mode] ? [r.arms[mode]!] : [],
        );
        if (!groups.length) return null;
        const calls = groups.flat();
        const correct = (i: number) =>
          groups.filter((g) =>
            ["EXACT", "CORRECT_REFUSAL"].includes(g.at(i)!.outcome),
          ).length;
        const seconds =
          calls.reduce((sum, c) => sum + c.ms, 0) / groups.length / 1000;
        const tokens = (
          key: "input_tokens" | "output_tokens" | "reasoning_tokens",
        ) =>
          calls.every((c) => c[key] != null)
            ? calls.reduce((sum, c) => sum + c[key]!, 0)
            : "—";
        const failures = groups.map((g) => g.at(-1)!.outcome);
        const firsts = groups.map((g) => g[0].outcome);
        const counts = (values: string[]) =>
          [...new Set(values)]
            .map((k) => k + " × " + values.filter((x) => x === k).length)
            .join(" · ");
        return (
          <div key={mode} className="card pad">
            <strong>
              {mode} · {t("С первой попытки", "First pass")} {correct(0)}/
              {groups.length} · {t("Итог", "Final")} {correct(-1)}/
              {groups.length}
            </strong>
            <p>
              {t("Среднее время с повторами", "Mean including retries")}{" "}
              {seconds.toFixed(2)} s · {calls.reduce((n, c) => n + c.posts, 0)}{" "}
              POST ·{" "}
              {t(
                "Токены вход / выход / из них рассуждение",
                "Tokens in / out / reasoning subset",
              )}{" "}
              {tokens("input_tokens")} / {tokens("output_tokens")} /{" "}
              {tokens("reasoning_tokens")}
            </p>
            <small>
              {t("Первая попытка", "First pass")} · {counts(firsts)}
              <br />
              {t("Итог", "Final")} · {counts(failures)}
            </small>
          </div>
        );
      })}
      <details>
        <summary>{t("Результаты по вопросам", "Results by case")}</summary>
        <ol>
          {rows.map((r) => (
            <li key={cases[r.position].id} value={r.position + 1}>
              <b>{cases[r.position].id}</b> · {r.retrieval}{" "}
              {r.cached && t("из истории", "from history")}
              {(["none", "high"] as const).map(
                (mode) =>
                  r.arms[mode] && (
                    <p key={mode}>
                      {mode} ·{" "}
                      {r.arms[mode]!.map(
                        (c) =>
                          c.outcome +
                          " (" +
                          c.ms.toFixed(1) +
                          " ms, " +
                          c.budget_peak +
                          " / 27648 B)",
                      ).join(" → ")}
                    </p>
                  ),
              )}
            </li>
          ))}
        </ol>
      </details>
      <small>
        {t(
          "Верный отказ на контроле засчитывается. Точное совпадение проверяет текст и ссылки, смысл оценивается отдельно.",
          "Correct refusals count. Exact matching checks text and citations. Meaning requires separate review.",
        )}
      </small>
    </>
  );
}

export function StrataPair({
  project,
  history,
  csrf,
  t,
}: {
  project: string;
  history?: Recent[];
  csrf: string;
  t: T;
}) {
  const [series, setSeries] = useState<Series>();
  const [plan, setPlan] = useState<Plan>();
  const [prepared, setPrepared] = useState(0);
  const registering = Array.isArray(history) && !plan;
  const [confirmed, confirm] = useState(false);
  const [rows, setRows] = useState<Result[]>([]);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      generation.current++;
      active.current?.abort();
    },
    [],
  );
  async function load(file?: File) {
    const seq = ++generation.current;
    confirm(false);
    setSeries(undefined);
    setPlan(undefined);
    setPrepared(0);
    setRows([]);
    setNotice("");
    if (!file) return;
    try {
      if (file.size > 256 * 1024) throw Error();
      const next = parse(await file.text(), project);
      if (seq === generation.current) setSeries(next);
    } catch {
      if (seq === generation.current)
        setNotice(
          t(
            "Проверьте проект, формат и размер файла.",
            "Check project, format and file size.",
          ),
        );
    }
  }
  async function start() {
    if (!series || active.current || !confirmed) return;
    const c = new AbortController();
    active.current = c;
    setRunning(true);
    setNotice("");
    confirm(false);
    const results: Result[] = [];
    setRows([]);
    const count = series.cases.length;
    try {
      if (registering) {
        let draft: string | undefined;
        setPrepared(0);
        for (let i = 0; i < count; i++) {
          c.signal.throwIfAborted();
          const reply: Partial<Plan> & { draft?: string } = await api(
            "lab/" + encodeURIComponent(project) + "/strata-prepare/" + count,
            request(series, i),
            csrf,
            c.signal,
            draft ? { "X-Strata-Draft": draft } : undefined,
          );
          c.signal.throwIfAborted();
          if (i === count - 1) {
            if (
              !reply.key ||
              !reply.digest ||
              !/^[a-f0-9]{32}$/.test(reply.key) ||
              !/^[a-f0-9]{64}$/.test(reply.digest)
            )
              throw Error();
            setPlan({ key: reply.key, digest: reply.digest });
          } else {
            draft = reply.draft;
            if (!draft || !/^[a-f0-9]{32}$/.test(draft)) throw Error();
          }
          setPrepared(i + 1);
        }
        return;
      }
      const previous = plan
        ? await summary(project, plan.key, c.signal)
        : undefined;
      if (
        previous &&
        (previous.digest !== plan?.digest ||
          previous.total !== count ||
          previous.invalid)
      )
        throw Error();
      if (previous && (previous.started || previous.interrupted)) {
        setNotice(
          t(
            "Пропускаем уже начатые пары без результата. Они останутся в отчёте.",
            "Skipping consumed pairs without a result. They remain in the report.",
          ),
        );
      }
      for (let i = 0; i < series.cases.length; i++) {
        if (
          previous &&
          ["started", "interrupted"].includes(previous.positions[i])
        )
          continue;
        c.signal.throwIfAborted();
        const row = await api<Result>(
          "lab/" + encodeURIComponent(project) + "/strata-pair",
          request(series, i),
          csrf,
          c.signal,
          plan ? { "X-Strata-Plan": plan.digest } : undefined,
        );
        c.signal.throwIfAborted();
        results.push({ ...row, position: i });
        setRows([...results]);
      }
    } catch {
      setNotice(
        c.signal.aborted
          ? t(
              "Остановлено. Уже отправленный запрос может завершиться.",
              "Stopped. An in-flight request may finish.",
            )
          : registering
            ? t(
                "Выборка не подтверждена. Проверьте ревизию, права и историю вопросов. При обрыве связи откройте отчёты.",
                "Registration unconfirmed. Check revision, permissions and question history. Check reports after disconnects.",
              )
            : t(
                "Серия остановлена. Проверьте доступ, ревизию, занятость узла и историю вопросов. Прерванную пару повторить нельзя.",
                "Stopped. Check access, revision, node and question history. An interrupted pair cannot be repeated.",
              ),
      );
    } finally {
      active.current = null;
      setRunning(false);
    }
  }
  return (
    <details className="card pad lab-panel" data-strata-pair="">
      <summary>
        {t("Сравнение ответов Strata", "Compare Strata responses")} · none /
        high
      </summary>
      <p>
        {t(
          "Локальная проверка Qwen4 Compact · compact-32. Вопрос и выбранные фрагменты будут отправлены на Strata GPU. Эталоны остаются у службы Panopticat. Переключения режима и обучения нет.",
          "Local Qwen4 Compact · compact-32 evaluation. Questions and selected excerpts go to Strata GPU. References stay with Panopticat. No mode change or training.",
        )}
      </p>
      <label>
        {t("Серия JSON, 1–50 вопросов", "JSON series, 1–50 questions")}{" "}
        <input
          type="file"
          accept=".json,application/json"
          disabled={running}
          onChange={(ev) => {
            const f = ev.target.files?.[0];
            ev.target.value = "";
            void load(f);
          }}
        />
      </label>
      {series && (
        <>
          <p>
            {project} · {series.revision.slice(0, 12)} ·{" "}
            {registering ? prepared : rows.length} / {series.cases.length} ·{" "}
            {t("до", "up to")} {4 * series.cases.length} POST
          </p>
          <details>
            <summary>
              {t("Проверить файлы и вопросы", "Inspect files and questions")}
            </summary>
            <ul>
              {series.paths.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <ol>
              {series.cases.map((c) => (
                <li key={c.id}>{c.query}</li>
              ))}
            </ol>
          </details>
          {registering && (
            <p>
              {t(
                "Сначала закрепите все вопросы и эталоны. Это зарезервирует их для одной серии без вызова модели. Запуск подтверждается отдельно.",
                "Register all questions and references first. This reserves them for one series without calling the model. Confirm execution separately.",
              )}
            </p>
          )}
          {plan && (
            <p>
              {t("Выборка закреплена", "Registered series")} ·{" "}
              {plan.key.slice(0, 12)}
            </p>
          )}
          <div className="row wrap">
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                disabled={running}
                onChange={(ev) => confirm(ev.target.checked)}
              />
              {t(
                "Выборка независима. Подтверждаю права на данные и передачу выбранных фрагментов на Strata GPU.",
                "Independent set. I confirm data rights and permission to send selected excerpts to Strata GPU.",
              )}
            </label>
            {running ? (
              <button onClick={() => active.current?.abort()}>
                {t("Остановить", "Stop")}
              </button>
            ) : (
              <button disabled={!confirmed} onClick={start}>
                {registering
                  ? t("Закрепить выборку", "Register series")
                  : t("Сравнить режимы", "Compare modes")}
              </button>
            )}
          </div>
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
      {history && !running && (
        <StrataSeries
          key={plan?.key ?? "history"}
          history={history}
          plan={plan}
          project={project}
          t={t}
        />
      )}
      {series && !!rows.length && (
        <Report rows={rows} cases={series.cases} t={t} />
      )}
    </details>
  );
}

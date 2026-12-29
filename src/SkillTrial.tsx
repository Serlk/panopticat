import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";
import type { SkillCounts } from "./labModel";

type Arm = {
  target?: { tp: number; fp: number; fn: number; tn: number };
  mandatory_retained: number;
  additional: number;
  expected: number;
  correct: number;
  irrelevant: number;
  exact: number;
  exact_95: [number, number];
  precision: number | null;
  recall: number;
  false_controls: number;
  missed_shortlist: number | null;
  proposed_bytes: number;
  additional_bytes: number;
  scoring_ms: number;
  positive_root_metrics: { mrr: number; ndcg_at_k: number };
  reference?: string;
  paired?: { gains: number; losses: number; ties: number };
};
type Trial = {
  status:
    | "READY"
    | "RECORDED"
    | "HISTORICAL"
    | "STALE_METHOD"
    | "EXPOSED"
    | "INTERRUPTED";
  receipt: string;
  revision: string;
  catalog: string;
  methodology: string;
  profile: string;
  space: string | null;
  cases: number;
  controls: number;
  agent: string;
  category: string;
  k: number;
  npu: boolean;
  created: number;
  stale_source?: boolean;
  can_compare?: boolean;
  shadow?: {
    source: string;
    report: string;
    version: string;
    skill_bytes_delta: number;
  };
  metrics?: {
    proposal?: { no_terms: number; false_controls: number };
    finding?: {
      status: "REVIEW_CANDIDATE" | "REGRESSION" | "INCONCLUSIVE";
      bytes_delta: number;
    };
    arms: Record<string, Arm>;
    batch_ms: number | null;
    batch_inputs: number;
    eligible_rows?: number;
    strategy?: string;
  };
};

function parse(text: string) {
  const rows = text
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      const [key, labels, ...rest] = line.split("|");
      const family = key.trim(),
        query = rest.join("|").trim();
      const expected =
        labels?.trim() === "-"
          ? []
          : (labels ?? "").split(",").map((x) => x.trim());
      return { family, query, expected };
    });
  const positives = rows.filter((r) => r.expected.length).length;
  return positives >= 2 &&
    rows.length - positives >= 2 &&
    rows.length <= 20 &&
    new Set(rows.map((r) => r.family.toLowerCase())).size === rows.length &&
    new Set(
      rows.map((r) =>
        r.query.normalize("NFKC").toLowerCase().replace(/\s+/g, " "),
      ),
    ).size === rows.length &&
    rows.every(
      (r) =>
        /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/.test(r.family) &&
        r.query.length > 0 &&
        r.query.length <= 240 &&
        r.expected.length <= 8 &&
        new Set(r.expected).size === r.expected.length &&
        r.expected.every((v) => /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,62}$/.test(v)),
    )
    ? rows
    : null;
}

type Observations =
  | { status: "OVER_LIMIT" }
  | {
      status: "OBSERVED";
      at: number;
      catalog: "lexical" | "description";
      eligible: number;
      unknown: number;
      review_checks: number;
      release?: {
        version?: number;
        status: "ACTIVE" | "UNVERIFIED" | "ROLLED_BACK" | "HISTORICAL";
      };
      review?:
        "NOT_SUBMITTED" | "PENDING" | "ENDORSED" | "DECLINED" | "UNVERIFIED";
      limited: number;
      arms: Record<"lexical" | "description", SkillCounts>;
    };

function Followup({
  trial,
  pid,
  csrf,
  t,
}: {
  trial: Trial;
  pid: string;
  csrf: string;
  t: T;
}) {
  const [data, setData] = useState<Observations>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const arms = trial.metrics?.arms;
  if (!arms?.lexical?.target || !arms.description?.target) return null;
  async function load() {
    if (pending.current) return;
    const c = new AbortController();
    pending.current = c;
    setBusy(true);
    setError(false);
    setData(undefined);
    try {
      const result = await api<{
        project: string;
        receipt: string;
        observations: Observations;
      }>(
        "semantic/" + encodeURIComponent(pid) + "/skill-trial",
        { action: "evidence", receipt: trial.receipt },
        csrf,
        c.signal,
      );
      if (
        result.project !== pid ||
        result.receipt !== trial.receipt ||
        !result.observations
      )
        throw new Error();
      if (!c.signal.aborted) setData(result.observations);
    } catch {
      if (!c.signal.aborted) setError(true);
    } finally {
      if (!c.signal.aborted) setBusy(false);
      pending.current = null;
    }
  }
  const live = data?.status === "OBSERVED" ? data : undefined;
  const review = live?.review;
  const labels = {
    NOT_SUBMITTED: t("Пакет ещё не подготовлен", "No review packet yet"),
    PENDING: t("Ожидается подпись рецензента", "Awaiting reviewer signature"),
    ENDORSED: t(
      "Рецензент поддержал описание",
      "Reviewer endorsed the description",
    ),
    DECLINED: t(
      "Рецензент отклонил описание",
      "Reviewer declined the description",
    ),
    UNVERIFIED: t("Решение не подтверждено", "Unverified decision"),
  };
  const title = t("Проверка конкретного навыка", "Individual skill check");
  return (
    <section className="skill-followup" aria-label={title}>
      <strong>{title}</strong>
      <small>
        {t(
          "Учитываются и зависимости. Ниже сравниваются целые наборы.",
          "Includes prerequisites. The full bundle comparison follows below.",
        )}
      </small>
      <div className="skill-pair">
        {(["lexical", "description"] as const).map((arm) => {
          const target = arms[arm].target!;
          const obs = live?.arms[arm];
          return (
            <div key={arm}>
              <b>
                {arm === "lexical"
                  ? t("Исходное описание", "Original description")
                  : t("Пробное описание", "Candidate description")}
              </b>
              <span>
                {t("Нужный навык выбран", "Required by labels and found")} ·{" "}
                {target.tp + target.fn
                  ? target.tp + " / " + (target.tp + target.fn)
                  : t("нет примеров", "no examples")}
              </span>
              <span>
                {t("Лишний выбор", "Unwanted selection")} · {target.fp} /{" "}
                {target.fp + target.tn}
              </span>
              {obs && (
                <div className="skill-readings">
                  <strong>
                    {t("По журналу", "Worker records")}
                    {live?.catalog === arm
                      ? " · " + t("на диске", "on disk")
                      : ""}
                  </strong>
                  {obs.assigned ? (
                    <>
                      <span>
                        {t("Назначения", "Assignments")} {obs.assigned} ·{" "}
                        {t("подготовка", "prepared")} {obs.prepared} ·{" "}
                        {t("чтение", "reads")} {obs.read}
                      </span>
                      <span>
                        {t("Интеграции", "Integrations")} {obs.integrated} ·{" "}
                        {t("анализ без замечаний", "clear reports")}{" "}
                        {obs.positive} · {t("с замечаниями", "issues")}{" "}
                        {obs.issues}
                      </span>
                    </>
                  ) : (
                    <span>
                      {t(
                        "Нет подтверждённых назначений этой версии.",
                        "No confirmed assignments for this version.",
                      )}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {trial.can_compare && trial.status === "RECORDED" && (
        <button type="button" disabled={busy} onClick={() => void load()}>
          {busy
            ? t("Сверяю…", "Checking…")
            : live
              ? t("Обновить наблюдения", "Refresh observations")
              : t("Сверить с рабочими задачами", "Check worker history")}
        </button>
      )}
      {error && (
        <small role="alert">
          {t(
            "Сверка недоступна. Проверьте проект, права, каталог навыков и квитанцию.",
            "Comparison unavailable. Check project access, skill catalog and receipt.",
          )}
        </small>
      )}
      {data?.status === "OVER_LIMIT" && (
        <small role="status">
          {t(
            "История превышает лимит проверки. Частичные данные скрыты.",
            "History exceeds the scan budget. Partial results are hidden.",
          )}
        </small>
      )}
      {live && (
        <>
          <small>
            {t(
              "Попытки с той же базовой ревизией",
              "Attempts at trial revision",
            )}{" "}
            {live.eligible} · {t("без версии", "unknown version")}{" "}
            {live.unknown} ·{" "}
            {new Date(live.at * 1000).toLocaleString(t("ru-RU", "en-US"))}
          </small>
          {review && trial.metrics?.finding?.status === "REVIEW_CANDIDATE" && (
            <div className="skill-signal">
              <strong>
                {t("Независимое ревью", "Independent review")} ·{" "}
                {labels[review]}
              </strong>
              <small>
                {review === "NOT_SUBMITTED"
                  ? t(
                      "Владелец может подготовить пакет через skill-review prepare. Квитанция находится в разделе «Версии и квитанция».",
                      "The owner can create a packet with skill-review prepare. See Versions and receipt for the receipt.",
                    )
                  : review === "UNVERIFIED"
                    ? t(
                        "Проверьте ревизию, версию службы, ключ и журнал решений.",
                        "Check the revision, service version, key and decision history.",
                      )
                    : t(
                        "Подпись относится только к сравнению описаний. Каталог и права не меняются.",
                        "The signature covers only this description comparison. Catalog and permissions remain unchanged.",
                      )}
              </small>
            </div>
          )}
          {live.release && (
            <div className="skill-signal">
              <strong>
                {
                  {
                    ACTIVE: t("Описание активно", "Description active"),
                    UNVERIFIED: t(
                      "Версия не подтверждена",
                      "Version unverified",
                    ),
                    ROLLED_BACK: t(
                      "Описание отозвано",
                      "Description withdrawn",
                    ),
                    HISTORICAL: t("Архивная версия", "Historical version"),
                  }[live.release.status]
                }
                {live.release.version ? " · v" + live.release.version : ""}
              </strong>
              <small>
                {live.release.status === "ACTIVE"
                  ? t(
                      "Только для этого проекта, агента и категории. Исходный SKILL.md не изменён.",
                      "Only for this project, agent and category. The original SKILL.md is unchanged.",
                    )
                  : t(
                      "Для новых задач используется исходный каталог.",
                      "New tasks use the original catalog.",
                    )}
              </small>
            </div>
          )}
          {live.limited > 0 && (
            <small role="status">
              {t("Проверено записей ревью", "Review records checked")}{" "}
              {live.review_checks} / {live.review_checks + live.limited}.{" "}
              {t("Итоги неполные.", "Outcomes are incomplete.")}
            </small>
          )}
          <small>
            {t(
              "Сверяем проект, агента, категорию, профиль, базовую ревизию и содержимое навыка. Чтение не доказывает, что агент следовал инструкциям. Результаты одиночных попыток не позволяют оценить влияние навыка на качество.",
              "Matched by project, agent, category, profile, revision and file version. Preparation and reads cannot prove use. Single-attempt outcomes do not show causation.",
            )}
          </small>
        </>
      )}
    </section>
  );
}

function Summary({
  pid,
  csrf,
  trial: r,
  t,
  propose,
}: {
  pid: string;
  csrf: string;
  trial: Trial;
  t: T;
  propose?: (r: Trial) => void;
}) {
  const observation = r.metrics?.proposal,
    finding = r.metrics?.finding;
  const verdict = {
    REVIEW_CANDIDATE: t(
      "Можно передать на независимое ревью",
      "Ready for independent review",
    ),
    INCONCLUSIVE: t("Польза не подтверждена", "Inconclusive"),
    REGRESSION: t("Обнаружено ухудшение", "Regression detected"),
  };
  const names: Record<string, string> = {
    policy: t("Правила", "Rules"),
    lexical: t("Правила и текст", "Rules and text"),
    expanded: t("Весь каталог", "All candidates"),
    catalog: t("Каталог с приоритетами", "Prioritized catalog"),
    hybrid: t("Текст и NPU", "Text and NPU"),
    description: t("Новое описание", "Revised description"),
  };
  const labels = {
    READY: t("Выборка закреплена", "Holdout reserved"),
    INTERRUPTED: t("Прервано без повтора", "Interrupted, no replay"),
    RECORDED: t("Сравнение завершено", "Comparison recorded"),
    STALE_METHOD: t(
      "Методика изменилась. Для новой проверки нужны другие вопросы.",
      "Method changed. Use fresh questions for a new comparison.",
    ),
    EXPOSED: t(
      "Вопрос раскрыт до запуска. Нужна другая выборка",
      "A question was exposed. Use a fresh holdout.",
    ),
    HISTORICAL: t("Архив после восстановления", "Restored archive"),
  };
  return (
    <article className="sem-skill-budget">
      <strong>{labels[r.status]}</strong>
      <small>
        {r.agent} · {r.category} · top {r.k} ·{" "}
        {r.npu ? "NPU" : t("Текст", "Text")} · {r.revision.slice(0, 9)}
      </small>
      <span>
        {t("Вопросов", "Questions")} {r.cases} ·{" "}
        {t("Без подсказки", "Controls")} {r.controls}
      </span>
      {observation && (
        <div className="skill-signal">
          <strong>
            {t(
              "Предложение · проверить описание навыка",
              "Suggestion · test a skill description",
            )}
          </strong>
          <span>
            {t("Пропуск без общих слов", "Misses without matching terms")} ·{" "}
            {observation.no_terms} / {r.cases - r.controls}
            {" · "}
            {t("Лишняя подсказка", "False controls")} ·{" "}
            {observation.false_controls} / {r.controls}
          </span>
          <small>
            {t(
              "Обычный текстовый поиск. Проверьте, не пропущены ли термины и нет ли слишком общих слов. Эти числа не указывают на конкретный навык.",
              "Standard text search. Look for missing terms or overly broad wording. The counts cannot identify a specific skill.",
            )}
          </small>
          {r.stale_source && (
            <small>
              {t(
                "Условия изменились. Нужен свежий исходный опыт.",
                "Conditions changed. Run a fresh baseline.",
              )}
            </small>
          )}
          {!r.stale_source && propose && r.status === "RECORDED" && (
            <button type="button" onClick={() => propose(r)}>
              {t("Проверить другое описание", "Test a new description")}
            </button>
          )}
        </div>
      )}
      {r.shadow && (
        <div className="skill-signal">
          <strong>
            {finding
              ? verdict[finding.status]
              : t("Пробная версия описания", "Description preview")}
          </strong>
          <span>
            {t("Изменение размера файла", "Skill file delta")} ·{" "}
            {r.shadow.skill_bytes_delta} {t("байт", "bytes")}
            {finding && (
              <>
                {" "}
                · {t(
                  "Изменение объёма за выборку",
                  "Total bundle delta",
                )} · {finding.bytes_delta > 0 ? "+" : ""}
                {finding.bytes_delta} {t("байт", "bytes")}
              </>
            )}
          </span>
          <small>
            {t(
              "Сравнение с обычным текстовым поиском. Файл и назначения не изменены. Это не одобрение.",
              "Compared with standard text search. No changes to files or grants. This does not confer approval.",
            )}
          </small>
        </div>
      )}
      {r.shadow && (
        <Followup key={r.receipt} trial={r} pid={pid} csrf={csrf} t={t} />
      )}
      {r.metrics && (
        <>
          {r.metrics.eligible_rows != null && (
            <small>
              {t("Доступных описаний", "Eligible descriptions")} ·{" "}
              {r.metrics.eligible_rows}.{" "}
              {r.metrics.strategy === "top24-only"
                ? t(
                    "Более 256 описаний. Сравнение полного каталога пропущено.",
                    "More than 256 descriptions. Full catalog comparison skipped.",
                  )
                : t(
                    "Текст и NPU проверяют до 24 кандидатов. Полный поиск учитывает все описания. Приоритеты учитывают точное имя и редкость слов.",
                    "Text and NPU examine up to 24 candidates. Full search uses all descriptions. Priorities use exact IDs and term rarity.",
                  )}
            </small>
          )}
          <div className="sem-cards">
            {Object.entries(r.metrics.arms)
              .sort(
                ([a], [b]) =>
                  Object.keys(names).indexOf(a) - Object.keys(names).indexOf(b),
              )
              .map(([id, a]) => (
                <div key={id}>
                  <b>{names[id]}</b>
                  <strong>
                    {a.exact} / {r.cases} {t("точных наборов", "exact sets")}
                  </strong>
                  <small>
                    {t("Интервал Уилсона", "Wilson interval")} 95% ·{" "}
                    {a.exact_95.map((v) => Math.round(v * 100) + "%").join("–")}
                  </small>
                  <span>
                    {t("Полезных дополнений", "Relevant additions")} {a.correct}{" "}
                    / {a.expected}
                  </span>
                  <span>
                    {t("Точность", "Precision")}{" "}
                    {a.precision === null
                      ? "—"
                      : Math.round(a.precision * 100) + "%"}{" "}
                    · {t("Полнота", "Recall")} {Math.round(a.recall * 100)}%
                  </span>
                  <span>
                    {t("Лишних", "Irrelevant")} {a.irrelevant} ·{" "}
                    {t("Ошибок на контроле", "False positives on controls")}{" "}
                    {a.false_controls} / {r.controls}
                  </span>
                  <span>
                    {t("Обязательных сохранено", "Mandatory retained")}{" "}
                    {a.mandatory_retained}
                  </span>
                  <span>
                    {a.proposed_bytes} {t("байт", "bytes")} (+
                    {a.additional_bytes})
                  </span>
                  {a.paired && (
                    <small>
                      {(a.reference ??
                        (id === "lexical" ? "policy" : "lexical")) === "policy"
                        ? t("К правилам", "Vs rules")
                        : t("К тексту", "Vs text")}{" "}
                      · +{a.paired.gains} / −{a.paired.losses} / =
                      {a.paired.ties}
                    </small>
                  )}
                  {a.missed_shortlist !== null && (
                    <small>
                      {id === "catalog" || id === "expanded"
                        ? t("Нет в каталоге", "Outside catalog")
                        : t("Вне первых 24", "Outside top 24")}{" "}
                      · {a.missed_shortlist}
                    </small>
                  )}
                  <small>
                    {t("Оценка наборов", "Set scoring")} · {a.scoring_ms} ms
                  </small>
                  <small>
                    MRR {a.positive_root_metrics.mrr.toFixed(3)} · nDCG@{r.k}{" "}
                    {a.positive_root_metrics.ndcg_at_k.toFixed(3)}
                  </small>
                </div>
              ))}
          </div>
          {r.metrics.batch_ms !== null && (
            <small>
              {t("Один пакет NPU с очередью", "Single NPU batch with queue")} ·{" "}
              {r.metrics.batch_inputs} · {r.metrics.batch_ms} ms
            </small>
          )}
          <small>
            {t(
              "Объём инструкций рассчитан до отправки. Подсказки не активированы. MRR и nDCG учитывают только вопросы с ожидаемыми подсказками.",
              "Bytes reflect proposed instructions. No hints activated. MRR and nDCG cover positive cases only.",
            )}
          </small>
        </>
      )}
      <details>
        <summary>{t("Версии и квитанция", "Versions and receipt")}</summary>
        <p>
          {r.profile} · {r.metrics?.strategy && <>{r.metrics.strategy} · </>}
          {new Date(r.created * 1000).toLocaleString()}
        </p>
        {[
          [t("Каталог", "Catalog"), r.catalog],
          [t("Методика", "Method"), r.methodology],
          [t("Пространство", "Embedding space"), r.space],
          [t("Квитанция", "Receipt"), r.receipt],
          [t("Исходный опыт", "Source trial"), r.shadow?.source],
          [t("Исходный отчёт", "Source report"), r.shadow?.report],
          [t("Версия описания", "Description version"), r.shadow?.version],
        ].map(
          ([label, v]) =>
            v && (
              <p key={label}>
                {label} · <code>{v}</code>
              </p>
            ),
        )}
      </details>
    </article>
  );
}

export function SkillTrial({
  pid,
  revision,
  agent,
  category,
  csrf,
  t,
}: {
  pid: string;
  revision: string;
  agent: string;
  category: string;
  csrf: string;
  t: T;
}) {
  const [raw, setRaw] = useState(""),
    [k, setK] = useState("1"),
    [npu, setNpu] = useState(false),
    [confirmed, confirm] = useState(false);
  const [source, setSource] = useState<string>(),
    [name, setName] = useState(""),
    [description, setDescription] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<Trial>(),
    [history, setHistory] = useState<Trial[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const cases = parse(raw);
  const sample = {
    agent,
    category,
    k: Number(k),
    revision,
    npu,
    candidate: source ? { source, name, description } : undefined,
    cases,
    independent: confirmed,
    consent: confirmed,
    rights_verified: confirmed,
  };
  const oversized =
    new TextEncoder().encode(
      JSON.stringify({ action: "run", receipt: "0".repeat(64), sample }),
    ).length > 8192;
  const valid =
    (!source ||
      (/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,62}$/.test(name) &&
        description.trim() !== "" &&
        description.length + 1 + name.length <= 220)) &&
    !!cases &&
    confirmed &&
    !oversized &&
    /^[1-8]$/.test(k);
  function reset() {
    setPlan(undefined);
    setError(false);
    confirm(false);
  }
  function edit(r?: Trial) {
    reset();
    setSource(r?.receipt);
    setName("");
    setDescription("");
    if (r) {
      setK(String(r.k));
      setNpu(false);
      setHistory(undefined);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }
  function canPropose(r: Trial) {
    return !busy &&
      !source &&
      r.agent === agent &&
      r.category === category &&
      r.revision === revision
      ? edit
      : undefined;
  }
  async function send(action: "register" | "run" | "history") {
    if (busy || (action !== "history" && !valid)) return;
    const c = new AbortController();
    controller.current = c;
    setBusy(true);
    setError(false);
    setHistory(undefined);
    try {
      const payload =
        action === "history"
          ? { action }
          : {
              action,
              receipt: action === "run" ? plan?.receipt : undefined,
              sample,
            };
      const r = await api<{ project: string; trial?: Trial; items?: Trial[] }>(
        "semantic/" + encodeURIComponent(pid) + "/skill-trial",
        payload,
        csrf,
        c.signal,
      );
      if (c.signal.aborted || r.project !== pid) return;
      if (action === "history") {
        setPlan(undefined);
        setHistory(r.items);
      } else {
        setPlan(r.trial);
        if (r.trial?.status !== "READY") {
          setRaw("");
          setSource(undefined);
          setName("");
          setDescription("");
          confirm(false);
        }
      }
    } catch {
      if (!c.signal.aborted) {
        setError(true);
        setPlan(undefined);
      }
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }
  return (
    <details className="skill-trial">
      <summary>
        {t("Проверка подбора навыков", "Evaluate skill selection")}
      </summary>
      <div>
        <small>
          {agent} · {category} ·{" "}
          {t(
            "Полный поиск доступен до 256 описаний. Локальный опыт без запуска агентов и обучения.",
            "Full search supports up to 256 eligible descriptions. Local evaluation without dispatch or training.",
          )}
        </small>
        <p>
          {t(
            "От 4 до 20 независимых вопросов. В каждой строке укажите код темы, дополнительные навыки через запятую и вопрос. Разделитель |. Минимум две строки с навыками и две с прочерком вместо них. Каждая тема и вопрос резервируются один раз.",
            "Enter 4–20 independent cases. Each line contains a family code, comma-separated additional skills and a question separated by |. Include at least two positives and two controls marked with a dash. Each family and question is reserved once.",
          )}
        </p>
        {source && (
          <div className="skill-signal">
            <strong>
              {t(
                "Проверка одного описания · CPU",
                "Single description experiment · CPU",
              )}
            </strong>
            <small>
              {t("Источник", "Source")} · {source.slice(0, 12)} ·{" "}
              {t(
                "Нужны новые вопросы и темы. Меняется только описание дополнительного навыка этого проекта в памяти.",
                "Use fresh questions and families. Only one optional project skill description changes in memory.",
              )}
            </small>
            <label>
              {t("Имя проектного навыка", "Project skill ID")}
              <input
                ref={inputRef}
                type="text"
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
                value={name}
                maxLength={63}
                onChange={(ev) => {
                  setName(ev.target.value);
                  reset();
                }}
              />
            </label>
            <label>
              {t("Новое описание навыка", "New skill description")}
              <input
                type="text"
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
                value={description}
                maxLength={Math.min(210, 219 - name.length)}
                onChange={(ev) => {
                  setDescription(ev.target.value);
                  reset();
                }}
              />
            </label>
            <small>
              {t(
                "Порог для ревью — минимум два исправления без потери точных ответов, роста лишних подсказок, ошибок на контроле или снижения числа верных дополнений. Отмена оставляет рабочий каталог без изменений.",
                "Review requires at least two gains, no exact losses, no increase in irrelevant hints or false controls, and no drop in correct additions. Cancel to leave the catalog unchanged.",
              )}
            </small>
            <button type="button" disabled={busy} onClick={() => edit()}>
              {t("Отменить пробу", "Cancel preview")}
            </button>
          </div>
        )}
        <textarea
          disabled={busy}
          aria-label={t("Разметка навыков", "Skill labels")}
          maxLength={8192}
          rows={5}
          spellCheck={false}
          placeholder={t(
            "код-темы | навык | вопрос",
            "family-id | skill | query",
          )}
          value={raw}
          onChange={(ev) => {
            setRaw(ev.target.value);
            reset();
          }}
        />
        {raw.trim() && (!cases || oversized) && (
          <small role="alert">
            {oversized
              ? t(
                  "Запрос с квитанцией больше 8192 байт. Сократите выборку.",
                  "Request with receipt exceeds 8192 bytes. Reduce the sample.",
                )
              : t(
                  "Проверьте формат, имена тем, число вопросов и контрольных строк.",
                  "Check formatting, family codes, question count and controls.",
                )}
          </small>
        )}
        <div className="row wrap">
          <label>
            {t("Максимум подсказок", "Hint limit")}{" "}
            <input
              type="number"
              min={1}
              max={8}
              disabled={busy || !!source}
              value={k}
              onChange={(ev) => {
                setK(ev.target.value);
                reset();
              }}
            />
          </label>
          <label>
            <input
              disabled={busy || !!source}
              type="checkbox"
              checked={npu}
              onChange={(ev) => {
                setNpu(ev.target.checked);
                reset();
              }}
            />{" "}
            {t("Добавить NPU", "Include NPU")}
          </label>
        </div>
        <small>
          {t(
            "Вопросы и ответы в отчёт не записываются. Сохраните исходную разметку отдельно. Для NPU нужен один пакет до 32 входов. Прерванный опыт не повторяется.",
            "The report omits questions and labels. Keep your original labels separately. NPU trials require one batch of up to 32 inputs. Interrupted trials cannot be repeated.",
          )}
        </small>
        <label>
          <input
            disabled={busy}
            type="checkbox"
            checked={confirmed}
            onChange={(ev) => {
              confirm(ev.target.checked);
              setPlan(undefined);
            }}
          />{" "}
          {t(
            "Вопросы ранее не проверялись. Разметка независимая. Есть права и согласие на локальную оценку.",
            "Questions are unseen. Labels are independent. Rights and consent for local evaluation are confirmed.",
          )}
        </label>
        <div className="row wrap">
          {plan?.status === "READY" ? (
            <button
              type="button"
              disabled={!valid || busy}
              onClick={() => void send("run")}
            >
              {t("Запустить сравнение навыков", "Run skill comparison")}
            </button>
          ) : (
            <button
              type="button"
              disabled={!valid || busy}
              onClick={() => void send("register")}
            >
              {t("Закрепить выборку", "Reserve holdout")}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void send("history")}
          >
            {t("История подбора", "Skill trial history")}
          </button>
        </div>
        {busy && <small role="status">{t("Проверяю…", "Checking…")}</small>}
        {error && (
          <small role="alert">
            {t(
              "Проверьте доступность устройства, права, навыки, повторное использование вопросов и версию проекта. При потере связи откройте историю.",
              "Check device availability, permissions, skills, reused cases and project version. After a disconnect check history.",
            )}
          </small>
        )}
        {plan && (
          <Summary
            pid={pid}
            csrf={csrf}
            trial={plan}
            t={t}
            propose={canPropose(plan)}
          />
        )}
        {history && !history.length && (
          <small>
            {t("Нет сохранённых сравнений", "No saved comparisons")}
          </small>
        )}
        {history?.map((item) => (
          <Summary
            key={item.receipt}
            pid={pid}
            csrf={csrf}
            trial={item}
            t={t}
            propose={canPropose(item)}
          />
        ))}
      </div>
    </details>
  );
}

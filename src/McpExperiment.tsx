import { useEffect, useRef, useState } from "react";
import { api, type T } from "./api";

type Mode = "cpu" | "npu";
type Props = {
  project: string;
  task: string;
  proposal: string;
  csrf: string;
  t: T;
  revision: number;
  initial?: Mode;
};
const names = {
  NONE: ["Нет регистрации", "Not registered"],
  READY: ["Протокол зарегистрирован", "Protocol registered"],
  STARTED: [
    "Запуск зафиксирован, итог ещё не записан",
    "Started, no result recorded yet",
  ],
  RECORDED: ["Измерения сохранены", "Measurements recorded"],
  CANCELLED: ["Регистрация отменена", "Registration cancelled"],
  INTERRUPTED: ["Опыт прерван", "Experiment interrupted"],
  HISTORICAL: [
    "Восстановлено из копии · только история",
    "Restored from backup · historical only",
  ],
} as const;
type WindowMetrics = {
  full_ms: { median: number; p95: number };
  stage_ms: { median: number; p95: number };
};
type View = {
  state: keyof typeof names;
  available: boolean;
  protocol: string;
  receipt: string | null;
  settings: {
    schema: string;
    backend: string;
    calls: number;
    capacity: number;
    ttl_seconds: number;
    identity: {
      corpus: string;
      revision: string;
      model: string;
      version: string;
    };
  };
  events: { status: keyof typeof names; at: number; digest: string }[];
  decision?: {
    decision: string;
    qualified_pairs: number;
    timing_pairs: number;
    warm_hits: number;
    warm_requests: number;
  };
  aggregate?: {
    control: WindowMetrics;
    peak_bound_bytes: number;
    busy: number;
    pairs: {
      cold: WindowMetrics;
      warm: WindowMetrics;
      first: string;
      threshold: boolean;
    }[];
  };
};

function Results({ view, t }: { view: View; t: T }) {
  const a = view.aggregate,
    d = view.decision;
  if (!a || !d) return null;
  const times = (v: WindowMetrics) =>
    [v.full_ms.median, v.full_ms.p95].map((n) => n.toFixed(2)).join(" / ");
  return (
    <>
      <p>
        {view.settings.backend === "CPU TEXT"
          ? t(
              "Контроль без векторного кэша. Влияние NPU не измерялось.",
              "Text control without vector caching. NPU effect was not measured.",
            )
          : d.decision === "KEEP_CAPACITY"
            ? t(
                "Порог не достигнут. Оставить ёмкость без изменений.",
                "Threshold missed. Keep current capacity.",
              )
            : t(
                "Нужна независимая проверка. Настройки не изменены.",
                "Independent review required. Settings unchanged.",
              )}
      </p>
      <dl className="replay-runs">
        <dt>{t("По времени / зачтено пар", "Timing / qualifying pairs")}</dt>
        <dd>
          {d.timing_pairs} / {d.qualified_pairs}
        </dd>
        <dt>{t("Попадания после прогрева", "Warm hits")}</dt>
        <dd>
          {d.warm_hits} / {d.warm_requests}
        </dd>
        <dt>{t("Верхняя граница памяти", "Memory upper bound")}</dt>
        <dd>{(a.peak_bound_bytes / 1e6).toFixed(1)} MB</dd>
        <dt>
          {t("Полный вызов, медиана / p95, мс", "Full call, median / p95, ms")}
        </dt>
        <dd>{times(a.control)}</dd>
        {a.pairs.map((pair, i) => (
          <div className="mcp-pair" key={i}>
            <dt>
              {i + 1} · {t("Холодный", "Cold")}
            </dt>
            <dd>{times(pair.cold)}</dd>
            <dt>
              {i + 1} · {t("Прогретый", "Warm")}
            </dt>
            <dd>{times(pair.warm)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Plan({
  project,
  task,
  proposal,
  csrf,
  t,
  revision,
  mode,
}: { mode: Mode } & Props) {
  const [view, setView] = useState<View>();
  const [failed, fail] = useState(false);
  const [confirm, ask] = useState(false);
  const [busy, wait] = useState(false);
  const current = useRef<AbortController | null>(null);
  async function send(action: "inspect" | "register" | "cancel") {
    current.current?.abort();
    const c = new AbortController();
    current.current = c;
    wait(true);
    fail(false);
    ask(false);
    try {
      const row = await api<View>(
        "advisor/" +
          encodeURIComponent(project) +
          "/" +
          encodeURIComponent(task) +
          "/experiment",
        {
          proposal,
          backend: mode,
          action,
          confirmed: action !== "inspect",
          protocol: action === "inspect" ? undefined : view?.protocol,
          receipt: action === "cancel" ? view?.receipt : undefined,
        },
        csrf,
        c.signal,
      );
      if (
        row.settings.schema !== "mcp-serial-v1" ||
        row.settings.backend !== (mode === "npu" ? "NPU" : "CPU TEXT")
      )
        throw Error();
      if (!c.signal.aborted) setView(row);
    } catch {
      if (!c.signal.aborted) {
        fail(true);
        setView(undefined);
      }
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  useEffect(() => {
    void send("inspect");
    return () => current.current?.abort();
  }, [project, task, proposal, csrf, revision, mode]);
  const ready = view?.state === "READY";
  return (
    <section aria-busy={busy}>
      {failed && (
        <p role="alert">
          {t(
            "Нет проверенного протокола. Проверьте права и исходный отпечаток ТЗ.",
            "No verified protocol. Check permissions and the original proposal fingerprint.",
          )}
        </p>
      )}
      {busy ? (
        <p role="status">{t("Проверяю запись…", "Verifying…")}</p>
      ) : (
        view && (
          <>
            <strong role="status">
              {t(names[view.state][0], names[view.state][1])}
            </strong>
            <p>
              {t(
                "Синтетический корпус · 60 запросов, 15 без ответа. Контроль без кэша, 5 пар с чередованием порядка. Всего",
                "Synthetic corpus · 60 queries, 15 unanswerable. Uncached control and 5 alternating pairs. Total",
              )}{" "}
              {view.settings.calls} MCP.
            </p>
            <p>
              {mode === "cpu"
                ? t(
                    "На CPU проверяются источники и работа без сети. Векторы не вычисляются.",
                    "CPU checks offline retrieval and sources. No vectors are computed.",
                  )
                : t(
                    "NPU · отдельно разрешите запуск локального устройства. Требуются 4 из 5 пар с ускорением медианы от 10%, без роста p95, с попаданиями и без занятости.",
                    "NPU · separate local device consent required. Four of five pairs must improve median by ≥10% with no p95 increase, cache hits and no device contention.",
                  )}
            </p>
            <small>
              {view.settings.backend} · FIFO {view.settings.capacity} · TTL{" "}
              {view.settings.ttl_seconds} s · ≤ 2 GB · ≤ 3 h · SHADOW
            </small>
            <div className="row wrap">
              <small title={proposal}>
                {t("ТЗ", "Spec")} · {proposal.slice(0, 12)}
              </small>
              <small title={view.protocol}>
                {t("Протокол", "Protocol")} · {view.protocol.slice(0, 12)}
              </small>
              <small title={view.settings.identity.corpus}>
                {t("Корпус", "Corpus")} ·{" "}
                {view.settings.identity.corpus.slice(0, 12)}
              </small>
            </div>
            {view.events.map((v) => (
              <div key={v.digest}>
                <small title={v.digest}>
                  {new Date(v.at * 1000).toLocaleString(t("ru", "en"))} ·{" "}
                  {t(names[v.status][0], names[v.status][1])} ·{" "}
                  {v.digest.slice(0, 12)}
                </small>
              </div>
            ))}
            {(ready || view.state === "NONE") && !view.available && (
              <p role="alert">
                {t(
                  "Запуск недоступен. Изменились файлы стенда или очищено задание.",
                  "Launch unavailable. Runner changed or task cleaned.",
                )}
              </p>
            )}
            {view.receipt &&
              ((ready && view.available) || view.state === "STARTED") && (
                <>
                  <p>
                    {view.state === "STARTED"
                      ? t(
                          "Если процесс прерван, повтор команды зафиксирует прерывание. Новый замер не начнётся.",
                          "If the process stopped, the same command marks interruption without another run.",
                        )
                      : t(
                          "Команда для владельца из каталога службы с активным окружением стенда.",
                          "Owner command from the service directory with the benchmark environment active.",
                        )}
                  </p>
                  <code>
                    bash tests/mcp_cache_pilot.sh{" "}
                    {mode === "npu" ? "--local-npu " : ""}--registered {task}{" "}
                    {view.receipt}
                  </code>
                </>
              )}
            <Results view={view} t={t} />
            {(ready || (view.state === "NONE" && view.available)) &&
              (confirm ? (
                <>
                  <p>
                    {ready
                      ? t(
                          "Закрыть этот протокол без запуска? Отмена окончательная.",
                          "Close this protocol without a run? Cancellation is final.",
                        )
                      : t(
                          "Закрепить условия для этого ТЗ? Один опыт на режим. Запуск выполняет только владелец, настройки останутся прежними.",
                          "Pin this protocol to the proposal? One attempt per mode. Only the owner can launch. Settings stay unchanged.",
                        )}
                  </p>
                  <div className="row wrap">
                    <button
                      onClick={() => void send(ready ? "cancel" : "register")}
                    >
                      {t("Подтвердить решение", "Confirm decision")}
                    </button>
                    <button onClick={() => ask(false)}>
                      {t("Назад", "Back")}
                    </button>
                  </div>
                </>
              ) : (
                <button onClick={() => ask(true)}>
                  {ready
                    ? t("Отменить регистрацию", "Cancel registration")
                    : t("Зарегистрировать протокол", "Register protocol")}
                </button>
              ))}
          </>
        )
      )}
      {!busy && (
        <button onClick={() => void send("inspect")}>
          {t("Проверить состояние", "Check state")}
        </button>
      )}
    </section>
  );
}

export function McpExperiment(props: Props) {
  const { t, initial } = props;
  const [open, show] = useState(false);
  const [mode, choose] = useState<Mode>(initial ?? "cpu");
  return (
    <details className="mcp-trial" onToggle={(e) => show(e.currentTarget.open)}>
      <summary>{t("Новый опыт MCP", "Prospective MCP experiment")}</summary>
      {open && (
        <>
          <div className="row wrap">
            {(["cpu", "npu"] as const).map((value) => (
              <button
                key={value}
                aria-pressed={mode === value}
                onClick={() => choose(value)}
              >
                {value.toUpperCase()}
              </button>
            ))}
          </div>
          <Plan
            key={[props.project, props.task, props.proposal, mode].join("/")}
            {...props}
            mode={mode}
          />
        </>
      )}
    </details>
  );
}

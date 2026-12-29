import { useEffect, useRef, useState } from "react";
import { McpExperiment } from "./McpExperiment";
import { api, type T } from "./api";

type Result = {
  state: "UNLINKED" | "ATTACHED" | "WITHDRAWN" | "STALE";
  origin: "LEGACY" | "SEALED";
  version: number;
  digest?: string;
  available: boolean;
  can_attach: boolean;
  linked_reference?: string;
  at?: number;
  proposal: string;
  reference: string;
};
type Action = "inspect" | "attach" | "withdraw";

export function RagReference({
  project,
  task,
  proposal,
  reference,
  csrf,
  t,
  revision,
}: {
  project: string;
  task: string;
  proposal: string;
  reference: string;
  csrf: string;
  t: T;
  revision: number;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Result>();
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const endpoint =
    "advisor/" +
    encodeURIComponent(project) +
    "/" +
    encodeURIComponent(task) +
    "/reference";

  async function send(action: Action, version = 0) {
    request.current?.abort();
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setConfirm(false);
    setFailed(false);
    setResult(undefined);
    try {
      const row = await api<Result>(
        endpoint,
        {
          action,
          version,
          proposal,
          reference,
          confirmed: action !== "inspect",
          receipt: action === "withdraw" ? result?.digest : undefined,
        },
        csrf,
        c.signal,
      );
      if (row.proposal !== proposal || row.reference !== reference)
        throw Error();
      if (!c.signal.aborted) setResult(row);
    } catch {
      if (!c.signal.aborted) setFailed(true);
    } finally {
      if (!c.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (open) void send("inspect");
    return () => request.current?.abort();
  }, [open, revision, csrf, endpoint, proposal, reference]);

  const linked = result?.state === "ATTACHED" || result?.state === "STALE";
  const label = {
    ATTACHED: t("Стенд сопоставлен вручную", "Manually linked"),
    WITHDRAWN: t("Связь снята", "Link withdrawn"),
    STALE: t(
      "Версия изменилась. Прошлая связь не действует.",
      "Version changed. Previous link does not apply.",
    ),
    UNLINKED: t("Нет связи с ТЗ", "No link to this proposal"),
  };
  return (
    <>
      <details
        className="rag-reference"
        onToggle={(e) => setOpen(e.currentTarget.open)}
      >
        <summary>
          {t("Сопоставление со стендом MCP", "MCP experiment reference")}
        </summary>
        {busy && (
          <p role="status">
            {t("Проверяю ТЗ и отчёты…", "Checking proposal and reports…")}
          </p>
        )}
        {failed && (
          <p role="alert">
            {t(
              "Статус не подтверждён. Проверьте доступ и обновите данные.",
              "Unconfirmed. Check access and refresh.",
            )}
          </p>
        )}
        {open && result && (
          <>
            <strong role="status">{label[result.state]}</strong>
            {result.at && (
              <small>
                {" "}
                · v{result.version} ·{" "}
                {new Date(result.at * 1000).toLocaleString(t("ru", "en"))}
              </small>
            )}
            {!result.available && (
              <p role="alert">
                {t(
                  "Отчёты стенда недоступны. Новую ссылку добавить нельзя.",
                  "Experiment reports unavailable. New links are disabled.",
                )}
              </p>
            )}
            {result.available && result.state !== "STALE" && (
              <p>
                {t(
                  "Архивный тест на синтетических данных. Увеличение кэша не обосновано. Для проекта по-прежнему требуется независимая проверка.",
                  "Archived synthetic test. A larger cache is unsupported by the evidence. The project still requires independent review.",
                )}
              </p>
            )}
            {result.origin === "LEGACY" && (
              <p>
                {t(
                  "У старого ТЗ нет исходного отпечатка. Сверена только сохранённая версия.",
                  "No original fingerprint for this legacy proposal. Only the stored version was checked.",
                )}
              </p>
            )}
            <div className="row wrap">
              <small title={proposal}>
                {t("ТЗ", "Spec")} · {proposal.slice(0, 12)}
              </small>
              <small title={reference}>
                {t("Отчёты", "Reports")} · {reference.slice(0, 12)}
              </small>
              {result.state === "STALE" && result.linked_reference && (
                <small title={result.linked_reference}>
                  {t("Ранее", "Previous")} ·{" "}
                  {result.linked_reference.slice(0, 12)}
                </small>
              )}
              {result.digest && (
                <small title={result.digest}>
                  {t("Запись", "Record")} · {result.digest.slice(0, 12)}
                </small>
              )}
            </div>
            {(linked || result.can_attach) &&
              (confirm ? (
                <>
                  <p>
                    {linked
                      ? t(
                          "Снять связь и сохранить историю?",
                          "Withdraw the link and keep its history?",
                        )
                      : t(
                          "Вы сверили методику с ТЗ и хотите добавить ссылку для сравнения? Она не подтверждает запуск по этому ТЗ и ничего не применяет.",
                          "Have you checked the protocol against this proposal? This reference does not establish that the experiment ran for this proposal or apply any changes.",
                        )}
                  </p>
                  <div className="row wrap">
                    <button
                      onClick={() =>
                        void send(
                          linked ? "withdraw" : "attach",
                          result.version,
                        )
                      }
                    >
                      {t("Подтвердить", "Confirm")}
                    </button>
                    <button onClick={() => setConfirm(false)}>
                      {t("Отмена", "Cancel")}
                    </button>
                  </div>
                </>
              ) : (
                <button onClick={() => setConfirm(true)}>
                  {linked
                    ? t("Снять связь", "Withdraw link")
                    : t("Добавить ссылку на опыт", "Link experiment")}
                </button>
              ))}
          </>
        )}
        {failed && (
          <button onClick={() => void send("inspect")}>
            {t("Обновить статус", "Refresh status")}
          </button>
        )}
      </details>
      <McpExperiment {...{ project, task, proposal, csrf, t, revision }} />
    </>
  );
}

type ArchivePage = {
  before: number | null;
  rows: { project: string; task: string; title: string; proposal: string }[];
};

export function ReferenceArchive({
  project,
  csrf,
  reference,
  t,
  revision,
  query,
}: {
  project: string;
  csrf: string;
  reference: string;
  t: T;
  revision: number;
  query: string;
}) {
  const [open, setOpen] = useState(false);
  const [cursor, page] = useState<number>();
  const [trial, setTrial] = useState<"cpu" | "npu">();
  const [data, setData] = useState<ArchivePage>();
  const [failed, setFailed] = useState(false);
  const [retry, refresh] = useState(0);
  const previous = useRef("");
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    const scope = JSON.stringify([project, cursor, trial, csrf]);
    if (previous.current !== scope) setData(undefined);
    previous.current = scope;
    setFailed(false);
    api<ArchivePage>(
      "advisor/references",
      { project, before: cursor, trial },
      csrf,
      c.signal,
    )
      .then((result) => {
        if (!c.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setData(undefined);
          setFailed(true);
        }
      });
    return () => c.abort();
  }, [open, project, csrf, cursor, revision, retry, trial]);
  const rows = data?.rows.filter((row) =>
    [row.title, row.task, row.project]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <details
      className="rag-spec rag-archive"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {t("Сохранённые сопоставления", "Saved experiment links")}
      </summary>
      {open && (
        <>
          <div className="row wrap">
            {([undefined, "cpu", "npu"] as const).map((mode) => (
              <button
                key={mode ?? "archive"}
                aria-pressed={mode === trial}
                onClick={() => {
                  setData(undefined);
                  page(undefined);
                  setTrial(mode);
                  refresh((n) => n + 1);
                }}
              >
                {mode
                  ? t("Протоколы ", "Protocols ") + mode.toUpperCase()
                  : t("Архивные ссылки", "Archived links")}
              </button>
            ))}
          </div>
          <p>
            {trial
              ? t(
                  "Регистрации по проектам. Откройте запись для проверки состояния опыта.",
                  "Registered protocols. Open a record to check its status.",
                )
              : t(
                  "Ссылки на стенд, включая ТЗ старше 14 дней. Откройте запись для проверки её актуальности.",
                  "Experiment links including proposals older than 14 days. Open a record to check its validity.",
                )}
          </p>
          {!data && (
            <p role="status">
              {failed
                ? t("Список недоступен", "List unavailable")
                : t("Загрузка…", "Loading…")}
            </p>
          )}
          {rows?.length === 0 && (
            <p>
              {t(
                "На этой странице совпадений нет.",
                "No matches on this page.",
              )}
            </p>
          )}
          {rows?.map((row) => (
            <div key={row.task + row.proposal}>
              <strong>{row.title}</strong> · {row.project} ·{" "}
              {row.task.slice(0, 8)}
              {trial ? (
                <McpExperiment
                  key={trial}
                  {...row}
                  initial={trial}
                  csrf={csrf}
                  t={t}
                  revision={revision}
                />
              ) : (
                <RagReference
                  {...row}
                  reference={reference}
                  csrf={csrf}
                  t={t}
                  revision={revision}
                />
              )}
            </div>
          ))}
          <div className="row wrap">
            {cursor && (
              <button onClick={() => page(undefined)}>
                {t("К последним", "Latest")}
              </button>
            )}
            {data?.before && (
              <button onClick={() => page(data.before!)}>
                {t("Более ранние", "Older")}
              </button>
            )}
            <button onClick={() => refresh((n) => n + 1)}>
              {t("Обновить список", "Refresh list")}
            </button>
          </div>
        </>
      )}
    </details>
  );
}

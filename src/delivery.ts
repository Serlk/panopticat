import type { T } from "./api";

const labels = {
  PREPARED: ["До отправки", "Before dispatch"],
  MAY_HAVE_SENT: [
    "Отправка возможна, ответ не подтверждён",
    "Possibly sent, no confirmed reply",
  ],
  RECEIVED: [
    "Ответ получен без сохранения результата",
    "Reply received without a saved result",
  ],
  RETURNED: ["Результат сохранён", "Result saved"],
  REFUSED: ["Отказ в выполнении", "Execution refused"],
  ERROR: ["Ошибка вызова", "Invocation error"],
  UNKNOWN: ["Исход запроса неизвестен", "Request outcome unknown"],
  UNRECORDED: ["Нет отметки", "No record"],
} as const;
export type Delivery = keyof typeof labels;
export type DeliveryCounts = Partial<Record<Delivery, number>>;
const diagnosticHints = {
  DNS: ["разрешение имени", "name resolution"],
  TLS: ["защищённое соединение TLS", "TLS connection"],
  TIMEOUT: ["истекло время ожидания", "timeout"],
  CONNECT: ["подключение", "connection"],
  SANDBOX: ["запуск изолированной среды", "sandbox launch"],
  RESOURCE: ["нехватка памяти или места", "memory or storage pressure"],
  SESSION: ["сессия занята", "session in use"],
  CONFIG: ["настройки или параметры CLI", "configuration or CLI arguments"],
  UNKNOWN: ["причина не установлена", "cause unknown"],
} as const;

export type KimiDiagnostic = {
  stage: "EXIT" | "PARSE";
  code: number;
  stdout: boolean;
  stderr: boolean;
  bridge: boolean;
  hint: keyof typeof diagnosticHints;
};

export function diagnosticLabel(
  value: KimiDiagnostic | null | undefined,
  t: T,
) {
  if (
    !value ||
    !Number.isInteger(value.code) ||
    value.code < 0 ||
    value.code > 255 ||
    value.stage !== (value.code ? "EXIT" : "PARSE") ||
    typeof value.hint !== "string" ||
    !Object.hasOwn(diagnosticHints, value.hint) ||
    ![value.stdout, value.stderr, value.bridge].every(
      (v) => typeof v === "boolean",
    )
  )
    return "";
  const [ru, en] = diagnosticHints[value.hint];
  const streams = [value.stdout && "stdout", value.stderr && "stderr"]
    .filter(Boolean)
    .join(" + ");
  return [
    value.stage === "EXIT"
      ? t("Код завершения процесса", "Launcher exit code") + " " + value.code
      : t("Ошибка разбора ответа", "Response parsing failed"),
    value.hint === "UNKNOWN"
      ? t(ru, en)
      : t("Возможная причина — ", "Possible cause — ") + t(ru, en),
    value.bridge
      ? t("Запрос к рабочей копии получен", "Workspace request observed")
      : t(
          "Запросов к рабочей копии не зафиксировано",
          "No workspace request observed",
        ),
    streams || t("Нет вывода", "No output"),
  ].join(" · ");
}

export type DeliveryStatus = {
  kimi_diagnostic?: KimiDiagnostic | null;
  delivery?: Delivery | null;
  replay_blocked?: boolean;
};
export function deliveryLabel(mark: Delivery, t: T) {
  const [ru, en] = Object.hasOwn(labels, mark) ? labels[mark] : labels.UNKNOWN;
  return t(ru, en);
}

export function replayBlocked(
  task: DeliveryStatus & { status: string; reason?: string | null },
) {
  return (
    task.replay_blocked === true ||
    task.reason === "uncertain" ||
    task.delivery === "UNKNOWN" ||
    (task.delivery === "MAY_HAVE_SENT" && task.status !== "RUNNING")
  );
}

export function replayWarning(t: T) {
  return t(
    "Повтор заблокирован. Исполнитель мог получить запрос. Проверьте историю попыток и сохранённые изменения перед новым заданием.",
    "Retry blocked. The worker may have received this request. Check the attempt history and saved changes before starting another task.",
  );
}

const marks = Object.keys(labels) as Delivery[];
export function mergeCounts(
  a?: DeliveryCounts,
  b?: DeliveryCounts,
): DeliveryCounts | undefined {
  if (!a || !b) return undefined;
  const counts: DeliveryCounts = {};
  for (const mark of marks) {
    const n = (a[mark] ?? 0) + (b[mark] ?? 0);
    if (n) counts[mark] = n;
  }
  return counts;
}
export function deliverySummary(counts: DeliveryCounts, t: T) {
  return marks
    .filter((mark) => counts[mark])
    .map((mark) => deliveryLabel(mark, t) + " · " + counts[mark])
    .join(" / ");
}

export function awaitingDispatch(
  task: DeliveryStatus & { status: string; reason?: string | null },
) {
  return (
    (task.status === "QUEUED" || task.status === "WAITING_FOR_PROVIDER") &&
    !replayBlocked(task)
  );
}

export type Attribution = {
  assigned: string;
  observed: string;
  evidence: "CLI" | "HOOK" | "HTTP" | "NONE";
  comparison:
    | "ASSIGNED_ONLY"
    | "OBSERVED_ONLY"
    | "UNKNOWN"
    | "MATCH"
    | "MISMATCH"
    | "MIXED";
};

export function modelSummary(a: Attribution, t: T) {
  const unknown = t("нет данных", "unreported");
  const assignment =
    t("Назначение", "Assignment") +
    " · " +
    (a.assigned === "UNKNOWN" ? unknown : a.assigned);
  const request =
    a.evidence === "CLI"
      ? t("Выбор CLI", "CLI selection")
      : t("Модель запроса", "Requested model");
  const source =
    a.evidence === "HOOK"
      ? " (Codex hook)"
      : a.evidence === "HTTP"
        ? " (HTTP)"
        : "";
  const label =
    a.comparison === "MIXED"
      ? t("несколько моделей", "multiple models")
      : a.observed === "UNKNOWN"
        ? unknown
        : a.observed;
  const flag =
    a.comparison === "MATCH"
      ? t("совпадает", "match")
      : a.comparison === "MISMATCH"
        ? t("РАСХОЖДЕНИЕ", "MISMATCH")
        : "";
  return [assignment, request + " · " + label + source, flag]
    .filter(Boolean)
    .join(" / ");
}

export function attemptMeter(a: import("./types").ProviderAttempt, t: T) {
  if (!a.attribution) return "";
  const measured =
    a.tokens == null
      ? "—"
      : a.tokens.toLocaleString(t("ru-RU", "en-GB")) +
        (a.complete ? "" : t(" (частично)", " (partial)"));
  return (
    modelSummary(a.attribution, t) +
    " · " +
    t("Токены", "Tokens") +
    " · " +
    measured
  );
}

export function modelCoverage(
  rows: { source: string; attribution?: Attribution; attempts: number }[],
) {
  const result = {
    attempts: 0,
    identified: 0,
    mismatch: 0,
    mixed: 0,
    missing: 0,
  };
  for (const row of rows) {
    if (row.source !== "worker") continue;
    const comparison = row.attribution?.comparison;
    result.attempts += row.attempts;
    if (comparison === "MIXED") result.mixed += row.attempts;
    else if (
      comparison === "MATCH" ||
      comparison === "MISMATCH" ||
      comparison === "OBSERVED_ONLY"
    )
      result.identified += row.attempts;
    else result.missing += row.attempts;
    if (comparison === "MISMATCH") result.mismatch += row.attempts;
  }
  return result;
}

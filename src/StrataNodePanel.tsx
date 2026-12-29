import { useState } from "react";
import type { T } from "./api";
import { requestId, setStrataMode } from "./centerApi";
import { dateTime } from "./centerParts";
import type { ModeOperation, StrataNode, StrataMode } from "./providerModel";

export function StrataNodePanel({
  node,
  t,
  control,
  csrf,
}: {
  node: StrataNode;
  t: T;
  control: boolean;
  csrf: string;
}) {
  const [sent, setSent] = useState<ModeOperation>();
  const [busy, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [pending, setPending] = useState<{ mode: StrataMode; id: string }>();
  const x = node.status;
  const op =
    sent && sent.updated > (node.operation?.updated || 0)
      ? sent
      : node.operation;
  const inFlight = !!op && !["REFUSED", "COMPLETED"].includes(op.state);
  const modes: Record<StrataMode, string> = {
    ai: t("ИИ", "AI"),
    gaming: t("Игровой режим", "Gaming"),
    standby: t("Выгрузить до запроса", "Unload until request"),
    auto: t("Авто 15 мин", "Auto 15 min"),
  };
  const reasons: Record<string, string> = {
    no_shared_barrier: t(
      "Нет общей блокировки узла и клиента. Переключение недоступно.",
      "No shared admission lock for the node and client. Switching is unavailable.",
    ),
    busy: t("Узел занят", "Node is busy"),
    storage_busy: t(
      "Не удалось записать этап операции. Проверьте свободное место и доступность базы.",
      "Could not save the operation stage. Check free space and database availability.",
    ),
    release_unknown: t(
      "Освобождение GPU не подтверждено. Требуется сверка.",
      "GPU release was not confirmed. Reconciliation required.",
    ),
    barrier_unknown: t(
      "Узел не подтвердил состояние блокировки. Требуется сверка.",
      "The node did not confirm the lock state. Reconciliation required.",
    ),
    game_active: t("Узел занят игрой Steam", "Steam owns the node"),
    low_free_vram: t(
      "Недостаточно свободной видеопамяти",
      "Insufficient free VRAM",
    ),
    verification_failed: t(
      "Готовность модели не подтверждена",
      "Model readiness not verified",
    ),
    PROFILE_UNSUPPORTED: t(
      "Модель или профиль узла не совпадает с настройкой Panopticat 32K",
      "Model or node profile does not match the Panopticat 32K setting",
    ),
    STANDBY: t(
      "Модель выгружена до следующего рабочего запроса.",
      "Unloaded until the next eligible job.",
    ),
    AUTO_SLEEP: t(
      "Модель выгружена автоматически. Загрузка при запуске задачи.",
      "Auto sleep. Loads on the next eligible job.",
    ),
    MODE_UNKNOWN: t("Нет свежей телеметрии", "No recent telemetry"),
    offline: t("Нет связи с контроллером", "Controller unreachable"),
    interrupted: t(
      "Прервано. Проверьте состояние на узле.",
      "Interrupted. Reconcile on the node.",
    ),
    STEAM: "Steam",
    DRAIN: t("Ожидание завершения задач", "Draining tasks"),
    BARRIER: t("Запрос блокировки", "Acquiring lock"),
    SWITCH: t("Переключение", "Switching"),
    VERIFY: t("Проверка модели", "Verifying model"),
    RECONCILE: t("Проверка после потери связи", "Checking after disconnect"),
    UNCERTAIN: t(
      "Результат неизвестен. Требуется сверка.",
      "Unknown outcome. Reconciliation required.",
    ),
    COMPLETED: t("Завершено", "Completed"),
    REFUSED: t("Отклонено", "Refused"),
  };
  const physical = (v?: number, suffix = "") =>
    v == null ? "—" : Math.round(v).toLocaleString() + suffix;
  const metrics = [
    [t("Профиль узла", "Node profile"), x.profile || "—"],
    ...(node.expected_model
      ? [
          [t("Ожидаемая модель", "Expected model"), node.expected_model],
          [
            t("Ожидаемый профиль", "Expected profile"),
            node.expected_profile || "—",
          ],
        ]
      : []),
    [t("Служба", "Service"), x.service || "—"],
    [
      t("Модель", "Model"),
      x.loaded == null
        ? "—"
        : x.loaded
          ? t("Загружена", "Loaded")
          : t("Выгружена", "Unloaded"),
    ],
    ["VRAM", physical(x.vram_mib, " MiB")],
    ["GPU", physical(x.busy_pct, "%")],
    ["Hotspot", physical(x.hotspot_c, " °C")],
    [t("Мощность", "Power"), physical(x.watts, " W")],
    [t("Свободно RAM", "Free RAM"), physical(x.ram_available_mib, " MiB")],
    [t("Запросы на узле", "Node requests"), x.active ?? "—"],
    [t("Очередь узла", "Node queue"), x.queued ?? "—"],
  ];
  async function send(mode: StrataMode) {
    if (busy || inFlight || !control || !node.interlock) return;
    if (
      !confirm(
        t(
          "Переключить общий GPU после завершения запросов?",
          "Switch the shared GPU after requests finish?",
        ) +
          " " +
          modes[mode],
      )
    )
      return;
    const id = pending?.mode === mode ? pending.id : requestId();
    setPending({ mode, id });
    wait(true);
    fail(false);
    try {
      setSent(await setStrataMode(mode, id, csrf));
      setPending(undefined);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  const unavailable =
    !!x.game ||
    !node.interlock ||
    inFlight ||
    busy ||
    !node.last ||
    Date.now() / 1000 - node.last > 36;
  return (
    <div className="strata-node">
      <div className="row wrap">
        <strong>{node.host}</strong>
        <b>{x.mode?.toUpperCase() || "—"}</b>
        {x.auto && <span>{modes.auto}</span>}
        {x.context && (
          <span>
            {x.context.toLocaleString()} · {x.model}
          </span>
        )}
        {x.game && <b>{t("Блокировка Steam", "Steam lock")}</b>}
        {x.manual && <b>{t("Ручная блокировка", "Manual lock")}</b>}
        <span className="spacer" />
        <small>
          {t("Последняя связь", "Last contact")} · {dateTime(node.last)}
        </small>
      </div>
      <dl>
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {node.reason && <small>{reasons[node.reason] || node.reason}</small>}
      {control && (
        <div className="row wrap">
          {(Object.keys(modes) as StrataMode[]).map((mode) => (
            <button
              type="button"
              key={mode}
              disabled={unavailable || (!!pending && pending.mode !== mode)}
              onClick={() => void send(mode)}
            >
              {modes[mode]}
            </button>
          ))}
        </div>
      )}
      {!node.interlock && <small>{reasons.no_shared_barrier}</small>}
      {op && (
        <p role="status">
          {modes[op.mode]} · {reasons[op.state] || op.state} ·{" "}
          {op.operation_id.slice(0, 10)} · {dateTime(op.updated)}{" "}
          {reasons[op.reason] || op.reason}
        </p>
      )}
      {node.receipt_pending && (
        <small role="alert">
          {t(
            "Служба ждёт записи результата в базу. Показан последний сохранённый этап. Повторно переключать GPU не нужно.",
            "Waiting to save the outcome. Showing the last saved stage. Do not retry the GPU switch.",
          )}
        </small>
      )}
      {failed && (
        <small role="alert">
          {t(
            "Нет подтверждения операции. Проверьте состояние узла.",
            "Operation not confirmed. Check node status.",
          )}
        </small>
      )}
    </div>
  );
}

import { useState } from "react";
import { ExternalLink, RefreshCw } from "lucide-react";
import { duration, type T } from "./api";
import { Badge, type Props } from "./views";

const date = (s: number, t: T) =>
  new Date(s * 1000).toLocaleString(t("ru-RU", "en-GB"), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const period = (m: number | undefined, key: string, t: T) =>
  m === 10080
    ? t("Неделя", "Weekly")
    : m === 1440
      ? t("Сутки", "Daily")
      : m
        ? m % 1440 === 0
          ? m / 1440 + t(" дн.", " d")
          : m % 60 === 0
            ? m / 60 + t(" ч", " h")
            : m + t(" мин", " min")
        : key === "primary"
          ? t("Основной лимит", "Primary limit")
          : t("Дополнительный лимит", "Secondary limit");
function Meter({
  label,
  t,
  used,
  reset,
}: {
  label: string;
  t: T;
  used: number;
  reset?: number | null;
}) {
  const now = Date.now() / 1000;
  const remaining = Math.max(0, 100 - used);
  const expired = reset && reset <= now;
  return (
    <div className="quota-meter">
      <div className="row wrap">
        <b>{label}</b>
        <span className="spacer" />
        <strong
          className={
            expired
              ? "dim"
              : remaining <= 10
                ? "red"
                : remaining <= 25
                  ? "gold"
                  : "green"
          }
        >
          {remaining}% {t("осталось", "left")}
        </strong>
      </div>
      <div
        className="quota-track"
        role="meter"
        aria-label={label}
        aria-valuenow={remaining}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          style={{
            width: remaining + "%",
            background: expired
              ? "var(--muted)"
              : remaining <= 10
                ? "var(--red)"
                : remaining <= 25
                  ? "var(--gold)"
                  : "var(--accent)",
          }}
        />
      </div>
      <small>
        {used}% {t("использовано", "used")}
      </small>
      {reset && (
        <small>
          {expired
            ? t("Срок снимка истёк", "Snapshot expired")
            : t("Сброс", "Reset")}{" "}
          · {date(reset, t)}
        </small>
      )}
    </div>
  );
}
export function Quotas({ t, manage, data, control }: Props) {
  const { breaker, codex_limits: c, kimi_snapshot: k } = data;
  const [busy, set] = useState(false),
    [editing, edit] = useState(false);
  const now = Date.now() / 1000;
  const labels = {
    five_hours: t("5 ч", "5 h"),
    week: t("Неделя", "Weekly"),
    month: t("Месяц", "Monthly"),
  };
  const periods = Object.keys(labels) as Array<keyof typeof labels>;
  const cooldown = Math.max(0, Math.ceil(60 - now + (c.attempt || 0)));
  const blocked =
    data.controls.force_codex ||
    data.controls.pause_kimi ||
    data.controls.paused;
  return (
    <>
      <section className="card pad quota">
        <h3>Kimi Code</h3>
        <div className="row wrap">
          <Badge s={breaker.state} />
          {blocked
            ? t("Делегирование приостановлено", "Delegation paused")
            : breaker.state === "CLOSED"
              ? t("Блокировки нет", "No active block")
              : breaker.reason || t("Проверка", "Probe")}
        </div>
        {breaker.next > 0 && (
          <small>
            {t("Следующая проверка", "Next probe")} · {date(breaker.next, t)}
          </small>
        )}
        {k.at > 0 ? (
          <>
            <p>
              {t("Ручной снимок", "Manual snapshot")} · {date(k.at, t)}
            </p>
            {k.windows.map((w) => (
              <Meter
                key={w.period}
                label={labels[w.period]}
                used={100 - w.remaining}
                reset={w.resetsAt}
                t={t}
              />
            ))}
          </>
        ) : (
          <p>
            {t(
              "Остаток неизвестен. Проверьте /usage в Kimi Code или откройте консоль.",
              "Quota unknown. Check /usage in Kimi Code or open the console.",
            )}
          </p>
        )}
        <a
          href="https://www.kimi.ai/code/console"
          target="_blank"
          rel="noopener noreferrer"
        >
          {t("Консоль Kimi Code", "Kimi Code Console")}{" "}
          <ExternalLink size={14} />
        </a>
        {manage && (
          <>
            <button onClick={() => edit(!editing)}>
              {editing
                ? t("Отмена", "Cancel")
                : t("Внести остаток", "Record remaining quota")}
            </button>
            {editing && (
              <form
                className="editor"
                onSubmit={async (ev) => {
                  ev.preventDefault();
                  const f = new FormData(ev.currentTarget);
                  const windows = periods
                    .filter((key) => f.get(key) !== "")
                    .map((key) => ({
                      period: key,
                      remaining: Number(f.get(key)),
                      resetsAt: f.get(key + "-reset")
                        ? new Date(String(f.get(key + "-reset"))).getTime() /
                          1000
                        : null,
                    }));
                  if (
                    windows.length &&
                    (await control("kimi_snapshot", null, "", { windows }))
                  )
                    edit(false);
                }}
              >
                <small>
                  {t(
                    "Заполните только известные окна. Новый снимок заменит предыдущий. Время сброса указывать необязательно.",
                    "Enter known windows only. This replaces the previous snapshot. Reset times are optional.",
                  )}
                </small>
                {periods.map((key) => (
                  <div key={key} className="quota-input">
                    <label>
                      {labels[key]} · %
                      <input
                        type="number"
                        min="0"
                        max="100"
                        name={key}
                        placeholder="—"
                      />
                    </label>
                    <label>
                      {t("Сброс", "Reset")}
                      <input type="datetime-local" name={key + "-reset"} />
                    </label>
                  </div>
                ))}
                <button className="accent">
                  {t("Сохранить снимок", "Save snapshot")}
                </button>
                {k.at > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        await control("kimi_snapshot", null, "", {
                          windows: [],
                        })
                      )
                        edit(false);
                    }}
                  >
                    {t("Очистить снимок", "Clear snapshot")}
                  </button>
                )}
              </form>
            )}
          </>
        )}
        <small>
          {t(
            "Ручные данные не управляют очередью.",
            "Manual figures do not affect routing.",
          )}
        </small>
        {breaker.downtime > 0 || breaker.since > 0 ? (
          <small>
            {t("Недоступность", "Downtime")} ·{" "}
            {duration(
              breaker.downtime + (breaker.since ? now - breaker.since : 0),
            )}
          </small>
        ) : null}
      </section>
      <section className="card pad quota">
        <h3>Codex</h3>
        {c.at > 0 && (
          <small>
            {t("Снимок аккаунта", "Account snapshot")} · {date(c.at, t)}
          </small>
        )}
        {c.failed && (
          <p role="alert">
            {t(
              "Не удалось обновить лимиты. Проверьте вход в Codex.",
              "Refresh failed. Check your Codex login.",
            )}
          </p>
        )}
        {c.at > 0 &&
          (c.failed ||
            now - c.at > 900 ||
            c.windows.some((w) => w.resetsAt && w.resetsAt <= now)) && (
            <small className="gold">
              {t(
                "Данные устарели. Обновите снимок.",
                "Snapshot is stale. Refresh to check.",
              )}
            </small>
          )}
        {c.allowed === false && (
          <p>
            {t(
              "На момент снимка обычные запросы недоступны.",
              "Ordinary usage was unavailable at capture time.",
            )}
          </p>
        )}
        {c.windows.length ? (
          c.windows.map((w) => (
            <Meter
              t={t}
              key={(w.group || "codex") + w.window}
              label={
                (w.group ? w.group + " · " : "") +
                period(w.windowDurationMins, w.window, t)
              }
              used={w.usedPercent}
              reset={w.resetsAt}
            />
          ))
        ) : (
          <p>
            {c.at
              ? t(
                  "Codex не передал окна лимитов.",
                  "No limit windows reported by Codex.",
                )
              : t("Снимок лимитов пока не получен.", "No quota snapshot yet.")}
          </p>
        )}
        {manage ? (
          <button
            disabled={busy || cooldown > 0}
            onClick={async () => {
              set(true);
              await control("codex_limits");
              set(false);
            }}
          >
            <RefreshCw size={14} />
            {busy
              ? t("Обновление…", "Reading…")
              : t("Обновить лимиты", "Refresh limits")}
            {cooldown > 0 ? " · " + cooldown + t(" с", " s") : ""}
          </button>
        ) : (
          <small>
            {t(
              "Обновление доступно в режиме управления.",
              "Control access is required to refresh.",
            )}
          </small>
        )}
        {c.tokens?.lifetimeTokens !== undefined && (
          <p>
            {t("Токены аккаунта за всё время", "Lifetime account tokens")} ·{" "}
            {c.tokens.lifetimeTokens.toLocaleString(t("ru-RU", "en-GB"))}
          </p>
        )}
        {c.tokens?.peakDailyTokens !== undefined && (
          <small>
            {t("Максимум токенов за день", "Peak daily tokens")} ·{" "}
            {c.tokens.peakDailyTokens.toLocaleString(t("ru-RU", "en-GB"))}
          </small>
        )}
        <small>
          {t(
            "Показаны только окна, полученные от Codex. Обновление вручную, без запроса модели.",
            "Only windows reported by Codex are shown. Manual refresh makes no model request.",
          )}
        </small>
      </section>
    </>
  );
}

import { lazy, Suspense, useEffect, useState } from "react";
import {
  TrainFront,
  Layers3,
  Network,
  Gamepad2,
  Monitor,
  Orbit,
  Boxes,
  Box,
  Gauge,
  Wrench,
  Bug,
  Flag,
  ShieldCheck,
} from "lucide-react";
import type { T } from "./api";
import "./vehicledemo.css";

const Preview = lazy(() => import("./ModelPreview"));
const views = [
  ["architecture", "Архитектура", "Architecture", Network],
  ["subsystems", "Подсистемы", "Subsystems", Layers3],
  ["gameplay", "Механики", "Gameplay", Gamepad2],
  ["rendering", "Рендер", "Rendering", Monitor],
  ["physics", "Физика", "Physics", Orbit],
  ["assets", "Ассеты", "Assets", Boxes],
  ["preview", "3D-модель", "3D preview", Box],
  ["benchmarks", "Бенчмарки", "Benchmarks", Gauge],
  ["debt", "Техдолг", "Technical debt", Wrench],
  ["bugs", "Ошибки", "Bugs", Bug],
  ["milestones", "Вехи", "Milestones", Flag],
  ["review", "Ревью", "Review", ShieldCheck],
] as const;
type Page = (typeof views)[number][0];
type Run = {
  task: string;
  run: string | null;
  provider: "kimi" | "codex";
  agent: string | null;
  subsystem: string | null;
  depends_on: string[];
  state: string;
  fallback: boolean;
  skills: string[];
  at: number;
  start: number | null;
  revision: string | null;
  test: string | null;
  decision: string | null;
  authority?: string;
  evidence?: { at: number; exit: number; revision: string };
};
type FileInfo = {
  mtime?: number;
  bytes?: number;
  status: string;
  dimensions?: number[];
  nodes?: number;
  meshes?: number;
  format?: string;
};
export type Snapshot = {
  head: string;
  local_skills: string[];
  missing_references: string[];
  created: number;
  revision: string;
  files: Record<string, FileInfo>;
  map: {
    views: Record<Page, string | null>;
    skills: Record<string, string[]>;
    subsystems: Record<
      string,
      { paths: string[]; depends_on: string[]; skill: string }
    >;
    pilot: Record<
      string,
      { subsystem: string; depends_on: string[]; evidence: string }
    >;
  };
  runs: Run[];
  available: Record<Run["provider"], string[]>;
};
const groups: Partial<Record<Page, string[]>> = {
  gameplay: ["survival", "workshop", "rail", "lan", "world"],
  physics: ["rail", "lec", "rail-tests", "workshop"],
  assets: ["assets"],
  rendering: ["rendering"],
  benchmarks: ["runtime", "rail-tests", "rendering"],
};
function date(timestamp: number) {
  return (
    new Date(timestamp * 1000).toISOString().slice(0, 19).replace("T", " ") +
    " UTC"
  );
}
function Document({ s, name, t }: { s: Snapshot; name: string; t: T }) {
  const meta = s.files[name];
  const [text, set] = useState<string>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (meta?.status !== "ok") return;
    const controller = new AbortController();
    fetch("/api/vehicledemo/document/" + name + "?revision=" + s.revision, {
      signal: controller.signal,
      mode: "same-origin",
      redirect: "error",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const v = await r.json();
        if (v.revision !== s.revision) throw Error();
        if (!controller.signal.aborted) set(v.text);
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [name, s.revision, meta?.status]);
  const path =
    name === "pilot" ? "docs/engine/PILOT.md" : s.map.views[name as Page];
  const sections = text?.split(/^## /m).filter((v) => v.trim());
  return (
    <section className="loc-doc">
      <header>
        <code>{path}</code>
        <small>
          {meta?.mtime
            ? t("Файл изменён", "File modified") + " · " + date(meta.mtime)
            : "—"}
        </small>
      </header>
      {failed || meta?.status !== "ok" ? (
        <p role="alert">
          {t("Источник недоступен", "Source unavailable")} ·{" "}
          {failed ? "revision_mismatch" : meta?.status}
        </p>
      ) : !text ? (
        <small>…</small>
      ) : name === "benchmarks" ? (
        sections?.map((section, i) => {
          const pick = (pattern: RegExp) =>
            [...new Set(section.match(pattern))].slice(0, 7).join(" · ") || "—";
          return (
            <details key={i} open={i === 1}>
              <summary>{section.split("\n")[0].replace(/^# /, "")}</summary>
              <dl>
                {[
                  [
                    t("Режим", "Mode"),
                    pick(
                      /headless|Wayland|Vulkan|OpenGL|Forward\+|без отрисовки|оконн[а-я]+/gi,
                    ),
                  ],
                  [
                    t("Единицы", "Units"),
                    pick(/мс|мкс|Гц|FPS|\bms\b|MiB|МиБ|%/gi),
                  ],
                  [
                    t("Платформа", "Platform"),
                    pick(
                      /Linux|Windows|Android|macOS|Radeon [\w ]+|Godot [\d.]+/gi,
                    ),
                  ],
                  [
                    t("Дата записи", "Record date"),
                    pick(/\b(?:20\d\d-\d\d-\d\d|\d\d\.\d\d\.20\d\d)\b/g),
                  ],
                  [
                    t("Ревизия замера", "Measurement revision"),
                    pick(/(?:commit|ревизия|git)\s+[a-f0-9]{7,40}\b/gi),
                  ],
                ].map(([label, v]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              <pre>{section}</pre>
            </details>
          );
        })
      ) : (
        <pre>{text}</pre>
      )}
    </section>
  );
}

function Runs({ runs, t }: { runs: Run[]; t: T }) {
  return (
    <section className="loc-runs">
      <h3>
        {t("Наблюдаемые запуски", "Observed runs")} · {runs.length}
      </h3>
      {!runs.length && (
        <small>
          {t(
            "Нет привязанных запусков. Карта не сообщает состояние работ.",
            "No linked runs. The map does not report execution.",
          )}
        </small>
      )}
      {runs.map((r) => (
        <article key={JSON.stringify([r.task, r.agent, r.run])}>
          <b>
            {r.provider === "kimi" ? "Kimi" : "Codex"} ·{" "}
            {r.fallback ? "fallback · " : ""}
            {r.state === "HANDED_OFF"
              ? t(
                  "передано, запуск не подтверждён",
                  "handed off, execution unconfirmed",
                )
              : r.state}
          </b>
          <p>
            {r.subsystem || "—"} · {r.task} · {r.run || "—"} · {r.agent || "—"}
          </p>
          <small>
            {r.start
              ? t("Старт", "Started") + " · " + date(r.start) + " · "
              : ""}
            {t("Обновление", "Updated")} · {date(r.at)} ·{" "}
            {t("Зависимости", "Dependencies")} ·{" "}
            {r.depends_on.join(", ") || "—"}
          </small>
          <code>{r.revision || "—"}</code>
          <p>
            {t("Решение", "Decision")} ·{" "}
            {r.decision || t("нет подтверждения", "unconfirmed")} {r.authority}{" "}
            · {t("Тест", "Test")} · {r.test || "—"}
          </p>
          {r.evidence && (
            <details>
              <summary>
                {t("Свидетельство проверки", "Test evidence")} · {r.test || "—"}
              </summary>
              <code>{r.evidence.revision}</code>
              <small>
                {date(r.evidence.at)} · exit {r.evidence.exit}
              </small>
            </details>
          )}
        </article>
      ))}
    </section>
  );
}

export default function VehicleDemo({ s, t }: { s: Snapshot; t: T }) {
  const [page, go] = useState<Page>("architecture");
  const m = s.map;
  const [part, choose] = useState(Object.keys(m.subsystems)[0]);
  const current = m.subsystems[part];
  const map = page === "architecture" || page === "subsystems";
  const pending = Object.keys(s.files).filter(
    (k) =>
      ["model", "paint", "instruments", "orm"].includes(k) &&
      s.files[k].status !== "ok",
  );
  const runs = s.runs.filter((r) =>
    page === "review"
      ? [
          "REVIEW_PENDING",
          "REVIEW_UNVERIFIED",
          "PROPOSAL_ACCEPTED",
          "APPROVED",
          "APPLIED",
          "CHANGES_REQUESTED",
          "REJECTED",
        ].includes(r.state) || r.decision
      : page === "architecture"
        ? true
        : page === "subsystems"
          ? r.subsystem === part
          : !!r.subsystem && groups[page]?.includes(r.subsystem),
  );
  return (
    <section className="loc card" aria-label="VEHICLEDEMO">
      <header>
        <TrainFront size={25} />
        <h2>VEHICLEDEMO</h2>
        <span>WATCH</span>
        <small>
          {t("Локальный снимок", "Local snapshot")} · {s.revision.slice(0, 12)}
          {" · "}Git HEAD · {s.head.slice(0, 9)}
        </small>
      </header>
      <div className="loc-tabs">
        {views.map(([key, ru, en, Icon]) => (
          <button
            type="button"
            data-view={key}
            aria-pressed={page === key}
            key={key}
            onClick={() => go(key)}
          >
            <Icon size={16} />
            {t(ru, en)}
          </button>
        ))}
      </div>
      {map && (
        <>
          <div className="loc-grid">
            <div>
              <h3>
                {t("Карта подсистем", "Subsystem map")} ·{" "}
                {Object.keys(m.subsystems).length}
              </h3>
              <small>
                {t(
                  "A → B означает, что A использует B. Мост опционален.",
                  "A → B means A uses B. The bridge is optional.",
                )}
              </small>
              <div className="loc-links">
                {Object.entries(m.subsystems).map(([id, node]) => (
                  <button
                    key={id}
                    aria-pressed={id === part}
                    onClick={() => choose(id)}
                  >
                    <b>{id}</b>
                    <span>
                      {node.depends_on.length
                        ? "→ " + node.depends_on.join(" · ")
                        : "—"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
            <div className="loc-focus">
              <h3>{part}</h3>
              <small>
                {t(
                  "Пути в карте · только ссылки на исходники",
                  "Map entries · source references only",
                )}
              </small>
              {current.paths.some((path) =>
                s.missing_references.includes(path),
              ) && (
                <small>
                  {t("Отсутствуют", "Missing")} ·{" "}
                  {current.paths
                    .filter((path) => s.missing_references.includes(path))
                    .join(", ")}
                </small>
              )}
              {current.paths.map((path) => (
                <code key={path}>{path}</code>
              ))}
              <p>
                {t("Рекомендация карты", "Map recommendation")} ·{" "}
                <b>{current.skill}</b>
              </p>
              <details>
                <summary>
                  {t("Кандидаты контекста", "Context candidates")}
                </summary>
                {m.skills[current.skill].map((v) => (
                  <code key={v}>{v}</code>
                ))}
              </details>
              {(["codex", "kimi"] as const).map((provider) => (
                <section key={provider}>
                  <h4>{provider === "codex" ? "Codex" : "Kimi"}</h4>
                  <small>
                    {t("Доступны локально", "Available locally")} ·{" "}
                    {[
                      ...s.available[provider],
                      ...(provider === "codex" ? s.local_skills : []),
                    ].join(", ") || t("нет доступа", "no access")}
                  </small>
                  <small>
                    {t(
                      "Рекомендован для подсистемы",
                      "Recommended for subsystem",
                    )}{" "}
                    · {current.skill}
                  </small>
                  <small>
                    {t("Подтверждённые активации", "Recorded activations")} ·{" "}
                    {s.runs
                      .filter(
                        (r) => r.provider === provider && r.subsystem === part,
                      )
                      .flatMap((r) =>
                        r.skills.map((k) => [k, r.agent, r.run].join(" / ")),
                      )
                      .join(", ") || t("нет данных", "no data")}
                  </small>
                </section>
              ))}
            </div>
          </div>
          <details className="loc-pilot" open={page === "subsystems"}>
            <summary>
              {t("Порядок проверок пилота", "Pilot verification order")} ·{" "}
              {Object.keys(m.pilot).length}
            </summary>
            <small>
              {t(
                "A → B означает, что A проверяют после B. Это спецификация.",
                "A → B means check A after B. Specification only.",
              )}
            </small>
            {Object.entries(m.pilot).map(([id, v]) => (
              <button key={id} onClick={() => choose(v.subsystem)}>
                {id} {v.depends_on.length ? "→ " + v.depends_on.join(", ") : ""}
                <code>{v.evidence}</code>
              </button>
            ))}
            <Document name="pilot" s={s} t={t} />
          </details>
        </>
      )}
      {page === "preview" ? (
        <>
          <div className="loc-files">
            {["model", "paint", "orm", "instruments"].map((k) => {
              const f = s.files[k];
              return (
                <div key={k}>
                  <b>{k === "model" ? "truck.glb" : "truck_" + k + ".png"}</b>
                  <small>
                    {f.format || f.dimensions?.join(" × ")} ·{" "}
                    {f.bytes ? (f.bytes / 1048576).toFixed(2) + " MiB" : "—"}
                  </small>
                  <small>{f.status}</small>
                </div>
              );
            })}
          </div>
          {pending.length ? (
            <p role="alert">
              {t(
                "3D не проверено. Недоступные ресурсы",
                "3D unverified. Unavailable assets",
              )}{" "}
              · {pending.join(", ")}
            </p>
          ) : (
            <Suspense fallback={<p>…</p>}>
              <Preview revision={s.revision} t={t} />
            </Suspense>
          )}
        </>
      ) : page !== "subsystems" && page !== "review" ? (
        <Document key={page} name={page} s={s} t={t} />
      ) : null}
      {(map || groups[page] || page === "review") && <Runs runs={runs} t={t} />}
    </section>
  );
}

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Cpu,
  LocateFixed,
  Minus,
  Plus,
  RefreshCw,
  Scan,
  Crosshair,
} from "lucide-react";
import { api, type T } from "./api";
import "./vectorMap.css";
import { bindPinch } from "./pinch";

type Source = { path: string; line: number; end_line: number };
type Dot = Partial<Source> & {
  kind: string;
  cluster?: number;
  symbol?: string;
  x: number;
  y: number;
  neighbors: { index: number; cosine: number }[];
};
type Result = {
  status: "OK";
  project: string;
  revision: string;
  dimensions: number;
  active?: string;
  generation?: string;
  choices?: string[];
  epoch?: number;

  encoded: number;
  total: number;
  points: Dot[];
  explained: number;
};
type Reply = Result | { status: "PENDING" | "OFFLINE" | "DISABLED" };
type Props = {
  pid: string;
  csrf: string;
  t: T;
  preview: (source: Source, rev: string) => ReactNode;
};
const styles: Record<string, [string, string, string]> = {
  code: ["var(--blue)", "Код", "Code"],
  test: ["var(--accent)", "Тесты", "Tests"],
  doc: ["var(--gold)", "Документация", "Docs"],
  architecture: ["#ac91f6", "Архитектура", "Architecture"],
  decision: ["#ed91bf", "Решения", "Decisions"],
  asset: ["#ee9054", "Ресурсы", "Assets"],
  query: ["var(--fg)", "Запрос", "Query"],
};
const color = (p: Dot) => styles[p.kind]?.[0] ?? "var(--muted)";
const file = (p: Dot) => p.path?.split("/").at(-1) ?? "";
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));
const initial = { z: 1, x: 0, y: 0 };
function scaled(v: typeof initial, factor: number, x = 0, y = 0) {
  const z = clamp(v.z * factor, 1, 7);
  return z <= 1
    ? initial
    : { z, x: x + ((v.x - x) * z) / v.z, y: y + ((v.y - y) * z) / v.z };
}
function layout(points: Dot[]) {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const xmin = Math.min(...xs),
    xmax = Math.max(...xs),
    ymin = Math.min(...ys),
    ymax = Math.max(...ys);
  const scale = Math.min(
    534 / Math.max(1e-8, xmax - xmin),
    308 / Math.max(1e-8, ymax - ymin),
  );
  return points.map((p) => ({
    x: (p.x - (xmin + xmax) / 2) * scale,
    y: ((ymin + ymax) / 2 - p.y) * scale,
  }));
}
type XY = { x: number; y: number };
// Move only the labels. Dense or identical vectors still share their PCA coordinates.
function callouts(focus: XY, neighbors: XY[]) {
  const labels: (XY | null)[] = [];
  const distance = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const p of neighbors) {
    let label: XY | null = null;
    if (p.x >= 0 && p.x <= 620 && p.y >= 0 && p.y <= 408) {
      const angle = Math.atan2(p.y - focus.y, p.x - focus.x);
      outer: for (const radius of [22, 34, 48, 66, 88, 112]) {
        for (let i = 0; i < 16; i++) {
          const a = angle + ((i % 2 ? -1 : 1) * Math.ceil(i / 2) * Math.PI) / 8;
          const point = {
            x: p.x + radius * Math.cos(a),
            y: p.y + radius * Math.sin(a),
          };
          if (
            point.x < 12 ||
            point.x > 608 ||
            point.y < 12 ||
            point.y > 396 ||
            distance(focus, point) < 29
          )
            continue;
          if (labels.some((other) => other && distance(other, point) < 25))
            continue;
          if (neighbors.some((other) => distance(other, point) < 18)) continue;
          label = point;
          break outer;
        }
      }
    }
    labels.push(label);
  }
  return labels;
}
function Scatter({
  data,
  question,
  t,
  preview,
}: Props & { data: Result; question: string }) {
  const points = data.points;
  const query = points.findIndex((p) => p.kind === "query");
  const [focus, select] = useState(
    query >= 0
      ? query
      : points.reduce(
          (best, p, i) =>
            (p.neighbors[0]?.cosine ?? -1) >
            (points[best].neighbors[0]?.cosine ?? -1)
              ? i
              : best,
          0,
        ),
  );
  const [hover, over] = useState<number>();
  const [view, setView] = useState(initial);
  const [filter, filterBy] = useState("");
  const drag = useRef<{
    x: number;
    y: number;
    ox: number;
    oy: number;
    id: number;
    moved: boolean;
  } | null>(null);
  const chart = useRef<SVGSVGElement>(null);
  const current = points[focus],
    near = current.neighbors;
  const label = (p: Dot) =>
    p.kind === "query" ? question : (p.symbol || file(p)) + " · " + p.line;
  const kind = (k: string) => (styles[k] ? t(styles[k][1], styles[k][2]) : k);
  const coords = layout(points).map((p) => ({
    x: 310 + view.x + view.z * p.x,
    y: 204 + view.y + view.z * p.y,
  }));
  const selected = coords[focus];
  const labels = callouts(
    selected,
    near.map(({ index }) => coords[index]),
  );
  const active = hover ?? focus;
  const keys = [...new Set(points.map((p) => p.kind))];
  const [groups, group] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const matches = points
    .map((p, i) => ({ p, i }))
    .filter(({ p }) =>
      ((p.path ?? "") + " " + label(p))
        .toLowerCase()
        .includes(filter.toLowerCase()),
    );
  function jump(i: number) {
    select(i);
    setView(initial);
    over(undefined);
    setShowFind(false);
  }
  const lastView = useRef(view);
  useLayoutEffect(() => {
    lastView.current = view;
  }, [view]);
  function zoom(factor: number) {
    setView((v) => scaled(v, factor));
  }
  useEffect(() => {
    const svg = chart.current!;
    const position = (cx: number, cy: number) => {
      const matrix = svg.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(cx, cy).matrixTransform(matrix.inverse());
      return { x: point.x - 310, y: point.y - 204 };
    };
    const cleanup = bindPinch(
      svg,
      (cx, cy) => {
        const pt = position(cx, cy);
        if (!pt) return;
        drag.current = null;
        over(undefined);
        const start = lastView.current;
        return (k) => setView(scaled(start, k, pt.x, pt.y));
      },
      true,
    );
    function wheel(e: WheelEvent) {
      if (e.ctrlKey) return;
      e.preventDefault();
      const pt = position(e.clientX, e.clientY);
      if (!pt) return;
      const factor = Math.exp(clamp(-e.deltaY * 0.006, -0.4, 0.4));
      setView((v) => scaled(v, factor, pt.x, pt.y));
    }
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cleanup();
      svg.removeEventListener("wheel", wheel);
    };
  }, []);
  return (
    <div className="vm-body">
      <div className="vm-stage">
        <div className="vm-heading">
          <div>
            <b>
              {t("Фрагменты", "Fragments")} ·{" "}
              {points.length - Number(query >= 0)} / {data.encoded}
            </b>
            <span>
              {t("Векторов в индексе", "Vectors in index")} {data.encoded} /{" "}
              {data.total} · {data.revision.slice(0, 8)}
            </span>
          </div>
          <div className="vm-tools">
            <button
              aria-label={t("Уменьшить", "Zoom out")}
              onClick={() => zoom(0.75)}
            >
              <Minus size={15} />
            </button>
            <button
              aria-label={t("Вписать граф", "Fit graph")}
              onClick={() => setView(initial)}
            >
              <Scan size={15} />
            </button>
            <button
              aria-label={t("Увеличить", "Zoom in")}
              onClick={() => zoom(1.35)}
            >
              <Plus size={15} />
            </button>
          </div>
        </div>
        <div className="vm-plot">
          <svg
            viewBox="0 0 620 408"
            ref={chart}
            role="group"
            aria-label={t("Проекция векторов", "Vector projection")}
            onPointerDown={(e) => {
              if (!e.isPrimary) {
                drag.current = null;
                return;
              }
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                ox: view.x,
                oy: view.y,
                id: e.pointerId,
                moved: false,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || !e.buttons || d.id !== e.pointerId || view.z === 1)
                return;
              const dx = e.clientX - d.x,
                dy = e.clientY - d.y;
              if (Math.hypot(dx, dy) > 4) {
                d.moved = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                over(undefined);
                const scale = e.currentTarget.getScreenCTM()!.a;
                setView({
                  ...view,
                  x: clamp(d.ox + dx / scale, -260 * view.z, 260 * view.z),
                  y: clamp(d.oy + dy / scale, -160 * view.z, 160 * view.z),
                });
              }
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onPointerLeave={() => over(undefined)}
          >
            <g className="vm-grid">
              {Array.from({ length: 11 }, (_, i) => (
                <line
                  key={i}
                  x1={10 + i * 60}
                  x2={10 + i * 60}
                  y1={0}
                  y2={408}
                />
              ))}
              {Array.from({ length: 7 }, (_, i) => (
                <line
                  key={i}
                  x1={0}
                  x2={620}
                  y1={24 + i * 60}
                  y2={24 + i * 60}
                />
              ))}
            </g>
            {near.map(({ index }, i) => (
              <line
                key={index}
                x1={selected.x}
                y1={selected.y}
                x2={coords[index].x}
                y2={coords[index].y}
                stroke={color(current)}
                strokeOpacity={0.78 - 0.105 * i}
                strokeWidth={1.6}
                strokeDasharray={i ? "4 3" : undefined}
              />
            ))}
            {points.map((p, i) => {
              const xy = coords[i],
                isFocus = i === focus,
                isNear = near.some((n) => n.index === i),
                hot = isFocus || isNear || i === hover || i === query;
              return (
                <g
                  className="vm-dot"
                  opacity={
                    groups &&
                    current.cluster &&
                    p.cluster !== current.cluster &&
                    i !== focus
                      ? 0.16
                      : 1
                  }
                  key={i}
                  transform={"translate(" + xy.x + "," + xy.y + ")"}
                  role="button"
                  aria-label={label(p)}
                  aria-pressed={isFocus}
                  tabIndex={isFocus ? 0 : -1}
                  onPointerEnter={() => over(i)}
                  onPointerLeave={() => over(undefined)}
                  onClick={() => {
                    select(i);
                    over(undefined);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") select(i);
                    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                      e.preventDefault();
                      const j =
                        (i + points.length + (e.key === "ArrowLeft" ? -1 : 1)) %
                        points.length;
                      jump(j);
                      chart.current
                        ?.querySelectorAll<SVGGElement>(".vm-dot")
                        [j]?.focus();
                    }
                  }}
                >
                  <title>{label(p)}</title>
                  <circle r={9} fill="transparent" />
                  {hot && (
                    <circle
                      r={isFocus ? 13 : 8}
                      stroke={color(p)}
                      fill={color(p)}
                      fillOpacity={0.14}
                      strokeOpacity={isFocus ? 1 : 0.5}
                    />
                  )}
                  {i === query ? (
                    <path d="M0 -9 L8 0 L0 9 L-8 0Z" fill={color(p)} />
                  ) : (
                    <circle
                      r={hot ? 5 : 3.6}
                      stroke="var(--bg)"
                      fill={color(p)}
                      fillOpacity={hot ? 1 : 0.68}
                    />
                  )}
                </g>
              );
            })}
            <g pointerEvents="none" aria-hidden="true">
              {labels.map((pt, i) => {
                const index = near[i].index;
                return (
                  pt && (
                    <line
                      key={index}
                      x1={coords[index].x}
                      y1={coords[index].y}
                      x2={pt.x}
                      y2={pt.y}
                      stroke={color(points[index])}
                      strokeWidth={1.3}
                    />
                  )
                );
              })}
              <g
                transform={`translate(${selected.x},${selected.y})`}
                stroke="var(--bg)"
                strokeWidth={1.5}
                fill={color(current)}
              >
                {query === focus ? (
                  <path d="M0 -10 L9 0 L0 10 L-9 0Z" />
                ) : (
                  <circle r={6} />
                )}
              </g>
              {labels.map(
                (pt, i) =>
                  pt && (
                    <g key={i} transform={`translate(${pt.x},${pt.y})`}>
                      <circle
                        r={10}
                        stroke={color(points[near[i].index])}
                        fill="var(--bg)"
                        strokeWidth={1.5}
                      />
                      <text
                        y={4}
                        textAnchor="middle"
                        fill="var(--fg)"
                        className="vm-rank"
                      >
                        {i + 1}
                      </text>
                    </g>
                  ),
              )}
            </g>
          </svg>
          <div className="vm-legend">
            {keys.map((k) => (
              <span key={k}>
                <i style={{ background: styles[k]?.[0] }} />
                {kind(k)}
              </span>
            ))}
          </div>
        </div>
        <div className="vm-caption">
          <Crosshair size={14} />
          <code title={points[active].path}>
            {points[active].path
              ? points[active].path + "#L" + points[active].line
              : question}
          </code>
          <button
            aria-expanded={showFind}
            onClick={() => setShowFind(!showFind)}
          >
            {t("Найти точку", "Find point")}
          </button>
        </div>
        {showFind && (
          <div className="vm-find">
            <input
              autoFocus
              aria-label={t("Файл или символ", "File or symbol")}
              placeholder={t("Файл или символ", "File or symbol")}
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            />
            {matches.map(({ p, i }) => (
              <button key={i} onClick={() => jump(i)}>
                {p.path} · {label(p)}
              </button>
            ))}
            {!matches.length && (
              <small>
                {t("В выборке нет совпадений", "No match in sample")}
              </small>
            )}
          </div>
        )}
      </div>
      <div className="vm-side">
        <div className="vm-focus">
          <small style={{ color: color(current) }}>{kind(current.kind)}</small>
          <b>{current.symbol || file(current) || question}</b>
          {current.cluster && (
            <button
              title={t(
                "Взаимные соседи в 256 измерениях. Зависимость не подтверждена.",
                "Mutual neighbors in 256 dimensions. No dependency inferred.",
              )}
              aria-pressed={groups}
              onClick={() => group(!groups)}
            >
              {groups
                ? t("Все группы", "All groups")
                : t("Подсветить группу", "Highlight cluster")}{" "}
              · {points.filter((p) => p.cluster === current.cluster).length}
            </button>
          )}
          {current.path && (
            <code>
              {current.path} · L{current.line}
              {current.end_line !== current.line ? "–" + current.end_line : ""}
            </code>
          )}
          {query >= 0 && focus !== query && (
            <button onClick={() => jump(query)}>
              <LocateFixed size={14} />
              {t("К запросу", "Back to query")}
            </button>
          )}
        </div>
        <div className="vm-near">
          <b>{t("Ближайшие фрагменты", "Nearest fragments")}</b>
          <small>cos · 256D</small>
        </div>
        {near.map(({ index, cosine }, i) => {
          const p = points[index];
          return (
            <button
              key={index}
              className="vm-match"
              onClick={() => jump(index)}
              onPointerEnter={() => over(index)}
              onPointerLeave={() => over(undefined)}
            >
              <span style={{ color: color(p) }}>{i + 1}</span>
              <div>
                <b>{p.symbol || file(p)}</b>
                <small title={p.path}>
                  {p.path} · {p.line}
                </small>
                <div className="vm-bar">
                  <i
                    style={{
                      width: 100 * Math.max(0, cosine) + "%",
                      background: color(p),
                    }}
                  />
                </div>
              </div>
              <code>{cosine.toFixed(3)}</code>
            </button>
          );
        })}
        {!near.length && (
          <p>
            {t(
              "Для сравнения нужен ещё один вектор.",
              "One more vector is needed to compare.",
            )}
          </p>
        )}
      </div>
      {current.path && (
        <details className="vm-source memory-results" key={focus}>
          <summary>
            {t("Открыть исходник", "Open source")} · {file(current)}:
            {current.line}
          </summary>
          {preview(
            {
              path: current.path,
              line: current.line!,
              end_line: Math.min(current.line! + 40, current.end_line!),
            },
            data.revision,
          )}
        </details>
      )}
      <div className="vm-about">
        <strong>PCA · 256 → 2</strong>{" "}
        <span>
          {data.explained
            ? t("Сохранено дисперсии", "Variance retained") +
              " ≈ " +
              (data.explained * 100).toFixed(1) +
              "%. "
            : t(
                "Фрагменты совпадают в проекции. ",
                "No variance in the projection. ",
              )}
          {t(
            "Точка — фрагмент файла, ромб — запрос. Связи показывают ближайшие векторы по косинусу, где 1 означает одно направление. Расстояния на плоскости приближённые. Для выбранной точки сравнивается выборка, для запроса — весь готовый индекс. При отборе контекста дополнительно учитываются слова и повторы.",
            "Dots are file fragments. The diamond is your query. Links use cosine similarity, with 1 for the same direction. Planar distances are approximate. Point neighbors use this sample, query neighbors use the encoded index. Context selection also considers keywords and duplicates.",
          )}
        </span>
      </div>
    </div>
  );
}
export default function VectorMap(props: Props) {
  const { t, csrf, pid } = props;
  const [result, set] = useState<{ data: Result; question: string }>();
  const [text, change] = useState("");
  const [pending, wait] = useState(false);
  const [message, hint] = useState("");
  const ref = useRef<AbortController | undefined>(undefined);
  async function load(query: string, generation?: string) {
    ref.current?.abort();
    const c = new AbortController();
    ref.current = c;
    wait(true);
    hint("");
    try {
      const res = await api<Reply>(
        "vector-map/" + encodeURIComponent(pid),
        { query, generation },
        csrf,
        c.signal,
      );
      if (c.signal.aborted) return;
      if (res.status === "OK" && res.project === pid) {
        set({ data: res, question: query });
        if (!res.encoded)
          hint(
            t("Фрагментов в индексе: ", "Indexed fragments: ") +
              res.total +
              t(
                ". Векторы ещё не подготовлены. Проверьте локальный NPU или обновите карту позже.",
                ". No vectors yet. Check your local NPU or refresh later.",
              ),
          );
      } else {
        if (res.status !== "OFFLINE" || result?.question) set(undefined);
        hint(
          res.status === "OFFLINE"
            ? t(
                "Локальный NPU недоступен. Запрос не нанесён на карту.",
                "Local NPU unavailable. Query not mapped.",
              )
            : res.status === "DISABLED"
              ? t(
                  "Структурный индекс отключён.",
                  "Structural indexing disabled.",
                )
              : t(
                  "Для текущей ревизии ещё нет индекса. Обновите карту позже.",
                  "No index for this revision yet. Refresh later.",
                ),
        );
      }
    } catch {
      if (!c.signal.aborted) {
        set(undefined);
        hint(
          t(
            "Проверьте доступ и ревизию. Возможно, другая карта ещё строится.",
            "Check permissions and revision. Another map may be loading.",
          ),
        );
      }
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  useEffect(() => {
    void load("");
    return () => ref.current?.abort();
  }, [pid, csrf]);
  return (
    <>
      {result?.data.choices && result.data.choices.length > 1 && (
        <div className="row wrap">
          <small>{t("Версия на карте", "Map version")}</small>
          {result.data.choices.map((g) => (
            <button
              type="button"
              key={g}
              aria-pressed={g === result.data.generation}
              disabled={pending}
              onClick={() => {
                change("");
                void load("", g);
              }}
            >
              {g === result.data.active
                ? t("Действующая", "Active")
                : t("Сравнить", "Compare")}{" "}
              · {g.slice(0, 9)}
            </button>
          ))}
        </div>
      )}
      <form
        className="vm-query"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (!pending && text.trim())
            void load(text.trim(), result?.data.generation);
        }}
      >
        <input
          aria-label={t("Фраза для карты", "Map query")}
          placeholder={t(
            "Введите фразу, чтобы увидеть близкие фрагменты",
            "Enter a phrase to show nearby fragments",
          )}
          value={text}
          maxLength={240}
          onChange={(ev) => change(ev.target.value)}
        />
        <button disabled={pending || !text.trim() || !result?.data.encoded}>
          <Cpu size={15} />
          {t("Показать на карте", "Map query")} · NPU
        </button>
        <button
          type="button"
          aria-label={t("Обновить карту", "Refresh map")}
          disabled={pending}
          onClick={() => {
            change("");
            void load("");
          }}
        >
          <RefreshCw size={15} />
        </button>
      </form>
      {pending && (
        <small role="status">
          {t("Строим проекцию…", "Projecting vectors…")}
        </small>
      )}
      {message && <p role="status">{message}</p>}
      {result?.data.points.length ? (
        <Scatter
          key={
            result.data.revision +
            result.question +
            result.data.encoded +
            result.data.generation
          }
          {...props}
          {...result}
        />
      ) : null}
    </>
  );
}

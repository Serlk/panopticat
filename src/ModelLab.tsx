import {
  DecisionHistory,
  type DecisionSource,
  type DecisionPin,
} from "./DecisionHistory";
import { StrataCosts } from "./StrataCosts";
import { StrataPair } from "./StrataPair";
import { TrainingCosts } from "./TrainingCosts";
import { AdapterTrials } from "./AdapterTrials";
import { ClassifierTrials } from "./ClassifierTrials";
import { deliverySummary, modelSummary } from "./delivery";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Cpu, FlaskConical, RefreshCw } from "lucide-react";
import {
  api,
  HttpError,
  duration,
  type Data,
  type EventRow,
  type Project,
  type T,
} from "./api";
import {
  trainingKey,
  type TrainingStarts,
  type StartIntent,
} from "./trainingStarts";
import { useSnapshot } from "./centerApi";
import { CenterFields, CenterMessage, dateTime } from "./centerParts";
import { searchMatcher } from "./filter";
import { IndexProposals } from "./IndexProposals";
import { RecipeComparison } from "./RecipeComparison";
import { LabPeriods } from "./LabPeriods";
import { ProjectCards } from "./labPlugins";
import { LabReplay, type ReplayEvent } from "./labReplay";
import { Picker } from "./Picker";
import { RagUsage } from "./RagUsage";
import { Badge } from "./views";
import {
  asSnapshot,
  validPilotInputs,
  isRunReceipt,
  type RunReceipt,
  workloadBreakdown,
  type WorkloadSource,
  liveNodes,
  type NodeFeed,
  boundedInt,
  canTrain,
  cloudTokensPerAccepted,
  perDelivery,
  type Workflow,
  type RagCosts,
  type SkillReport,
  ragPerDelivery,
  comparisonMetricRows,
  inferenceFor,
  requestStages,
  type InferenceMeasurement,
  type PairedBenchmark,
  comparisonMetricNames,
  datasetKey,
  datasetRef,
  eligibleActions,
  type JobAction,
  type LabAction,
  type LabCohort,
  type ExecutionEnvironment,
  type LabComparison,
  type LabDataset,
  type LabJob,
  type LabMethod,
  type LabModel,
  type LabNode,
  type NodeInventory,
  type LabSnapshot,
} from "./labModel";
import "./centers.css";
import "./lab.css";

const LabCharts = lazy(() => import("./LabCharts"));

type Props = {
  starts: TrainingStarts;
  project: string;
  projects: Project[];
  choose: (project: string) => void;
  events: EventRow[];
  monitor: Data;
  query: string;
  csrf: string;
  efficiency: boolean;
  t: T;
};

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card pad lab-panel" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="lab-empty">{children}</p>;
}

function number(value: number | null | undefined, t: T, digits = 2) {
  return typeof value === "number" && Number.isFinite(value)
    ? value.toLocaleString(t("ru-RU", "en-US"), {
        maximumFractionDigits: digits,
      })
    : "—";
}

function unit(value: number | null, label: string, t: T) {
  return value == null ? "—" : number(value, t) + " " + label;
}

function methodName(method: string, t: T) {
  return method === "linear"
    ? t("Линейный классификатор", "Linear classifier")
    : method === "rerank"
      ? t("Ранжирование RAG", "RAG reranker")
      : method === "lora"
        ? "LoRA · GPT-2 · CPU"
        : method === "dpo"
          ? "DPO · LoRA · GPT-2 · CPU"
          : method === "distillation"
            ? t("Дистилляция · LoRA · CPU", "Distillation · LoRA · CPU")
            : method;
}

function targetName(mode: string, t: T) {
  return mode === "offline_logits"
    ? t("Полные логиты", "Dense logits")
    : t("Ответы", "Responses");
}

function allow(value: boolean, t: T) {
  return value ? t("Разрешено", "Allowed") : t("Запрещено", "Denied");
}

function InventoryCard({ row, t }: { row: NodeInventory; t: T }) {
  const data = row.status === "OBSERVED" ? row.inventory : undefined;
  const states = {
    OBSERVED: t("Снимок", "Snapshot"),
    CHECKING: t("Проверяется", "Checking"),
    INVALID: t("Данные не прошли проверку", "Invalid report"),
    UNAVAILABLE: t("Проверка не удалась", "Probe failed"),
    STALE: t("Устарел", "Stale"),
  };
  const labels: Record<string, string> = {
    NO_AMD_DEVICE: t("Устройство AMD не обнаружено", "No AMD device detected"),
    DEVICE_SELECTION_REQUIRED: t(
      "Выберите устройство",
      "Device selection required",
    ),
    DEVICE_UNVERIFIED: t(
      "Устройство или доступ к нему не подтверждены",
      "Device or access unverified",
    ),
    KFD_DENIED: t("Нет доступа к KFD", "KFD unavailable"),
    TORCH_CPU: t(
      "В проверенной сборке PyTorch нет HIP",
      "The inspected PyTorch build lacks HIP",
    ),
    TORCH_CUDA: t("Сборка PyTorch для CUDA", "PyTorch built for CUDA"),
    TORCH_UNKNOWN: t("Сборка PyTorch не определена", "PyTorch build unknown"),
    ROCM_VERSION_UNKNOWN: t(
      "Версия ROCm не определена",
      "Unknown ROCm version",
    ),
    MATRIX_UNVERIFIED: t(
      "Совместимость ОС и библиотек не подтверждена",
      "OS and library compatibility unverified",
    ),
    NO_GPU_TEST: t(
      "Вычисления на GPU не проверены",
      "GPU computation not tested",
    ),
    NO_EXCLUSIVE_LEASE: t(
      "Нет подтверждения эксклюзивного доступа",
      "No exclusive lease confirmed",
    ),
  };
  return (
    <article className="lab-record lab-inventory">
      <div className="row wrap lab-title">
        <Cpu size={17} />
        <strong>{row.id}</strong>
        <small>
          {row.mode} · {states[row.status]}
        </small>
      </div>
      <small>
        {dateTime(row.observed_at)} ·{" "}
        {t("Обучение на GPU заблокировано", "GPU training blocked")}
      </small>
      {data && (
        <>
          <CenterFields
            entries={[
              [
                t("Система", "System"),
                [data.os, data.release, data.kernel]
                  .filter(Boolean)
                  .join(" · "),
              ],
              ["CPU", number(data.cpu, t, 0)],
              [
                t("RAM свободно / всего", "RAM free / total"),
                unit(data.free_mib, "MiB", t) +
                  " / " +
                  unit(data.ram_mib, "MiB", t),
              ],
              [
                t("Свободно на диске", "Disk available"),
                unit(data.disk_mib, "MiB", t),
              ],
              ["Python", data.python],
              [
                "PyTorch",
                [data.packages.torch ?? "—", data.backend].join(" · "),
              ],
              ["ROCm / HIP", (data.rocm ?? "—") + " / " + (data.hip ?? "—")],
            ]}
          />
          {data.gpus.map((gpu, i) => (
            <CenterFields
              key={i}
              entries={[
                [
                  "GPU " + i,
                  [gpu.gfx ?? "—", gpu.pci, gpu.driver]
                    .filter(Boolean)
                    .join(" · "),
                ],
                [
                  t("VRAM занято / всего", "VRAM used / total"),
                  unit(gpu.used_mib, "MiB", t) +
                    " / " +
                    unit(gpu.vram_mib, "MiB", t),
                ],
                [
                  t("Загрузка GPU", "GPU utilization"),
                  unit(gpu.busy_pct, "%", t),
                ],
              ]}
            />
          ))}
          <details>
            <summary>
              {t("Причины блокировки и среда", "Blockers and environment")} ·{" "}
              {row.blockers.length}
            </summary>
            <ul>
              {row.blockers.map((code) => (
                <li key={code}>{labels[code] ?? code}</li>
              ))}
            </ul>
            <small>
              {t(
                "Метаданные системного Python. Прочерк означает отсутствие подтверждённых сведений.",
                "System Python metadata. A dash means no confirmed version.",
              )}
            </small>
            <CenterFields
              entries={Object.entries(data.packages).map(([name, value]) => [
                name,
                value ?? "—",
              ])}
            />
            <small>{t("Отпечаток среды", "Environment fingerprint")}</small>
            <code>{row.fingerprint}</code>
            <small>{t("Проверяющая программа", "Probe digest")}</small>
            <code>{row.probe}</code>
          </details>
        </>
      )}
    </article>
  );
}

function NodeCard({ node, t }: { node: LabNode; t: T }) {
  const local = node.id === "local-cpu";
  const labels: Record<string, string> = {
    STRATA_BRIDGE: t("Подключение к Strata", "Strata client"),
    P100_BRIDGE: t("Подключение к P100", "P100 client"),
    REMOTE_INFERENCE: t("Запрос Strata", "Strata inference"),
    DISABLED: t("Отключён", "Disabled"),
    PROVIDER_UNAVAILABLE: t("Провайдер недоступен", "Provider unavailable"),
    UNKNOWN: t("Нет данных", "Unknown"),
    TEST: t("Проверка", "Test"),
    TRAINING: t("Обучение", "Training"),
    WORKSPACE: t("Рабочая среда", "Workspace"),
    EMBEDDINGS: t("Векторизация", "Embeddings"),
    COMPILATION: t("Сборка", "Build"),
    INFERENCE: t("Локальная модель", "Local inference"),
    RENDERING: t("Рендер", "Rendering"),
    GAMING: t("Игровой режим", "Gaming"),
    ACTIVE: t("Активна", "Active"),
    STALE: t("Нет свежих данных", "Stale"),
    VERIFYING: t("Проверяется остановка", "Verifying stop"),
    RESERVED: t("Зарезервировано", "Reserved"),
    reserved: t("Ресурс занят", "Reserved"),
    training: t("Резерв обучения", "Training reservation"),
    busy: t("Занят", "Busy"),
    low_ram: t("Мало памяти", "Low memory"),
    draining: t("Новые запуски приостановлены", "Draining"),
  };
  const yesNo = (value: boolean | null | undefined) =>
    value == null ? "—" : value ? t("Да", "Yes") : t("Нет", "No");
  const fields: [string, ReactNode][] = [
    [t("Обновлено", "Observed"), dateTime(node.observed_at)],
    [t("Свободная RAM", "Free RAM"), unit(node.ram_free_mb, "MiB", t)],
    [t("Температура", "Temperature"), unit(node.temperature_c, "°C", t)],
  ];
  if (local) {
    fields.push(
      ["CPU", unit(node.cpu_percent, "%", t)],
      [t("Логические CPU", "Logical CPUs"), number(node.logical_cpus, t, 0)],
      [t("Процессы ОС", "OS processes"), number(node.process_count, t, 0)],
      [
        t("Свободно на диске", "Free disk space"),
        unit(node.disk_free_mb ?? null, "MiB", t),
      ],
      [
        t("Доступ к NPU", "NPU access"),
        node.npu_reservation
          ? (labels[node.npu_reservation] ?? node.npu_reservation)
          : node.npu == null
            ? "—"
            : node.npu
              ? t("Сокет доступен", "Socket available")
              : t("Сокет недоступен", "Socket unavailable"),
      ],
    );
    for (const gpu of node.gpus ?? []) {
      fields.push(
        ["GPU " + gpu.index, unit(gpu.busy_percent, "%", t)],
        [
          "VRAM " + gpu.index,
          unit(gpu.vram_used_mb, "MiB", t) +
            " / " +
            unit(gpu.vram_total_mb, "MiB", t),
        ],
      );
    }
  } else {
    fields.push(
      ["GPU", unit(node.gpu_percent ?? null, "%", t)],
      [t("Занятая VRAM", "Used VRAM"), unit(node.vram_used_mb, "MiB", t)],
      [
        t("Модель узла", "Node model"),
        node.model && node.model !== "UNKNOWN" ? node.model : "—",
      ],
      [t("Чтение проекта", "Project read access"), yesNo(node.project_read)],
      [t("Модель в памяти", "Model loaded"), yesNo(node.loaded)],
      [
        t("Запросы / очередь", "Active / queued"),
        number(node.inference_active, t, 0) +
          " / " +
          number(node.inference_queued, t, 0),
      ],
      [t("Игра запущена", "Game active"), yesNo(node.game)],
      [
        t("Допуск запросов", "Request admission"),
        node.admission === ""
          ? t("Разрешён", "Allowed")
          : (labels[node.admission ?? ""] ?? (node.admission || "—")),
      ],
    );
  }
  if (!local && node.recovery) {
    fields.push(
      [
        t("После обрыва", "After disconnect"),
        node.recovery === "OPERATOR"
          ? t("Проверка оператором", "Operator verification")
          : t("Требуется подтверждение узла", "Node receipt required"),
      ],
      [
        t("Канал адаптера", "Adapter transport"),
        node.access === "LOOPBACK_TUNNEL"
          ? t("Локальный туннель", "Loopback tunnel")
          : "—",
      ],
    );
  }
  fields.push([
    t("Новое обучение", "New training"),
    node.training
      ? t("Доступно", "Available")
      : node.reservation
        ? (labels[node.reservation] ?? node.reservation)
        : t("Недоступно", "Unavailable"),
  ]);
  if (node.lease)
    fields.push([
      t("Обучение проекта", "Project training"),
      <code>{node.lease}</code>,
    ]);
  return (
    <article className="lab-record">
      <div className="row wrap lab-title">
        <Cpu size={17} />
        <strong>{node.id}</strong>
        <Badge s={node.health} />
        <small>{node.mode}</small>
        {node.draining && <small>{labels.draining}</small>}
      </div>
      <CenterFields entries={fields} />
      {node.workloads && (
        <div className="lab-list">
          <strong>
            {t("Резервы узла", "Node reservations")} · {node.workloads.length}
          </strong>
          {node.workloads.map((row, index) => (
            <div
              className="row wrap lab-title"
              key={row.device + row.since + index}
            >
              <Badge s={row.device} />
              <span>{labels[row.kind] ?? row.kind}</span>
              <small>{labels[row.state] ?? row.state}</small>
              {row.task_id && (
                <code title={row.task_id}>{row.task_id.slice(0, 10)}</code>
              )}
              <small title={t("Начало", "Started")}>
                {dateTime(row.since)}
              </small>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

function MetricFields({
  metrics,
  t,
}: {
  metrics: Record<string, number>;
  t: T;
}) {
  const entries = Object.entries(metrics);
  const preferenceNames: Record<string, string> = {
    relative_wins: t("Доля пар с ростом отрыва", "Share with improved margin"),
    relative_ties: t(
      "Доля пар без изменения отрыва",
      "Share with unchanged margin",
    ),
    pair_accuracy: t(
      "Доля предпочтённых ответов с большей вероятностью",
      "Share of preferred answers ranked higher",
    ),
    pair_ties: t("Равные вероятности", "Equal probabilities"),
  };
  const display = (key: string) => preferenceNames[key] ?? key;
  return entries.length ? (
    <CenterFields
      entries={entries.map(([key, value]) => [
        key.startsWith("baseline_")
          ? t("Контроль", "Control") +
            " · " +
            display(key.slice("baseline_".length))
          : display(key),
        number(value, t, 5),
      ])}
    />
  ) : (
    <Empty>{t("Метрики пока отсутствуют", "No recorded metrics yet")}</Empty>
  );
}

const comparisonStatuses = {
  PASSED: ["Критерии выполнены", "Acceptance criteria met", "green"],
  NOT_IMPROVED: [
    "Улучшение не подтверждено",
    "No confirmed improvement",
    "muted",
  ],
  INCONCLUSIVE: ["Недостаточно данных", "Insufficient evidence", "muted"],
  BLOCKED: ["Заблокировано", "Blocked", "red"],
} as const;

const comparisonReasons: Record<string, [string, string]> = {
  invalid_report: ["Не совпадает отпечаток отчёта.", "Report digest mismatch."],
  evidence_lost: [
    "Пропущены обязательные сведения.",
    "Required evidence was lost.",
  ],
  insufficient_coverage: [
    "Недостаточно контрольных групп по типам сведений.",
    "Not enough groups per evidence type.",
  ],
  offline_only: [
    "Проверка пройдена. Только офлайн, без подключения к поиску.",
    "Passed offline. Not enabled for search.",
  ],
  no_reduction: [
    "Размер контекста не уменьшился.",
    "No reduction in context size.",
  ],
  signal_not_beaten: [
    "Кандидат не прошёл сравнение с правилом. Проверьте F1, ошибки и потери.",
    "Candidate did not beat the rule. Check F1, errors and loss.",
  ],
  insufficient_incidents: [
    "Нужно по 30 независимых случаев каждого класса.",
    "At least 30 independent incidents per class are needed.",
  ],
  insufficient_groups: [
    "Мало независимых групп.",
    "Too few independent groups.",
  ],
  baseline_not_beaten: [
    "Кандидат не превзошёл результат рабочего алгоритма по условиям проверки.",
    "The candidate did not meet the improvement criteria against the production algorithm.",
  ],
  incumbent_not_beaten: [
    "Кандидат не превзошёл результат действующей модели по условиям проверки.",
    "The candidate did not meet the improvement criteria against the active model.",
  ],
  permission_withdrawn: [
    "Допуск к контрольным данным отозван.",
    "Permission to use the holdout data was withdrawn.",
  ],
  active_changed: [
    "После проверки активная модель изменилась.",
    "The active model changed after evaluation.",
  ],
};

const diagnosticNames: Record<string, [string, string]> = {
  diag_auth: ["Ошибка авторизации", "Authentication failure"],
  diag_quota: ["Исчерпание квоты", "Quota exhausted"],
  diag_rate_limit: ["Ограничение частоты запросов", "Rate limit"],
  diag_network: ["Сетевой сбой", "Network failure"],
  diag_timeout: ["Таймаут", "Timeout"],
  diag_kill: ["Принудительная остановка", "Forced termination"],
  diag_traceback: ["Стек ошибки", "Stack trace"],
  diag_structured: ["Структурированная запись", "Structured record"],
  diag_known_issue: ["Известная проблема", "Known issue"],
  diag_memory: ["Нехватка памяти", "Memory exhaustion"],
  diag_storage: ["Нехватка места на диске", "Disk full"],
};
function diagnosticName(name: string, t: T) {
  const pair = diagnosticNames[name];
  return Array.isArray(pair) ? t(...pair) : name;
}
function datasetPurpose(row: LabDataset, t: T) {
  const target = row.benchmark?.target;
  if (target === "context_extract")
    return t("Отбор контекста · офлайн", "Context selection · offline");
  if (target?.startsWith("diag_"))
    return (
      t("Диагностика", "Diagnostics") +
      " · " +
      diagnosticName(target, t) +
      " · " +
      target
    );
  return methodName(row.method, t);
}
const baselineNames = {
  diagnostic_signal: ["Наблюдаемый признак", "Observed signal"],
  all_units: ["Все исходные фрагменты", "All source units"],
  category_by_kind: [
    "Правило категории по типу задания",
    "Category-by-kind rule",
  ],
  search_fusion: [
    "Объединение текстовых и векторных оценок",
    "Text and vector score fusion",
  ],
} as const;

function comparisonBaseline(name: LabComparison["baseline_name"], t: T) {
  const title = baselineNames[name];
  return title ? t(title[0], title[1]) : name;
}

function ComparisonMetrics({
  comparison,
  t,
}: {
  comparison: LabComparison;
  t: T;
}) {
  const rows = comparisonMetricRows(comparison);
  if (!rows.length) return null;
  const showIncumbent =
    Boolean(comparison.active_id) || comparison.incumbent != null;
  const deltaFormat = new Intl.NumberFormat(t("ru-RU", "en-US"), {
    maximumFractionDigits: 5,
    signDisplay: "exceptZero",
  });
  const delta = (value: number | null) =>
    value == null ? "—" : deltaFormat.format(value);
  return (
    <div
      className="lab-table lab-comparison-table"
      role="region"
      aria-label={t("Метрики сравнения", "Comparison metrics")}
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">{t("Метрика", "Metric")}</th>
            <th scope="col">
              {comparison.target === "context_extract"
                ? t("До отбора", "Before selection")
                : comparison.baseline_name === "diagnostic_signal"
                  ? t("Правило", "Rule")
                  : t("Рабочий алгоритм", "Production algorithm")}
            </th>
            <th scope="col">{t("Кандидат", "Candidate")}</th>
            <th scope="col">{t("Δ к алгоритму", "Δ vs algorithm")}</th>
            {showIncumbent && (
              <>
                <th scope="col">{t("Действующая модель", "Active model")}</th>
                <th scope="col">{t("Δ к модели", "Δ vs model")}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.metric}
              className={
                row.metric === comparison.metric
                  ? "lab-primary-metric"
                  : undefined
              }
            >
              <th scope="row">{t(...comparisonMetricNames[row.metric])}</th>
              <td>{number(row.baseline, t, 5)}</td>
              <td>{number(row.candidate, t, 5)}</td>
              <td>{delta(row.deltaBaseline)}</td>
              {showIncumbent && (
                <>
                  <td>{number(row.incumbent, t, 5)}</td>
                  <td>{delta(row.deltaIncumbent)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InferencePanel({ sample, t }: { sample: InferenceMeasurement; t: T }) {
  const ms = (v: number) => number(v, t, 3) + " " + t("мс", "ms");
  const rss = sample.process_peak_rss_bytes;
  const request = sample.protocol === "cpu-request-v1" ? sample : null;
  const labels = {
    prepare: t("Разбор запроса", "Request parsing"),
    verify: t("Права и модель", "Access and model"),
    score: t("Расчёт оценок", "Scoring"),
    output:
      sample.target === "rerank"
        ? t("Сортировка и JSON", "Ordering and JSON")
        : t("Ответ и JSON", "Response and JSON"),
    recheck: t("Повторная проверка", "Final checks"),
  };
  return (
    <section
      className="lab-inference"
      aria-label={t("Замер прогноза", "Inference benchmark")}
    >
      <div className="row wrap lab-title">
        <Cpu size={15} aria-hidden="true" />
        <strong>{t("Прогноз на CPU", "CPU inference")}</strong>
        <small>
          {new Date(sample.measured_at * 1000).toLocaleString(
            t("ru-RU", "en-US"),
            { dateStyle: "medium", timeStyle: "medium" },
          )}{" "}
          · {t("Замер", "Run")} №{sample.version}
        </small>
      </div>
      <div className="lab-inference-values">
        {[
          [
            request
              ? t("Медиана запроса", "Median request")
              : t("Медиана пакета", "Median batch"),
            ms(sample.batch_p50_ms),
          ],
          [
            request
              ? t("Запрос p95", "Request p95")
              : t("Пакет p95", "Batch p95"),
            ms(sample.batch_p95_ms),
          ],
          [
            t("Среднее время CPU", "Mean CPU time"),
            ms(sample.batch_cpu_mean_ms),
          ],
          [
            t("Пиковая память (RSS)", "Peak process RSS"),
            rss === null
              ? t("Нет данных", "Unavailable")
              : unit(rss / 1048576, t("МиБ", "MiB"), t),
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <p className="lab-caption">
        {request && sample.target === "rerank"
          ? t("Кандидатов", "Candidates")
          : t("Размер пакета", "Batch size")}{" "}
        · {sample.rows}
        {request && request.groups > 1 && (
          <>
            {" "}
            · {t("Независимых групп", "Independent groups")} · {request.groups}
          </>
        )}
        {sample.evaluations !== sample.rows && (
          <>
            {" "}
            · {t("Сопоставлений", "Pairs")} · {sample.evaluations}
          </>
        )}
        {" · "}
        {t(
          "Совпали все 20 повторов после прогрева",
          "All 20 repeats matched after warmup",
        )}
      </p>
      {request && (
        <div className="lab-request-cost">
          <strong>
            {t("В среднем за запрос", "Mean per request")} ·{" "}
            {ms(request.mean_ms)}
          </strong>
          {requestStages.map((key) => {
            const value = request.stages_ms[key];
            return (
              <div key={key}>
                <span>{labels[key]}</span>
                <meter
                  min={0}
                  max={request.mean_ms || 1}
                  value={value}
                  aria-label={labels[key]}
                />
                <span>
                  {number(value, t, 4)} {t("мс", "ms")}
                </span>
              </div>
            );
          })}
          <p className="lab-caption">
            {t(
              "Средние по этапам одного пакета. Учтены разбор JSON и проверки в обработчике. За пределами замера остаются запуск CLI, аренда слота, проверка после его освобождения и запись отчёта.",
              "Mean times per batch include JSON parsing and in-handler checks. Excludes CLI startup, slot management, checks after release and report storage.",
            )}{" "}
            {sample.target === "rerank" &&
              t(
                "Поиск кандидатов в индексе не входит в замер.",
                "Index retrieval is excluded.",
              )}
          </p>
        </div>
      )}
      <details>
        <summary>
          {t("Методика и версия модели", "Method and model version")}
        </summary>
        <p className="lab-caption">
          {t(
            "Замер владельца на одном пакете с проверкой прав. Время запуска Python исключено. RSS включает импорты и прогрев. Совпадение ответов показывает повторяемость. Качество проверяется отдельно на контрольной выборке.",
            "Owner measurement on a single batch including access checks. Python startup is excluded. RSS includes imports and warmup. Matching outputs indicate repeatability. Quality is evaluated separately on the holdout.",
          )}
        </p>
        <CenterFields
          entries={[
            [t("Протокол", "Protocol"), sample.protocol],
            [t("Узел", "Node"), sample.node + " · " + sample.arch],
            [
              t("Доступно логических CPU", "Allowed logical CPUs"),
              number(sample.available_cpus, t, 0),
            ],
            [
              t("Версия модели", "Model version"),
              sample.model + " · v" + sample.model_version,
            ],
            [t("Веса", "Weights"), <code>{sample.digest}</code>],
            [t("Среда", "Environment"), <code>{sample.environment}</code>],
            [
              t("Замер", "Measurement"),
              <code>{sample.measurement_digest}</code>,
            ],
          ]}
        />
      </details>
    </section>
  );
}

function TrialOutcome({ run, t }: { run: PairedBenchmark; t: T }) {
  const d = run.decision;
  if (!d)
    return (
      <small className="lab-caption">
        {t(
          "Исследовательский замер без заранее заданных критериев",
          "Exploratory run without predeclared criteria",
        )}
      </small>
    );
  const c = d.criteria;
  const us = (ms: number) => number(ms * 1000, t, 6) + " " + t("мкс", "µs");
  const metric = run.metric === "f1" ? "F1" : "nDCG@5";
  const speed = c.hypothesis === "latency";
  const checks = [
    [
      d.primary_pass,
      speed
        ? t(
            "Сокращение времени в обоих порядках",
            "Time saved in both orders",
          ) +
          " ≥ " +
          us(c.min_saved_ms)
        : t("Прирост", "Gain in") +
          " " +
          metric +
          " ≥ " +
          number(c.min_gain, t, 8),
    ],
    [d.latency_pass, "p95 B ≤ " + us(c.max_p95_ms)],
    [d.rule_pass, t("Преимущество над правилом", "Beats reference rule")],
    [
      d.preserved,
      d.regressions.length
        ? t("Ухудшились", "Regressed") + " · " + d.regressions.join(", ")
        : t("Качество сохранено", "Quality preserved"),
    ],
  ] as const;
  return (
    <section
      className="lab-trial"
      aria-label={t("Проверка гипотезы", "Hypothesis check")}
    >
      <div className="row wrap lab-title">
        <strong>
          {d.verdict === "MET"
            ? t("Критерии выполнены", "Criteria met")
            : t("Критерии не выполнены", "Criteria not met")}
        </strong>
        <small>
          {t("Заданы до замера", "Declared before run")} ·{" "}
          {dateTime(d.declared_at)}
        </small>
      </div>
      <ul>
        {checks.map(([pass, text]) => (
          <li data-ok={pass} key={text}>
            <span aria-hidden="true">{pass ? "✓" : "×"}</span>
            <span className="lab-check-status">
              {pass ? t("Да", "Yes") : t("Нет", "No")}
            </span>{" "}
            {text}
          </li>
        ))}
      </ul>
      <small className="lab-caption">
        {t(
          "Вывод относится к этой выборке. Для выпуска требуется независимое ревью.",
          "Result applies to this holdout. Release requires independent review.",
        )}
      </small>
    </section>
  );
}

function PairedQuality({ run, t }: { run: PairedBenchmark; t: T }) {
  if (!run.secondary_scores)
    return (
      <small>
        {t(
          "В этом отчёте сохранена только основная метрика.",
          "Only the primary quality score was recorded in this report.",
        )}
      </small>
    );
  const scores = {
    [run.metric]: { a: run.a.score, b: run.b.score },
    ...run.secondary_scores,
  };
  const format = new Intl.NumberFormat(t("ru-RU", "en-US"), {
    maximumSignificantDigits: 6,
    signDisplay: "exceptZero",
  });
  const label = t("Изменения качества B − A", "Quality changes B − A");
  return (
    <details>
      <summary>{label}</summary>
      <p className="lab-caption">
        {t(
          "Стрелка показывает, какое значение лучше. Отметки об ухудшении следуют критериям зарегистрированной гипотезы.",
          "Arrows point in the preferred direction. Regression flags follow the registered hypothesis.",
        )}
      </p>
      <div
        className="lab-table lab-comparison-table"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">{t("Метрика", "Metric")}</th>
              <th scope="col">A</th>
              <th scope="col">B</th>
              <th scope="col">Δ B − A</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(scores).map(([key, { a, b }]) => {
              const lower = ["loss", "ece", "brier", "fp", "fn"].includes(key);
              const regression = run.decision?.regressions.includes(key);
              return (
                <tr
                  key={key}
                  className={
                    run.metric === key ? "lab-primary-metric" : undefined
                  }
                >
                  <th scope="row">
                    {t(...comparisonMetricNames[key])} {lower ? "↓" : "↑"}
                  </th>
                  <td title={String(a)}>{number(a, t, 6)}</td>
                  <td title={String(b)}>{number(b, t, 6)}</td>
                  <td>
                    {format.format(b - a)}
                    {regression && (
                      <strong> · {t("Ухудшение", "Regression")}</strong>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function PairedScores({
  runs,
  query,
  t,
}: {
  runs: PairedBenchmark[];
  query: string;
  t: T;
}) {
  const match = searchMatcher(query);
  const title = t("Парные замеры CPU", "Paired CPU benchmarks");
  const display = runs.filter((r) =>
    match(
      title,
      r.id,
      r.digest,
      r.decision?.plan,
      r.decision?.digest,
      r.decision?.criteria.hypothesis,
      r.decision?.verdict,
      r.decision?.regressions.join(" "),
      Object.keys(r.secondary_scores ?? {})
        .map((k) => k + " " + t(...comparisonMetricNames[k]))
        .join(" "),
      r.decision &&
        (r.decision.verdict === "MET"
          ? t("Критерии выполнены", "Criteria met")
          : t("Критерии не выполнены", "Criteria not met")),
      r.request.baseline,
      r.request.candidate,
      r.request.dataset,
      r.benchmark.target,
      diagnosticName(r.benchmark.target, t),
      r.metric,
      r.protocol,
      r.a.weights,
      r.b.weights,
      r.benchmark.revision,
      r.test_digest,
      r.algorithm,
    ),
  );
  if (!display.length) return null;
  const us = (ms: number) => number(ms * 1000, t, 3) + " " + t("мкс", "µs");
  return (
    <Panel title={title}>
      <p className="lab-caption">
        {t(
          "Две модели рассчитывают баллы для одних и тех же строк. Чем меньше время, тем быстрее расчёт. Качество показано отдельно. Замер не меняет действующую модель.",
          "Both models score the same rows. Lower times mean faster scoring. Quality is shown separately. This measurement leaves the active model unchanged.",
        )}
      </p>
      <div className="lab-list">
        {display.map((r) => {
          const metric = r.metric === "f1" ? "F1" : "nDCG@5";
          const { baseline, candidate, dataset, version } = r.request;
          return (
            <article className="lab-record lab-pair" key={r.id}>
              <div className="row wrap lab-title">
                <strong>
                  {diagnosticName(r.benchmark.target, t)} · {dataset} v{version}
                </strong>
                <small>{dateTime(r.measured_at)}</small>
              </div>
              <p className="lab-caption">
                {r.rows} {t("строк", "rows")} · {r.groups}{" "}
                {t("групп", "groups")} ·{" "}
                {t("Исходное правило", "Reference rule")} {metric}{" "}
                {number(r.rule, t, 4)}
              </p>
              <div className="lab-table">
                <table>
                  <thead>
                    <tr>
                      <th>{t("Модель", "Model")}</th>
                      <th>{metric}</th>
                      <th>{t("Медиана", "Median")}</th>
                      <th>p95</th>
                      <th>{t("CPU в среднем", "Mean CPU")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["A", baseline, r.a],
                        ["B", candidate, r.b],
                      ] as const
                    ).map(([label, id, arm]) => (
                      <tr key={label}>
                        <th scope="row" title={id}>
                          {label} · {id.slice(0, 8)}
                        </th>
                        <td>{number(arm.score, t, 4)}</td>
                        <td>{us(arm.p50_ms)}</td>
                        <td>{us(arm.p95_ms)}</td>
                        <td>{us(arm.cpu_mean_ms)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row wrap">
                <strong>
                  {t("Медиана разницы B − A", "Median difference B − A")} ·{" "}
                  {us(r.median_delta_ms)}
                </strong>
                <small>
                  {r.pairs} {t("пар", "pairs")} · AB {us(r.ab_delta_ms)} · BA{" "}
                  {us(r.ba_delta_ms)}
                </small>
              </div>
              <TrialOutcome run={r} t={t} />
              <PairedQuality run={r} t={t} />
              <details>
                <summary>
                  {t("Условия и версии", "Conditions and versions")}
                </summary>
                <p className="lab-caption">
                  {t(
                    "После прогрева порядок менялся в каждой паре. Разница рассчитана внутри каждой пары. Отрицательное значение означает, что B потратила меньше времени. При разных знаках AB и BA вывод о скорости ненадёжен. Замер исключает загрузку, проверку прав и сортировку. Пиковая память относится ко всему процессу.",
                    "Order alternated after warmup. Differences are computed per pair. Negative values mean B took less time. Opposite signs for AB and BA make a speed conclusion unreliable. Timing excludes loading, access checks and sorting. Peak memory covers the entire process.",
                  )}
                </p>
                <CenterFields
                  entries={[
                    [t("Протокол", "Protocol"), r.protocol],
                    ...(r.decision
                      ? ([
                          [t("План опыта", "Trial ID"), r.decision.plan],
                          [
                            t("Отпечаток плана", "Plan digest"),
                            r.decision.digest,
                          ],
                        ] as [string, string][])
                      : []),
                    [
                      t("Узел", "Node"),
                      r.node +
                        " · " +
                        r.arch +
                        " · " +
                        number(r.available_cpus, t, 0) +
                        " CPU",
                    ],
                    [
                      "RSS",
                      r.process_peak_rss_bytes === null
                        ? "—"
                        : unit(
                            r.process_peak_rss_bytes / 1048576,
                            t("МиБ", "MiB"),
                            t,
                          ),
                    ],
                    ["A", baseline],
                    ["B", candidate],
                    [t("Веса A", "A weights"), r.a.weights],
                    [t("Веса B", "B weights"), r.b.weights],
                    [t("Обучение A", "Training A"), r.a.training],
                    [t("Обучение B", "Training B"), r.b.training],
                    [t("Контрольная выборка", "Holdout"), r.test_digest],
                    [t("Ревизия", "Revision"), r.benchmark.revision],
                    [t("Окружение", "Environment"), r.environment],
                    [t("Алгоритм оценки", "Scoring algorithm"), r.algorithm],
                    [t("Замер", "Run"), r.id],
                    [t("Отчёт", "Report"), r.digest],
                  ]}
                />
              </details>
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

function Comparisons({
  models,
  disabled,
  comparisons,
  query,
  t,
}: {
  models: LabModel[];
  disabled: boolean;
  comparisons: LabComparison[];
  query: string;
  t: T;
}) {
  const matches = searchMatcher(query);
  const visible = comparisons
    .map((comparison) => ({
      comparison,
      sample: disabled ? undefined : inferenceFor(comparison, models),
    }))
    .filter(({ comparison, sample }) =>
      matches(
        sample?.measurement_digest,
        sample?.digest,
        sample?.environment,
        sample?.node,
        sample?.arch,
        sample?.target,
        sample ? t("Прогноз на CPU", "CPU inference") : "",
        comparison.id,
        comparison.digest,
        comparison.model,
        comparison.active_id,
        comparison.dataset,
        comparison.version,
        comparison.target,
        diagnosticName(comparison.target, t),
        comparison.target === "context_extract"
          ? t("Отбор контекста", "Context selection")
          : "",
        comparison.method,
        methodName(comparison.method, t),
        comparison.baseline_name,
        comparisonBaseline(comparison.baseline_name, t),
        comparison.status,
        ...(comparisonStatuses[comparison.status]?.slice(0, 2) ?? []),
        comparison.metric,
        comparison.reason,
        ...(comparisonReasons[comparison.reason] ?? []),
      ),
    );
  return (
    <Panel title={t("Сравнения на контрольной выборке", "Holdout comparisons")}>
      <p className="lab-caption">
        {t(
          "Офлайн-проверка одного этапа на данных с заявленным происхождением. Время включает только расчёт оценок. Решение о выпуске принимается отдельно.",
          "Offline replay of one stage on owner-attested inputs. Timing covers scoring only. Release requires a separate decision.",
        )}
      </p>
      {!visible.length && (
        <Empty>
          {comparisons.length
            ? t("Нет сравнений по запросу.", "No matching comparisons.")
            : t("Сравнения ещё не проводились.", "No holdout comparisons yet.")}
        </Empty>
      )}
      <div className="lab-list">
        {visible.map(({ comparison, sample }) => {
          const [ru, en, tone] = comparisonStatuses[comparison.status] ?? [
            comparison.status,
            comparison.status,
            "muted",
          ];
          const reason = comparisonReasons[comparison.reason];
          return (
            <article key={comparison.id} className="lab-record">
              <div className="row wrap lab-title">
                <strong>
                  {comparison.target === "context_extract"
                    ? t(
                        "Отбор контекста · офлайн",
                        "Context selection · offline",
                      )
                    : comparison.baseline_name === "diagnostic_signal"
                      ? t("Диагностика", "Diagnostics") +
                        " · " +
                        diagnosticName(comparison.target, t)
                      : methodName(comparison.method, t) +
                        " · " +
                        comparison.target}
                </strong>
                <span className={"badge " + tone}>{t(ru, en)}</span>
                <small>{dateTime(comparison.created)}</small>
              </div>
              <CenterFields
                entries={[
                  [
                    comparison.target === "context_extract"
                      ? t("До отбора", "Before selection")
                      : comparison.baseline_name === "diagnostic_signal"
                        ? t("Правило", "Rule")
                        : t("Рабочий алгоритм", "Production algorithm"),
                    comparisonBaseline(comparison.baseline_name, t),
                  ],
                  [t("Кандидат", "Candidate"), <code>{comparison.model}</code>],
                  [
                    t(
                      "Действующая модель при оценке",
                      "Active model at evaluation",
                    ),
                    comparison.target === "context_extract" ? (
                      t("Не участвует", "Not included")
                    ) : comparison.active_id ? (
                      <code>{comparison.active_id}</code>
                    ) : (
                      t("Без активной модели", "No active model")
                    ),
                  ],
                  [
                    t("Контрольная выборка", "Holdout dataset"),
                    comparison.dataset + " v" + comparison.version,
                  ],
                  [
                    t("Примеры · группы", "Samples · groups"),
                    number(comparison.samples, t) +
                      " · " +
                      number(comparison.groups, t),
                  ],
                  [
                    t(
                      "Расчёт оценок всех вариантов",
                      "Scoring time for all variants",
                    ),
                    unit(comparison.elapsed_ms, t("мс", "ms"), t),
                  ],
                ]}
              />
              {comparison.baseline_name === "diagnostic_signal" && (
                <p className="lab-caption">
                  {t(
                    "Оценка на размеченных инцидентах. Прогноз не меняет очередь и доступ провайдеров.",
                    "Evaluated on labelled incidents. Predictions do not affect queues or provider access.",
                  )}
                </p>
              )}
              {reason && <p className="lab-reason">{t(...reason)}</p>}
              {sample ? (
                <InferencePanel sample={sample} t={t} />
              ) : !disabled &&
                (comparison.inference || comparison.inference_state) ? (
                <p className="lab-caption">
                  {comparison.inference_state === "NOT_RECORDED" &&
                  !comparison.inference
                    ? t(
                        "Замер прогноза ещё не сохранён.",
                        "No inference benchmark recorded yet.",
                      )
                    : t(
                        "Замер прогноза недоступен для этой версии.",
                        "Inference measurement unavailable for this version.",
                      )}
                </p>
              ) : null}
              <ComparisonMetrics comparison={comparison} t={t} />
              <details>
                <summary>{t("Отпечаток отчёта", "Report digest")}</summary>
                <code className="lab-hash">{comparison.digest}</code>
              </details>
            </article>
          );
        })}
      </div>
    </Panel>
  );
}

const actionLabel = (action: JobAction, t: T) =>
  action === "pause"
    ? t("На паузу", "Pause")
    : action === "resume"
      ? t("Продолжить", "Resume")
      : t("Отменить задание", "Cancel job");

function TrainingJob({
  job,
  t,
  busy,
  request,
}: {
  job: LabJob;
  t: T;
  busy: boolean;
  request: (action: LabAction, message: string) => void;
}) {
  const [expanded, expand] = useState(false);
  return (
    <article className="lab-record" data-job={job.id}>
      <div className="row wrap lab-title">
        <strong>{methodName(job.method, t)}</strong>
        <Badge s={job.status} />
        <code>{job.id.slice(0, 12)}</code>
      </div>
      <CenterFields
        entries={[
          [t("Датасет", "Dataset"), job.dataset + " v" + job.version],
          [t("Эпохи", "Epochs"), job.epoch + " / " + job.epochs],
          [t("Узел", "Node"), job.node],
          [t("Создано", "Created"), dateTime(job.created)],
        ]}
      />
      {job.adapter && (
        <small>
          {job.adapter.base.id} v{job.adapter.base.version} · r=
          {job.adapter.rank} · Q/V · LR {job.adapter.learning_rate} ·{" "}
          {t("слоёв", "layers")} {job.adapter.last_layers} ·{" "}
          {t("накопление", "accumulation")} {job.adapter.accumulation}
          {job.adapter.beta !== undefined && " · β " + job.adapter.beta}
          {job.adapter.distillation && (
            <>
              <br />
              {t("Учитель", "Teacher")} {job.adapter.distillation.teacher.id} v
              {job.adapter.distillation.teacher.version} ·{" "}
              {targetName(job.adapter.distillation.targets, t)}
              {job.adapter.distillation.temperature &&
                " · T " + job.adapter.distillation.temperature}
            </>
          )}
        </small>
      )}
      {job.reason && <small className="lab-reason">{job.reason}</small>}
      <div className="row wrap lab-actions">
        {eligibleActions(job).map((action) => (
          <button
            key={action}
            type="button"
            disabled={busy}
            onClick={() =>
              request(
                { action, id: job.id },
                actionLabel(action, t) + " · " + job.id.slice(0, 12),
              )
            }
          >
            {actionLabel(action, t)}
          </button>
        ))}
      </div>
      <details onToggle={(ev) => expand(ev.currentTarget.open)}>
        <summary>{t("История обучения", "Training history")}</summary>
        <CenterFields
          entries={[
            ["Seed", job.seed],
            [
              t("Контрольная точка", "Checkpoint"),
              job.checkpoint && <code>{job.checkpoint}</code>,
            ],
          ]}
        />
        <MetricFields metrics={job.metrics} t={t} />
        {expanded && job.history.length > 0 && (
          <Suspense
            fallback={
              <p role="status">{t("Загрузка графиков…", "Loading charts…")}</p>
            }
          >
            <LabCharts history={job.history} t={t} />
          </Suspense>
        )}
      </details>
    </article>
  );
}

function PilotInputs({
  report,
  cpu,
  query,
  t,
}: {
  report: NonNullable<LabSnapshot["pilot_inputs"]>;
  cpu?: LabNode;
  query: string;
  t: T;
}) {
  const title = t("Подготовка пилотов", "Pilot preparation");
  const names = {
    A: t("Классификация задач", "Task classification"),
    B: t("Ранжирование RAG", "RAG reranking"),
    C: t("Адаптер LoRA", "LoRA adapter"),
  };
  const hints = {
    A: t(
      "Для linear нужны категория, оба класса и независимые группы. Сравнение идёт с правилом для task, plan, analyze и research.",
      "For linear, supply the category, both classes and independent groups. Compare with the rule for task, plan, analyze and research.",
    ),
    B: t(
      "Для rerank с целью fusion_relevance нужны релевантные и нерелевантные результаты в каждой группе. Сравнение идёт с fusion_rank. Проверка на живой выдаче Atlas проводится отдельно.",
      "For rerank with fusion_relevance, include relevant and irrelevant hits in each group. Compare with fusion_rank. Live Atlas retrieval has a separate trial.",
    ),
    C: t(
      "Нужны разрешённые веса GPT-2, токенизатор и token-pairs-jsonl-v1. Оператор регистрирует отдельный контроль после обучения.",
      "Supply approved GPT-2 weights, the tokenizer and token-pairs-jsonl-v1. The operator registers the control after training.",
    ),
  };
  function state(k: keyof typeof names) {
    const row = report.tracks[k];
    if (k === "C" && row.registered)
      return t("Контроль закреплён за планом", "Control bound to a plan");
    if (k === "C" && row.recorded)
      return t("Есть результаты сравнения", "Comparison results recorded");
    const c = row.confirmation;
    if (c?.history === "BLOCKED")
      return t(
        "Новые резервы заблокированы до проверки истории",
        "History review required before new reservations",
      );
    if (!row.development)
      return t(
        "Нет подходящей обучающей версии",
        "No eligible development version",
      );
    if (k === "C") {
      if (!row.candidates)
        return t("Нет офлайн-кандидата", "No offline candidate");
      return t(
        "Нужна регистрация отдельного плана",
        "Separate trial registration needed",
      );
    }
    if (!row.control)
      return t("Нет отдельного контроля", "No separate control");
    if (!row.contracts)
      return t("Разные условия сравнения", "Benchmark mismatch");
    if (row.pairs) {
      if (!c)
        return t("Есть совпадения по метаданным", "Matching metadata found");
      if (c.reserved === row.pairs)
        return t("Контроль уже зарезервирован", "Control already reserved");
      if (c.exposed === row.pairs)
        return t(
          "Контроль пересекается с ранее использованными данными",
          "Control overlaps previously used data",
        );
      if (c.exposed + c.reserved === row.pairs)
        return t(
          "Для новой проверки нужен другой контроль",
          "A new trial requires another control",
        );
      if (c.exploratory_only === row.pairs)
        return t(
          "Только предварительное сравнение",
          "Exploratory comparison only",
        );
      if (c.unchecked)
        return t("История ещё не сверена", "History check pending");
      if (c.exploratory_only)
        return t(
          "Права на выдачу различаются. Проверьте каждую пару",
          "Serving rights vary. Check each pair",
        );
      return t(
        "Есть пары без известных пересечений",
        "Some pairs have no known overlap",
      );
    }
    if (row.active_mismatch)
      return t(
        "Не подтверждена совместимость с действующей моделью",
        "Active model compatibility unconfirmed",
      );
    return t(
      "Контроль не прошёл предварительную проверку",
      "Control metadata checks failed",
    );
  }
  const matches = searchMatcher(query);
  const keys = (["A", "B", "C"] as const).filter((k) =>
    matches(title, t("Пилот", "Pilot") + " " + k, names[k], hints[k], state(k)),
  );
  if (!keys.length) return null;
  return (
    <Panel title={title}>
      <p className="lab-caption">
        {new Date(report.observed_at * 1000).toLocaleString(
          t("ru-RU", "en-US"),
        )}{" "}
        ·{" "}
        {cpu?.training
          ? t(
              "CPU доступен для предварительной проверки",
              "CPU available for preflight",
            )
          : t(
              "Доступность CPU для обучения не подтверждена",
              "Training CPU availability unconfirmed",
            )}
      </p>
      {report.partial && (
        <p className="lab-caption" role="status">
          {t(
            "Показана часть реестра. Сводка учитывает только видимые версии.",
            "Only a portion of the registry is shown. Counts cover visible versions only.",
          )}
        </p>
      )}
      <div className="lab-cards">
        {keys.map((k) => {
          const row = report.tracks[k];
          const c = row.confirmation;
          return (
            <article className="lab-record" key={k} data-pilot={k}>
              <div className="row wrap lab-title">
                <small>
                  {t("Пилот", "Pilot")} {k}
                </small>
                <strong>{names[k]}</strong>
              </div>
              <div>{state(k)}</div>
              <CenterFields
                entries={[
                  [
                    t("Обучающие версии", "Development versions"),
                    row.development,
                  ],
                  [t("Контрольные версии", "Control versions"), row.control],
                  k === "C"
                    ? [t("Планы к проверке", "Pending plans"), row.registered]
                    : [
                        t("Совпадения по метаданным", "Metadata matches"),
                        row.pairs,
                      ],
                  [t("Офлайн-кандидаты", "Offline candidates"), row.candidates],
                ]}
              />
              {!!row.runtime_missing && (
                <small>
                  {t(
                    "Нет среды CPU или файла базы",
                    "CPU runtime or base file missing",
                  )}{" "}
                  · {row.runtime_missing}
                </small>
              )}
              <details>
                <summary>
                  {t("Условия и ограничения", "Checks and limits")}
                </summary>
                <p>{hints[k]}</p>
                {c &&
                  (c.history === "BLOCKED" ? (
                    <p>
                      {t(
                        "Старая история требует отдельной проверки. Блокировка касается новых резервов.",
                        "Older history needs review. The restriction applies to new reservations.",
                      )}
                    </p>
                  ) : (
                    c.history === "PENDING" && (
                      <p>
                        {t(
                          "Служба сверит историю перед новым независимым испытанием.",
                          "The service reconciles history before a new independent trial.",
                        )}
                      </p>
                    )
                  ))}
                {c && k !== "C" && row.pairs > 0 && (
                  <>
                    <strong>
                      {t(
                        "Пары для новой независимой проверки",
                        "Pairs for a new independent trial",
                      )}
                    </strong>
                    <CenterFields
                      entries={[
                        [t("Есть резерв", "Reservation found"), c.reserved],
                        [
                          t(
                            "Есть прежнее использование",
                            "Prior exposure found",
                          ),
                          c.exposed,
                        ],
                        [t("Сверка не завершена", "Unchecked"), c.unchecked],
                        [
                          t("Нет известных пересечений", "No known overlap"),
                          c.clear,
                        ],
                      ]}
                    />
                    {c.exploratory_only > 0 && (
                      <p>
                        {t(
                          "Из всех совпадений только для предварительного сравнения без допуска к выдаче",
                          "Of all matches, exploratory only without serving rights",
                        )}{" "}
                        · {c.exploratory_only}{" "}
                        {t(
                          "У отдельных пар могут различаться права и резервы.",
                          "Rights and reservations may differ between pairs.",
                        )}
                      </p>
                    )}
                  </>
                )}
                <p>
                  {t("Минимум независимых групп", "Minimum independent groups")}{" "}
                  · {row.minimum}
                </p>
                <p>
                  {t(
                    "Исключено версий по правам или разбиению",
                    "Versions excluded by grants or splits",
                  )}{" "}
                  · {row.excluded}
                </p>
                {k === "C" ? (
                  <>
                    <p>
                      {t("Сравнения с результатом", "Recorded comparisons")} ·{" "}
                      {row.recorded}
                    </p>
                    <p>
                      {t("Прочие состояния планов", "Other plan states")} ·{" "}
                      {row.other_plans}
                    </p>
                    <p>
                      {t(
                        "Контроль нельзя переносить между кандидатами.",
                        "A control cannot be transferred between candidates.",
                      )}
                    </p>
                  </>
                ) : (
                  <>
                    <p>
                      {t(
                        "Пар без подтверждённой совместимости с действующей моделью",
                        "Pairs without verified incumbent compatibility",
                      )}{" "}
                      · {row.active_mismatch}
                    </p>
                    <p>
                      {t(
                        "Пар с общими источниками",
                        "Pairs with shared sources",
                      )}{" "}
                      · {row.overlap}
                    </p>
                    <p>
                      {t(
                        "Пар с заведомо малым контролем",
                        "Pairs with too few control rows",
                      )}{" "}
                      · {row.too_small}
                    </p>
                    <p>
                      {t(
                        "Совпадение не гарантирует, что контроль ранее не использовался.",
                        "A match does not establish that the control is unused.",
                      )}
                    </p>
                  </>
                )}
              </details>
            </article>
          );
        })}
      </div>
      <p className="lab-caption">
        {t(
          "Сверены только метаданные. Состав групп, независимость примеров, права и состояние узла проверяются при выполнении. Просмотр не запускает обучение.",
          "Metadata only. Group composition, sample independence, grants and node status are checked at execution. Viewing this panel does not start training.",
        )}
      </p>
    </Panel>
  );
}

function Datasets({
  datasets,
  request,
  busy,
  t,
}: {
  datasets: LabDataset[];
  request: (action: LabAction, message: string) => void;
  busy: boolean;
  t: T;
}) {
  return (
    <Panel title={t("Датасеты и происхождение", "Datasets and provenance")}>
      {datasets.length === 0 && (
        <Empty>
          {t(
            "Нет зарегистрированных версий датасетов.",
            "No registered dataset versions.",
          )}
        </Empty>
      )}
      <div className="lab-list">
        {datasets.map((dataset) => (
          <article className="lab-record" key={datasetKey(dataset)}>
            <div className="row wrap lab-title">
              <strong>
                {dataset.id} v{dataset.version}
              </strong>
              <Badge s={dataset.status} />
              <small>{datasetPurpose(dataset, t)} </small>
              {dataset.teacher && dataset.targets && (
                <small>
                  {t("Учитель", "Teacher")} {dataset.teacher.id} v
                  {dataset.teacher.version} · {targetName(dataset.targets, t)} ·{" "}
                  {t("Независимая проверка", "Independent evaluation")}{" "}
                  {dataset.holdout?.id} v{dataset.holdout?.version}
                </small>
              )}
              {(dataset.method === "lora" ||
                dataset.method === "dpo" ||
                dataset.method === "distillation") && (
                <small>
                  {dataset.base?.id} v{dataset.base?.version} ·{" "}
                  {dataset.format === "token-control-jsonl-v1"
                    ? t(
                        "Только независимая оценка",
                        "Independent evaluation only",
                      )
                    : dataset.lora_ready
                      ? t(
                          "Повторная проверка перед запуском",
                          "Rechecked on launch",
                        )
                      : t(
                          "Проверьте допуск, базовые веса и среду CPU",
                          "Check permissions, weights and CPU runtime",
                        )}
                </small>
              )}
            </div>
            <CenterFields
              entries={[
                [
                  t("Право на обучение", "Training permission"),
                  allow(dataset.train, t),
                ],
                [
                  t("Право на оценку", "Evaluation permission"),
                  allow(dataset.evaluate, t),
                ],
                [
                  t("Право на экспорт", "Export permission"),
                  allow(dataset.export, t),
                ],
                [t("Примеры", "Samples"), number(dataset.rows, t, 0)],
                ...(dataset.splits
                  ? [
                      [
                        t(
                          "Обучение / валидация / тест",
                          "Train / validation / test",
                        ),
                        [
                          dataset.splits.train,
                          dataset.splits.validation,
                          dataset.splits.test,
                        ].join(" / "),
                      ] as [string, string],
                    ]
                  : []),
              ]}
            />
            {dataset.reason && (
              <small className="lab-reason">
                {dataset.reason === "invalid_training_grants"
                  ? t(
                      "Проверьте разрешения набора, базы и учителя.",
                      "Check dataset, base and teacher grants.",
                    )
                  : dataset.reason}
              </small>
            )}
            <details>
              <summary>
                {t("Происхождение и хеш", "Provenance and digest")}
              </summary>
              <CenterFields
                entries={[
                  [t("Источник", "Source"), dataset.origin],
                  [t("Автор", "Author"), dataset.author],
                  [t("Лицензия", "License"), dataset.license],
                  [
                    t("Согласие", "Consent"),
                    dataset.consent
                      ? t("Подтверждено", "Confirmed")
                      : t("Не подтверждено", "Unconfirmed"),
                  ],
                  [t("Формат", "Format"), dataset.format],
                  ["SHA-256", <code>{dataset.digest}</code>],
                ]}
              />
              {dataset.status === "READY" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    request(
                      { action: "revoke", ...datasetRef(dataset) },
                      t("Отозвать допуск версии", "Revoke access to version") +
                        " " +
                        dataset.id +
                        " v" +
                        dataset.version,
                    )
                  }
                >
                  {t("Отозвать допуск", "Revoke access")}
                </button>
              )}
            </details>
          </article>
        ))}
      </div>
    </Panel>
  );
}

function Models({
  models,
  t,
  busy,
  request,
}: {
  models: LabModel[];
  t: T;
  busy: boolean;
  request: (action: LabAction, message: string) => void;
}) {
  return (
    <Panel title={t("Реестр моделей", "Model Registry")}>
      {!models.length && (
        <Empty>
          {t(
            "Зарегистрированные модели появятся здесь.",
            "Registered models will appear here.",
          )}
        </Empty>
      )}
      <div className="lab-list">
        {models.map((model) => (
          <article className="lab-record" key={model.id + "/" + model.version}>
            <div className="row wrap lab-title">
              <strong>
                {model.id} v{model.version}
              </strong>
              <Badge s={model.status} />
              {model.eligibility === "BLOCKED" && (
                <span role="status">
                  {model.block_reason === "offline_extract"
                    ? t(
                        "Модель отбора контекста доступна только для офлайн-сравнения.",
                        "Context selector for offline comparison only.",
                      )
                    : model.block_reason === "offline_adapter"
                      ? t(
                          "Адаптер доступен только для локального эксперимента. Активация отключена.",
                          "Offline experiment only. Adapter activation is disabled.",
                        )
                      : model.block_reason
                        ? t(
                            "Нужна новая оценка и подпись. Оператор может вернуть кандидата на проверку командой reassess.",
                            "Fresh evaluation and review required. The operator can reopen the candidate with reassess.",
                          )
                        : t(
                            "Прогноз заблокирован. Нет действующего допуска к данным.",
                            "Prediction blocked. Dataset permissions are missing or expired.",
                          )}
                </span>
              )}
            </div>
            <CenterFields
              entries={[
                [
                  t("Архитектура", "Architecture"),
                  model.diagnostic
                    ? model.architecture +
                      " · " +
                      diagnosticName(model.diagnostic, t)
                    : model.architecture,
                ],
                [t("Формат", "Format"), model.format],
                [t("Датасет", "Dataset"), model.dataset],
                [t("Лицензия", "License"), model.license],
              ]}
            />
            <details>
              <summary>{t("Оценка и хеш", "Evaluation and digest")}</summary>
              <code className="lab-hash">{model.digest}</code>
              <MetricFields metrics={model.metrics} t={t} />
              <p>
                {t(
                  "Только локальная числовая модель. Для допуска нужны отдельная оценка, проверка и подпись независимого рецензента.",
                  "Local numeric model only. Requires separate evaluation and an independent reviewer’s signature.",
                )}
              </p>
              <div className="row wrap">
                {(["activate", "rollback", "disable"] as const)
                  .filter((a) =>
                    a === "activate"
                      ? model.status === "APPROVED" &&
                        model.eligibility === "CHECK_ON_USE"
                      : model.status === "ACTIVE",
                  )
                  .map((action) => {
                    const label =
                      action === "activate"
                        ? t("Активировать", "Activate")
                        : action === "rollback"
                          ? t("Вернуть предыдущую", "Roll back")
                          : t("Отключить", "Disable");
                    return (
                      <button
                        key={action}
                        disabled={busy}
                        onClick={() =>
                          request(
                            {
                              action,
                              id: model.id,
                              digest: model.digest,
                              confirmed: true,
                            },
                            label + " · " + model.id + " · " + model.digest,
                          )
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
              </div>
            </details>
          </article>
        ))}
      </div>
    </Panel>
  );
}

type StartCheck = { request_id: string; previous: RunReceipt | null };

async function acknowledge(endpoint: string, id: string, csrf: string) {
  const controller = new AbortController();
  const deadline = window.setTimeout(() => controller.abort(), 8_000);
  try {
    await api(endpoint + "/training-receipts", { id }, csrf, controller.signal);
  } finally {
    window.clearTimeout(deadline);
  }
}

function UnreadStarts({
  receipts,
  endpoint,
  csrf,
  refresh,
  t,
}: {
  receipts: NonNullable<LabSnapshot["start_receipts"]>;
  endpoint: string;
  csrf: string;
  refresh: () => void;
  t: T;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function mark(id: string) {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await acknowledge(endpoint, id, csrf);
      refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title={t("Квитанции запусков", "Training receipts")}>
      <p>
        {t(
          "Служба приняла эти задания. Получение ответа клиентом не подтверждено. Отметка о просмотре общая для проекта и не меняет очередь.",
          "These jobs were accepted. The service has not seen a client acknowledgement. Marking a receipt as read applies to this project and leaves the queue unchanged.",
        )}
      </p>
      {receipts.pending.map((row) => (
        <div key={row.id} className="row wrap lab-record">
          <code>{row.id}</code>
          <Badge s={row.status} />
          <small>{dateTime(row.created)}</small>
          <button disabled={busy} onClick={() => void mark(row.id)}>
            {t("Отметить прочитанной", "Mark as read")}
          </button>
        </div>
      ))}
      {receipts.more && (
        <small>
          {t(
            "Следующие квитанции появятся после отметки о просмотре.",
            "More receipts will appear after acknowledgement.",
          )}
        </small>
      )}
      {failed && (
        <p role="alert">
          {t(
            "Отметку не удалось сохранить. Обновите лабораторию.",
            "Could not save acknowledgement. Refresh the lab.",
          )}
        </p>
      )}
    </Panel>
  );
}

type Plan = Exclude<LabAction, { action: "start" }> | StartIntent;
type Confirmation = { action: Plan; message: string; guarded: boolean };
function LabContents({
  starts,
  nodes,
  data,
  disabled,
  endpoint,
  csrf,
  refresh,
  query,
  t,
}: {
  data: LabSnapshot;
  starts: TrainingStarts;
  nodes: LabNode[];
  disabled: boolean;
  endpoint: string;
  csrf: string;
  refresh: () => void;
  query: string;
  t: T;
}) {
  const [dataset, setDataset] = useState("");
  const [epochs, setEpochs] = useState("5");
  const [temperature, setTemperature] = useState("");
  const [beta, setBeta] = useState("");
  const [rank, setRank] = useState("4");
  const [depth, setDepth] = useState("1");
  const [seed, setSeed] = useState("42");
  const [pending, setPending] = useState<Confirmation>();
  const [checked, setChecked] = useState<StartCheck | "failed">();
  const [repeat, setRepeat] = useState(false);
  const guarded = data.start_receipts?.version === 1;
  const [error, fail] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useSyncExternalStore(starts.subscribe, starts.snapshot);
  const matches = searchMatcher(query);
  const usable = data.datasets.filter(canTrain);
  const selection = usable.find((entry) => datasetKey(entry) === dataset);
  const epochCount = boundedInt(epochs, 1, 30);
  const seedValue = boundedInt(seed, 0, 2147483647);
  const cpu = nodes.find((node) => node.id === "local-cpu");
  const r = boundedInt(rank, 1, 16),
    layers = boundedInt(depth, 1, 12);
  const preference = selection?.method === "dpo";
  const distilling = selection?.method === "distillation";
  const dense = distilling && selection.targets === "offline_logits";
  const T = Number(temperature);
  const distillation =
    distilling &&
    selection.teacher &&
    selection.targets &&
    (!dense || (T >= 0.25 && T <= 10))
      ? {
          teacher: selection.teacher,
          targets: selection.targets,
          ...(dense ? { temperature: T } : {}),
        }
      : undefined;
  const needsAdapter = preference || distilling || selection?.method === "lora";
  const coefficient = Number(beta);
  const adapter =
    needsAdapter &&
    selection?.base &&
    r &&
    layers &&
    (!distilling || distillation) &&
    (!preference || (coefficient >= 0.01 && coefficient <= 1))
      ? {
          base: selection.base,
          ...(preference ? { beta: coefficient } : {}),
          ...(distillation ? { distillation } : {}),
          rank: r,
          last_layers: layers,
          learning_rate: 0.01,
          accumulation: 4,
          checkpointing: true,
        }
      : undefined;
  const canStart = Boolean(
    cpu?.training &&
    selection &&
    (!needsAdapter || adapter) &&
    epochCount != null &&
    seedValue != null,
  );
  const locked = busy || disabled;

  const request = (action: Plan, message: string) => {
    if (locked || running.current) return;
    setSuccess(false);
    fail("");
    setChecked(undefined);
    setRepeat(false);
    setPending({ action, message, guarded });
    dialog.current?.showModal();
  };

  const intent: StartIntent | undefined =
    selection && epochCount != null && seedValue != null
      ? {
          ...datasetRef(selection),
          method: selection.method,
          ...(adapter ? { adapter } : {}),
          epochs: epochCount,
          seed: seedValue,
          action: "start",
          confirmed: true,
        }
      : undefined;
  const receipt = intent && starts.lookup(endpoint, intent);
  const sending = receipt?.state === "sending";
  const jobVisible =
    receipt?.state === "accepted" &&
    data.jobs.some((job) => job.id === receipt.job);
  const matchesForm = (action: Plan) =>
    action.action !== "start" ||
    (canStart &&
      pending?.guarded === guarded &&
      !sending &&
      !!intent &&
      trainingKey(action) === trainingKey(intent));
  const retrying = receipt?.state === "uncertain";
  const needsCheck = guarded && pending?.action.action === "start" && !retrying;
  const check = checked !== "failed" ? checked : undefined;
  const canConfirm = !needsCheck || (!!check && (!check.previous || repeat));
  useEffect(() => {
    if (!needsCheck || pending?.action.action !== "start") return;
    const { action, confirmed, ...inputs } = pending.action;
    const controller = new AbortController();
    let live = true;
    const timer = window.setTimeout(() => controller.abort(), 8_000);
    setChecked(undefined);
    setRepeat(false);
    void api<StartCheck>(
      endpoint + "/training-check",
      inputs,
      csrf,
      controller.signal,
    )
      .then((result) => {
        if (!live) return;
        if (
          typeof result?.request_id !== "string" ||
          !/^[0-9a-f]{32}$/.test(result.request_id) ||
          (result.previous !== null && !isRunReceipt(result.previous))
        )
          throw Error("INVALID_RECEIPT");
        setChecked(result);
      })
      .catch(() => {
        if (live) setChecked("failed");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      live = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [needsCheck, pending, endpoint, csrf]);

  function beforeStart() {
    if (!canStart || !selection || !intent || sending) return;
    request(
      intent,
      t("Запустить локальное обучение", "Start local training") +
        " · " +
        selection.id +
        " v" +
        selection.version +
        " · " +
        datasetPurpose(selection, t) +
        " · " +
        epochCount +
        t(" эпох", " epochs") +
        (adapter
          ? (preference ? " · DPO · β " + coefficient : "") +
            (distillation
              ? " · " +
                t("Учитель ", "Teacher ") +
                distillation.teacher.id +
                " v" +
                distillation.teacher.version +
                " · " +
                targetName(distillation.targets, t) +
                (dense ? " · T " + T : "") +
                " · SHA-256 " +
                distillation.teacher.digest
              : "") +
            " · LoRA Q/V · r=" +
            adapter.rank +
            " · " +
            t("слоёв", "layers") +
            " " +
            adapter.last_layers +
            " · LR 0.01 · " +
            t("накопление", "accumulation") +
            " 4 · " +
            adapter.base.id +
            " v" +
            adapter.base.version +
            " · SHA-256 " +
            adapter.base.digest
          : ""),
    );
  }

  async function submit(action: Plan) {
    if (locked || running.current || !matchesForm(action) || !canConfirm)
      return;
    running.current = true;
    dialog.current?.close();
    setBusy(true);
    try {
      if (action.action === "start") {
        const id = await starts.send(
          endpoint,
          action,
          async (body) => {
            const controller = new AbortController();
            const timer = window.setTimeout(() => controller.abort(), 30_000);
            try {
              return await api(
                endpoint,
                guarded ? { ...body, guard: "receipt-v1" } : body,
                csrf,
                controller.signal,
              );
            } finally {
              window.clearTimeout(timer);
            }
          },
          check?.request_id,
        );
        // Delivery was successful even if the acknowledgement is lost.
        // Leave the receipt available on the server for manual recovery.
        if (guarded) await acknowledge(endpoint, id, csrf).catch(() => {});
      } else {
        await api(endpoint, action, csrf);
      }
      setSuccess(true);
    } catch (reason) {
      fail(
        reason instanceof HttpError && reason.trainingStale
          ? "STALE_START"
          : reason instanceof Error
            ? reason.message
            : "OFFLINE",
      );
    } finally {
      running.current = false;
      setBusy(false);
      refresh();
    }
  }

  return (
    <div className="lab-stack">
      <Panel title={t("Вычислительные узлы", "Compute nodes")}>
        {data.reservation_feed === undefined && (
          <small>
            {t(
              "Резервы обновляются вместе с общим отчётом лаборатории.",
              "Reservations refresh with the full lab report.",
            )}
          </small>
        )}
        <div className="lab-cards">
          {nodes.map((node) => (
            <NodeCard key={node.id} node={node} t={t} />
          ))}
        </div>
        {!nodes.length && (
          <Empty>
            {t(
              "Телеметрия узлов недоступна.",
              "Node telemetry is unavailable.",
            )}
          </Empty>
        )}
      </Panel>
      {!!data.inventory?.length && (
        <Panel title={t("Проверки оборудования", "Hardware checks")}>
          <small>
            {t(
              "Снимки по запросу оператора действуют 5 минут. Просмотр не запускает SSH и не резервирует GPU.",
              "Operator snapshots expire after 5 minutes. Viewing does not use SSH or reserve a GPU.",
            )}
          </small>
          <div className="lab-cards">
            {data.inventory.map((row) => (
              <InventoryCard key={row.id} row={row} t={t} />
            ))}
          </div>
        </Panel>
      )}
      {!disabled && csrf && data.start_receipts?.pending.length ? (
        <UnreadStarts
          receipts={data.start_receipts}
          endpoint={endpoint}
          csrf={csrf}
          refresh={refresh}
          t={t}
        />
      ) : null}
      {!disabled && validPilotInputs(data.pilot_inputs) && (
        <PilotInputs report={data.pilot_inputs} cpu={cpu} query={query} t={t} />
      )}
      <Panel title={t("Настройки обучения", "Training configuration")}>
        <form
          className="lab-form"
          onSubmit={(event) => {
            event.preventDefault();
            beforeStart();
          }}
        >
          <div className="lab-inputs">
            <label>
              <span>{t("Версия датасета", "Dataset version")}</span>
              <Picker
                t={t}
                label={t("Версия датасета", "Dataset version")}
                value={selection ? dataset : ""}
                onChange={(v) => {
                  setDataset(v);
                  setBeta("");
                  setTemperature("");
                }}
                options={[
                  { value: "", label: t("Выбрать версию", "Select version") },
                  ...usable.map((entry) => ({
                    value: datasetKey(entry),
                    label: entry.id + " v" + entry.version,
                    detail: datasetPurpose(entry, t),
                  })),
                ]}
              />
            </label>
            <label>
              <span>{t("Эпохи", "Epochs")}</span>
              <input
                type="number"
                min={1}
                max={30}
                step={1}
                required
                value={epochs}
                onChange={(event) => setEpochs(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>Seed</span>
              <input
                type="number"
                min={0}
                max={2147483647}
                step={1}
                required
                value={seed}
                onChange={(event) => setSeed(event.currentTarget.value)}
              />
            </label>
            {preference && (
              <label>
                <span>β DPO</span>
                <input
                  type="number"
                  step="any"
                  min={0.01}
                  max={1}
                  required
                  value={beta}
                  placeholder="0.01–1"
                  onChange={(ev) => setBeta(ev.currentTarget.value)}
                />
              </label>
            )}
            {dense && (
              <label>
                <span>{t("Температура логитов", "Logit temperature")}</span>
                <input
                  type="number"
                  step="any"
                  min={0.25}
                  max={10}
                  required
                  value={temperature}
                  placeholder="0.25–10"
                  onChange={(ev) => setTemperature(ev.currentTarget.value)}
                />
              </label>
            )}
            {needsAdapter && (
              <>
                <label>
                  <span>{t("Ранг LoRA", "LoRA rank")}</span>
                  <input
                    type="number"
                    min={1}
                    max={16}
                    required
                    value={rank}
                    onChange={(ev) => setRank(ev.currentTarget.value)}
                  />
                </label>
                <label>
                  <span>{t("Последние слои", "Last layers")}</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    required
                    value={depth}
                    onChange={(ev) => setDepth(ev.currentTarget.value)}
                  />
                </label>
              </>
            )}
          </div>
          <div className="row wrap">
            <button
              type="submit"
              className="accent"
              disabled={locked || !canStart || sending}
            >
              <FlaskConical size={16} />
              {t("Запустить обучение", "Start training")}
            </button>
            {selection && <small>{datasetPurpose(selection, t)}</small>}
          </div>
          {preference && (
            <small>
              {t(
                "Только независимая человеческая разметка. Укажите β от 0,01 до 1. Сравнение с замороженной базой. Адаптер останется офлайн.",
                "Independent human labels only. Choose β from 0.01 to 1. Compared with the frozen base. The adapter stays offline.",
              )}
            </small>
          )}
          {distilling && (
            <small>
              {selection.teacher?.id} v{selection.teacher?.version} →{" "}
              {selection.base?.id} v{selection.base?.version} ·{" "}
              {targetName(selection.targets!, t)} ·{" "}
              {t(
                "Локальная оценка по независимым эталонам. Активация отключена.",
                "Local evaluation against independent labels. Activation disabled.",
              )}
            </small>
          )}
          {!usable.length && (
            <small>
              {t(
                "Выберите проект с версией датасета, допущенной к обучению и оценке.",
                "Choose a project with a dataset version cleared for training and evaluation.",
              )}
            </small>
          )}
          {!cpu?.training && (
            <small>
              {t(
                "CPU-песочница недоступна.",
                "The CPU sandbox is unavailable.",
              )}
            </small>
          )}
        </form>
        {receipt && !disabled && (
          <p role="status">
            {sending
              ? t(
                  "Служба принимает запуск с этими параметрами.",
                  "Submitting this training configuration.",
                )
              : receipt.state === "uncertain"
                ? t(
                    "Служба не подтвердила запуск. Подтвердите те же параметры для повтора с прежним идентификатором.",
                    "Start unconfirmed. Confirm the same settings to retry with the previous request ID.",
                  )
                : jobVisible
                  ? t(
                      "Последний запуск с этими параметрами",
                      "Last run with these settings",
                    ) +
                    " · " +
                    receipt.job
                  : t(
                      "Служба уже приняла запуск с этими параметрами.",
                      "The service has already accepted these settings.",
                    )}
          </p>
        )}
        {success && (
          <p role="status">
            {t("Запрос принят службой.", "The service accepted the request.")}
          </p>
        )}
        {error === "STALE_START" ? (
          <p role="alert">
            {t(
              "История запусков изменилась. Откройте подтверждение заново для сверки.",
              "Run history changed. Reopen confirmation to check it again.",
            )}
          </p>
        ) : error === "START_LIMIT" ? (
          <p role="alert">
            {t(
              "Достигнут предел неподтверждённых запросов. Сверьте задания и повторите прежний запрос.",
              "Unconfirmed request limit reached. Check the jobs and retry a previous request.",
            )}
          </p>
        ) : (
          error && <CenterMessage error={error} t={t} />
        )}
      </Panel>
      {!!data.teachers?.length && (
        <Panel title={t("Локальные учителя", "Local teachers")}>
          <div className="lab-cards">
            {data.teachers
              .filter((row) => matches(row.id, row.status, row.license))
              .map((row) => (
                <article key={row.digest} className="lab-card">
                  <strong>
                    {row.id} v{row.version}
                  </strong>{" "}
                  <Badge s={row.status} />
                  <CenterFields
                    entries={[
                      [
                        t("Методы", "Methods"),
                        row.permitted_targets
                          .map((x) => targetName(x, t))
                          .join(" · "),
                      ],
                      [t("Лицензия", "License"), row.license],
                      [t("Размер словаря", "Vocabulary size"), row.vocab],
                      [
                        t("Допуск до", "Consent expires"),
                        dateTime(row.expires),
                      ],
                    ]}
                  />
                  <details>
                    <summary>{t("Хеш разрешения", "Grant digest")}</summary>
                    <code>{row.digest}</code>
                  </details>
                </article>
              ))}
          </div>
        </Panel>
      )}
      <Datasets
        datasets={data.datasets.filter((entry) =>
          matches(
            entry.id,
            entry.method,
            entry.status,
            entry.origin,
            datasetPurpose(entry, t),
            entry.license,
            entry.author,
            entry.teacher?.id ?? "",
          ),
        )}
        request={request}
        busy={locked}
        t={t}
      />
      <Panel title={t("Задания обучения", "Training jobs")}>
        <div className="lab-list">
          {data.jobs
            .filter((job) =>
              matches(
                job.id,
                job.dataset,
                job.method,
                methodName(job.method, t),
                job.status,
                job.node,
              ),
            )
            .map((job) => (
              <TrainingJob
                key={job.id}
                {...{ job, busy: locked, request, t }}
              />
            ))}
        </div>
        {!data.jobs.length && (
          <Empty>
            {t("Обучение ещё не запускалось.", "No training jobs yet.")}
          </Empty>
        )}
      </Panel>
      <Models
        busy={locked}
        request={request}
        models={data.models.filter((model) =>
          matches(
            model.id,
            model.architecture,
            model.diagnostic,
            model.diagnostic && diagnosticName(model.diagnostic, t),
            model.format,
            model.dataset,
            model.status,
          ),
        )}
        t={t}
      />
      {!disabled && (
        <PairedScores runs={data.paired ?? []} query={query} t={t} />
      )}
      {!disabled && (
        <ClassifierTrials
          runs={data.classifier_trials ?? []}
          query={query}
          t={t}
        />
      )}
      {!disabled && (
        <AdapterTrials runs={data.adapter_trials ?? []} query={query} t={t} />
      )}
      <Comparisons
        models={data.models}
        disabled={disabled}
        comparisons={data.comparisons ?? []}
        query={query}
        t={t}
      />
      <Panel title={t("Результаты обучения", "Training results")}>
        {!data.experiments.length && (
          <Empty>
            {t("Нет результатов обучения.", "No training results yet.")}
          </Empty>
        )}
        <div className="lab-list">
          {data.experiments
            .filter((entry) =>
              matches(entry.id, entry.baseline, entry.candidate, entry.status),
            )
            .map((entry) => (
              <article key={entry.id} className="lab-record">
                <div className="row wrap lab-title">
                  <strong>{entry.id}</strong>
                  <Badge s={entry.status} />
                </div>
                <CenterFields
                  entries={[
                    [
                      t("Контроль обучения", "Training control"),
                      entry.baseline === "zero-linear-v1"
                        ? t("Нулевые веса", "Zero weights")
                        : entry.baseline,
                    ],
                    [t("Кандидат", "Candidate"), entry.candidate],
                  ]}
                />
                <MetricFields metrics={entry.metrics} t={t} />
              </article>
            ))}
        </div>
      </Panel>
      <dialog
        className="lab-confirm"
        ref={dialog}
        onClose={() => setPending(undefined)}
        aria-labelledby="lab-confirmation"
      >
        <h2 id="lab-confirmation">{pending?.message}</h2>
        {pending?.action.action === "start" && !guarded && (
          <p role="status">
            {t(
              "Эта версия службы не поддерживает восстановление квитанций. Перед запуском сверьте список заданий.",
              "This service version does not support receipt recovery. Check existing jobs before starting.",
            )}
          </p>
        )}
        {needsCheck &&
          !disabled &&
          (checked === "failed" ? (
            <p role="alert">
              {t(
                "Не удалось сверить историю запусков. Вернитесь к настройкам и повторите проверку.",
                "Could not check past runs. Return to settings and try again.",
              )}
            </p>
          ) : !check ? (
            <p role="status">
              {t("Проверяем предыдущие запуски…", "Checking previous runs…")}
            </p>
          ) : check.previous ? (
            <div className="lab-record">
              <p>
                {t(
                  "С такими параметрами уже есть задание.",
                  "A job with these settings already exists.",
                )}
              </p>
              <div className="row wrap">
                <code>{check.previous.id}</code>
                <Badge s={check.previous.status} />
                <small>{dateTime(check.previous.created)}</small>
              </div>
              <label className="row wrap">
                <input
                  type="checkbox"
                  checked={repeat}
                  onChange={(ev) => setRepeat(ev.target.checked)}
                />
                {t(
                  "Запустить ещё раз отдельным заданием",
                  "Start again as a separate job",
                )}
              </label>
            </div>
          ) : null)}
        {pending?.action.action === "start" &&
          receipt &&
          receipt.state !== "sending" &&
          matchesForm(pending.action) &&
          !disabled && (
            <p role="status">
              {receipt.state === "uncertain"
                ? t(
                    "Повтор с прежним идентификатором. Уже принятое задание не запустится второй раз.",
                    "Retry with the same request ID. An accepted run will not start twice.",
                  )
                : t(
                    "Будет создано новое задание с теми же параметрами.",
                    "This will create another job with the same settings.",
                  )}
            </p>
          )}
        {pending?.action.action === "start" && !matchesForm(pending.action) && (
          <p role="status">
            {t(
              "Запуск недоступен. Проверьте состояние узла и параметры обучения.",
              "Cannot start. Check node status and training settings.",
            )}
          </p>
        )}
        {pending?.action.action === "start" && (
          <p>
            {t(
              "Задание использует локальный CPU и указанный снимок датасета.",
              "This job uses the local CPU and the selected dataset snapshot.",
            )}
          </p>
        )}
        <div className="row wrap">
          <button
            type="button"
            autoFocus
            onClick={() => dialog.current?.close()}
          >
            {t("Назад", "Back")}
          </button>
          <button
            type="button"
            className="accent"
            disabled={
              locked || !pending || !matchesForm(pending.action) || !canConfirm
            }
            onClick={() => pending && void submit(pending.action)}
          >
            {t("Подтвердить", "Confirm")}
          </button>
        </div>
      </dialog>
    </div>
  );
}

function usageModelLabel(model: string, t: T) {
  return model.startsWith("request:")
    ? t("Модель запроса", "Requested model") + " · " + model.slice(8)
    : model;
}

function intervalLabel(cohort: LabCohort, t: T) {
  if (cohort.lower == null || cohort.upper == null) return "—";
  return (
    number(cohort.lower * 100, t, 1) +
    "–" +
    number(cohort.upper * 100, t, 1) +
    " %"
  );
}

function environmentLabel(env: ExecutionEnvironment | undefined | null, t: T) {
  if (!env) return t("Среда неизвестна", "Unknown environment");
  const access = {
    NONE: t("без инструментов", "no tools"),
    FILES: t("чтение файлов", "file reader"),
    STATIC: t("статическое чтение", "static read"),
    SNAPSHOT: t("снимок", "snapshot"),
    WORKSPACE: t("рабочая копия", "workspace"),
    PROPOSAL: t("предложение правок", "edit proposal"),
  }[env.access];
  return [
    t("Среда", "Environment") + " " + env.group,
    access,
    ...(env.commands ? [t("команд", "commands") + " " + env.commands] : []),
  ].join(" · ");
}

function Environment({
  env,
  t,
}: {
  env: ExecutionEnvironment | undefined | null;
  t: T;
}) {
  if (!env) return <small>{environmentLabel(env, t)}</small>;
  return (
    <details>
      <summary>{environmentLabel(env, t)}</summary>
      <small>
        {t("Лимиты", "Limits")} · CPU {env.cpu_percent}% · RAM {env.memory_mb}{" "}
        {t("МБ", "MB")} · {env.timeout_seconds} {t("с", "s")}
      </small>
      <small>
        {env.pinned
          ? t("Версия весов закреплена", "Pinned weights")
          : t("Версия весов неизвестна", "Unknown weights revision")}
      </small>
    </details>
  );
}

function SkillEvidence({
  data,
  query,
  t,
}: {
  data: SkillReport;
  query: string;
  t: T;
}) {
  const match = searchMatcher(query);
  const rows = data.rows.filter((row) =>
    match(row.provider, row.name, row.version),
  );
  const assessed = data.positive + data.issues;
  return (
    <Panel title={t("Навыки и ревью", "Skills and review")}>
      <div className="lab-cards">
        <div className="lab-record">
          <strong>
            {t(
              "Попытки с назначенными навыками",
              "At least one skill assigned",
            )}{" "}
            · {data.assigned}
          </strong>
          <span>
            {t("Всего попыток", "Total attempts")} {data.attempts} ·{" "}
            {t("Без данных", "Unknown")} {data.unknown}
          </span>
          <small className="lab-caption">
            {data.shadow
              ? t("Сохранено подборов", "Recorded shadow matches") +
                " " +
                data.shadow +
                " · " +
                t("рекомендаций", "suggestions") +
                " " +
                data.suggestions
              : t("Нет данных о теневом подборе", "No shadow matching data")}
          </small>
        </div>
        <div className="lab-record">
          <strong>{t("Подтверждённые действия", "Recorded actions")}</strong>
          <span>
            {t("Подготовка", "Prepared")} {data.prepared} ·{" "}
            {t("Чтение через инструмент", "Tool reads")} {data.read}
          </span>
          <small className="lab-caption">
            {t(
              "Назначений при нескольких попытках",
              "With skills in multi-attempt jobs",
            )}{" "}
            {data.multiple}
          </small>
        </div>
        <div className="lab-record">
          <strong>
            {t("Результаты одиночных запусков", "Single-attempt outcomes")}
          </strong>
          <span>
            {t("Интеграций", "Integrations")} {data.integrated} ·{" "}
            {t("Проверок анализа", "Report reviews")} {assessed}
          </span>
          <small className="lab-caption">
            {assessed
              ? t("Без замечаний", "Clear") +
                " " +
                data.positive +
                " · " +
                t("с замечаниями", "issues") +
                " " +
                data.issues
              : t(
                  "Нет подтверждённых оценок анализа",
                  "No verified report assessments",
                )}
          </small>
        </div>
      </div>
      {rows.length ? (
        <div
          className="lab-table"
          tabIndex={0}
          role="region"
          aria-label={t("По версиям навыков", "By skill version")}
        >
          <table>
            <thead>
              <tr>
                {[
                  t("Навык", "Skill"),
                  t("Назначения", "Assignments"),
                  t("Подготовка", "Prepared"),
                  t("Чтение", "Reads"),
                  t("Интеграции", "Integrations"),
                  t("Ревью анализа", "Report review"),
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={JSON.stringify([row.provider, row.name, row.version])}>
                  <th scope="row">
                    {row.name}
                    <small>
                      {row.provider} ·{" "}
                      {row.version ?? t("версия неизвестна", "unknown version")}
                    </small>
                  </th>
                  <td>{row.assigned}</td>
                  <td>
                    {row.prepared || "—"}
                    {row.prepared > 0 && (
                      <small>
                        {row.provider === "codex"
                          ? t("Контекст", "Prompt")
                          : t("Копии файлов", "File copies")}
                      </small>
                    )}
                  </td>
                  <td>{row.read || "—"}</td>
                  <td>{row.integrated || "—"}</td>
                  <td>
                    {row.positive + row.issues ? (
                      <>
                        {t("Без замечаний", "Clear")} {row.positive}
                        <small>
                          {t("С замечаниями", "Issues")} {row.issues}
                        </small>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>
          {data.rows.length
            ? t("Навыки не найдены.", "No matching skills.")
            : t(
                "Нет записей о назначении навыков.",
                "No recorded skill assignments.",
              )}
        </Empty>
      )}
      {(data.limited > 0 || data.omitted > 0) && (
        <p role="status">
          {t(
            "Выборка ограничена. Пропущено назначений",
            "Partial sample. Assignments omitted",
          )}{" "}
          {data.omitted} · {t("проверки сверх лимита", "reviews beyond limit")}{" "}
          {data.limited}
          {data.limited > 0 && data.review_checks != null && (
            <>
              {" "}
              · {t("Проверено записей ревью", "Review records checked")}{" "}
              {data.review_checks} / {data.review_checks + data.limited}
            </>
          )}{" "}
          {t(
            "Выборка ограничена по порядку идентификаторов задач. Итоги ревью могут быть неполными.",
            "The sample is bounded in task ID order. Review totals may be incomplete.",
          )}
        </p>
      )}
      <details>
        <summary>
          {t("Как читать отчёт о навыках", "How to read skill evidence")}
        </summary>
        <p className="lab-caption">
          {t(
            "Сводка учитывает попытки Codex и Kimi в этом проекте. Поиск фильтрует строки таблицы. Прочерк означает отсутствие подтверждения. От фонового подбора учитываются только сохранённые рекомендации. Подготовка фиксирует сборку контекста Codex или копий для Kimi. Чтение означает обработанный запрос инструмента. Применение инструкции моделью неизвестно.",
            "Totals cover Codex and Kimi attempts in this project. Search filters table rows. A dash means no evidence. Only persisted shadow matches are counted. Preparation records Codex prompt assembly or copies for Kimi. Reads count tool requests served. Actual model use is unknown.",
          )}
        </p>
        <p className="lab-caption">
          {t(
            "Результаты учитываются после подготовки или чтения известной версии. Интеграция требует независимого ревью и тестов. Для анализа учитывается проверка Codex с привязкой к отчёту. Одна задача может попасть в несколько строк. Эти наблюдения не доказывают влияние навыка на качество.",
            "Outcomes require preparation or a read of a known version. Integrations require independent review and tests. Analysis requires a linked Codex review. A job may appear in multiple rows. These associations do not establish an effect on quality.",
          )}
        </p>
      </details>
    </Panel>
  );
}

function RagLifecycle({
  costs,
  query,
  t,
}: {
  costs: RagCosts;
  query: string;
  t: T;
}) {
  const matches = searchMatcher(query);
  const rows = costs.pairs.filter((g) =>
    matches(
      g.category,
      g.kind,
      g.complexity,
      environmentLabel(g.environment, t),
      ...g.components.flatMap((c) => [c.provider, c.model]),
    ),
  );
  return (
    <Panel title={t("RAG и расход на результат", "RAG and spend per delivery")}>
      <p className="lab-caption">
        {t(
          "Исходные задания с назначением RAG",
          "Original jobs with a recorded RAG policy",
        )}{" "}
        {costs.eligible} · {t("Без назначения RAG", "Without RAG assignment")}{" "}
        {costs.unassigned}
        {!!costs.retries && (
          <>
            {" "}
            · {t("Ручные повторы", "Manual retries")} {costs.retries}
          </>
        )}
        {!!costs.pending_retries && (
          <>
            {" "}
            · {t("Ещё выполняются", "Still pending")} {costs.pending_retries}
          </>
        )}
      </p>
      {costs.retry_history_incomplete && (
        <p role="status" className="lab-caption">
          {costs.retry_limit_exceeded
            ? t(
                "Слишком много связей повторов. Показан только измеренный расход. Сравнение недоступно.",
                "Retry history exceeds the reporting limit. Only recorded spend is available. Comparisons are withheld.",
              )
            : t(
                "Не удалось связать все повторы. Средние значения и сравнение RAG скрыты.",
                "Some retries could not be linked. Averages and RAG comparisons are withheld.",
              )}
        </p>
      )}
      {rows.length > 0 ? (
        <div
          className="lab-table"
          tabIndex={0}
          role="region"
          aria-label={t("Сравнение расхода RAG", "RAG spend comparison")}
        >
          <table>
            <thead>
              <tr>
                {[
                  t("Группа", "Group"),
                  t("Модель", "Model"),
                  t("Без RAG", "RAG off"),
                  t("С RAG", "RAG on"),
                  t("Разница", "Change"),
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            {rows.map((g, i) => (
              <tbody key={i}>
                {g.components.map((part, j) => {
                  const values = ragPerDelivery(g, part, costs.minimum);
                  return (
                    <tr key={JSON.stringify([part.provider, part.model])}>
                      {j === 0 && (
                        <th scope="rowgroup" rowSpan={g.components.length}>
                          {g.category}
                          <small>
                            {g.kind} · {g.complexity} · #{i + 1}
                          </small>
                          <Environment env={g.environment} t={t} />
                          <small>
                            {t("С подсказками", "With hints")}{" "}
                            {g.enabled.with_hints} / {g.enabled.closed}
                          </small>
                        </th>
                      )}
                      <td>
                        {part.provider}
                        <small>{usageModelLabel(part.model, t)}</small>
                      </td>
                      {(["disabled", "enabled"] as const).map((key) => (
                        <td key={key}>
                          <strong>{number(values?.[key], t)}</strong>
                          <small>
                            {t("Принято", "Accepted")} {g[key].accepted} /{" "}
                            {g[key].closed}
                          </small>
                        </td>
                      ))}
                      <td>
                        <strong>
                          {values && values.change > 0 ? "+" : ""}
                          {number(values?.change, t)}
                        </strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            ))}
          </table>
        </div>
      ) : (
        <Empty>
          {costs.pairs.length
            ? t("Группы не найдены.", "No matching groups.")
            : t(
                "Пока нет сопоставимых групп с полными замерами.",
                "No comparable groups with complete measurements yet.",
              )}
        </Empty>
      )}
      <p className="lab-caption">
        {t(
          "Недостаточно принятых задач в группах",
          "Groups with too few accepted jobs",
        )}{" "}
        {costs.insufficient} ·{" "}
        {t(
          "Пропуски или несовместимые данные",
          "Missing or incompatible records",
        )}{" "}
        {costs.incomplete}
        {costs.omitted > 0 && (
          <>
            {" "}
            · {t("За пределами таблицы", "Omitted groups")} {costs.omitted}
          </>
        )}
      </p>
      {costs.incomplete > 0 && costs.gaps && (
        <p className="lab-caption">
          {t("Причины могут пересекаться.", "Reasons may overlap.")}{" "}
          {t("Модель неизвестна", "Unknown model")} {costs.gaps.unknown_model} ·{" "}
          {t("Неполные счётчики", "Missing counters")}{" "}
          {costs.gaps.missing_usage} ·{" "}
          {t("Нет подтверждения результата", "Unverified outcome")}{" "}
          {costs.gaps.unjudged} ·{" "}
          {t(
            "Ревью, история или настройки",
            "Review, history or configuration",
          )}{" "}
          {costs.gaps.invalid}
          {costs.gaps.environment !== undefined && (
            <>
              {" "}
              ·{" "}
              {t(
                "Среда неизвестна или изменилась",
                "Unknown or changed environment",
              )}{" "}
              {costs.gaps.environment}
            </>
          )}
        </p>
      )}
      <details>
        <summary>
          {t("Что входит в сравнение RAG", "What the RAG comparison includes")}
        </summary>
        <p>
          {t(
            "Минимум принятых задач с каждой стороны",
            "Minimum accepted jobs per side",
          )}{" "}
          {costs.minimum}.{" "}
          {t(
            "Сопоставляем задачи на одной базе и версии профиля с одинаковым типом работы, риском, исходной моделью и средой запуска. Номер среды действует в этом отчёте. Режим фиксируется до поиска. Пустая выдача остаётся в группе с RAG.",
            "Compare jobs on the same base and profile version with the same work type, risk, initial model and execution environment. Environment numbers are local to this report. The policy is fixed before retrieval. Empty retrievals stay in the RAG group.",
          )}
        </p>
        <p>
          {t(
            "Если в группе был авторазбор P100, все такие запросы должны иметь одну подтверждённую среду. При пропуске или смене среды расход остаётся в таблице исполнителей.",
            "If a group used automatic P100 diagnostics, all such calls must share one recorded runtime. Costs remain in the provider table if runtime evidence is missing or different.",
          )}
        </p>
        <p>
          {t(
            "Ручной повтор продолжает исходное задание. Учитываем расход всех попыток и связанных ревью, результат берём из последнего запуска. Пока повтор не оценён или если менялся режим RAG, сравнение этой группы скрыто. Плюс означает больший расход с RAG. Сравнение не доказывает экономию подписки.",
            "Manual retries continue the original job. All attempts and linked reviews count towards spend per accepted outcome. Only the final run determines acceptance. Pending outcomes or a changed RAG policy block comparison. A positive change means more tokens with RAG. This observation does not establish subscription savings.",
          )}
        </p>
      </details>
    </Panel>
  );
}

function WorkloadCosts({
  rows,
  t,
  query,
}: {
  rows: LabCohort[];
  t: T;
  query: string;
}) {
  const names: Record<WorkloadSource, string> = {
    PRIMARY: t("Основные задачи", "Primary jobs"),
    ANALYSIS_REVIEW: t(
      "Фоновая проверка анализа",
      "Background analysis review",
    ),
    CHANGE_REVIEW: t("Фоновая проверка изменений", "Background change review"),
    REVIEW: t("Отдельное ревью", "Standalone review"),
    SKILL_DUPLICATE_REVIEW: t("Сверка навыков", "Skill comparison"),
    RAG_ADVISOR: t("Советник RAG", "RAG advisor"),
    ORDER_FALLBACK: t(
      "Разбор доски при отказе NPU",
      "Board review on NPU fallback",
    ),
    TRIAGE: t("Сортировка по запросу", "On-demand triage"),
    UNKNOWN: t("Назначение неизвестно", "Unknown purpose"),
  };
  const matches = searchMatcher(query);
  const parts = workloadBreakdown(rows, (row, source) =>
    matches(
      source,
      names[source],
      row.provider,
      row.model,
      row.category,
      row.complexity,
      environmentLabel(row.environment, t),
    ),
  );
  const title = t("Расход по назначению", "Usage by purpose");
  return (
    <Panel title={title}>
      <p className="lab-caption">
        {t(
          "Каждая известная попытка воркера учтена один раз, включая повторы и сбои. В таблице показаны известные входные и выходные токены. Прочерк означает отсутствие данных. Чаты и локальная обработка вне воркеров сюда не входят.",
          "Each recorded worker attempt counts once, including retries and failures. The table shows observed input and output tokens. A dash means no data. Chats and local processing outside workers are excluded.",
        )}
      </p>
      {!parts.length ? (
        <Empty>
          {t(
            "Для этой выборки нет разбивки по назначению.",
            "No breakdown by purpose for this selection.",
          )}
        </Empty>
      ) : (
        <>
          <div
            className="lab-table"
            tabIndex={0}
            role="region"
            aria-label={t("Попытки по назначению", "Attempts by purpose")}
          >
            <table>
              <thead>
                <tr>
                  <th>{t("Назначение", "Purpose")}</th>
                  <th>{t("Исполнитель", "Provider")}</th>
                  <th>{t("Токены", "Tokens")}</th>
                  <th>
                    {t("Полный замер / попытки", "Full reports / attempts")}
                  </th>
                  <th>{t("Из них со сбоем", "Failed attempts")}</th>
                  <th>{t("Время работы", "Worker time")}</th>
                </tr>
              </thead>
              <tbody>
                {parts.map(({ source, provider, model, total, entries }) => (
                  <tr
                    key={JSON.stringify([source, provider, model])}
                    data-purpose={source}
                  >
                    <th scope="row">
                      <details>
                        <summary>{names[source]}</summary>
                        {entries.map(({ row, cost }, index) => (
                          <small key={index}>
                            {row.category} · {row.complexity} ·{" "}
                            {environmentLabel(row.environment, t)} ·{" "}
                            {number(cost.tokens, t, 0)} {t("ток.", "tokens")} ·{" "}
                            {cost.complete}/{cost.attempts}{" "}
                            {t("полных", "full")}
                          </small>
                        ))}
                      </details>
                    </th>
                    <td>
                      {provider}
                      <small>{usageModelLabel(model, t)}</small>
                    </td>
                    <td>
                      {number(total.tokens, t, 0)}
                      {total.reported > 0 &&
                        total.complete < total.attempts && (
                          <small>{t("Неполная сумма", "Partial sum")}</small>
                        )}
                    </td>
                    <td>
                      {total.complete} / {total.attempts}
                      <small>
                        {t("Частично", "Partial")} ·{" "}
                        {total.reported - total.complete}
                        <br />
                        {t("Нет данных", "Missing")} ·{" "}
                        {total.attempts - total.reported}
                      </small>
                    </td>
                    <td>
                      {total.failed}
                      {total.failed > 0 && (
                        <small>
                          {number(total.failed_tokens, t, 0)}{" "}
                          {t("ток.", "tokens")} · {t("данные", "reports")}{" "}
                          {total.failed_reported}/{total.failed}
                        </small>
                      )}
                    </td>
                    <td>
                      {total.seconds == null ? "—" : duration(total.seconds)}
                      <small>
                        {t("Замеры", "Timed")} · {total.timed}/{total.attempts}
                      </small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="lab-caption">
            {t(
              "Раскройте назначение для сравнения категорий, сложности и среды. Время параллельных запусков суммируется. Жизненный цикл ниже уже включает связанные проверки. Не складывайте эти таблицы.",
              "Expand a purpose to compare categories, complexity and environments. Concurrent durations add up. The lifecycle below already includes linked reviews. Do not add these tables together.",
            )}
          </p>
        </>
      )}
    </Panel>
  );
}

function WorkflowCosts({
  rows,
  t,
  query,
}: {
  rows: Workflow[];
  t: T;
  query: string;
}) {
  const matches = searchMatcher(query);
  const selected = rows.filter((g) =>
    matches(
      g.category,
      g.kind,
      g.complexity,
      ...g.components.flatMap((c) => [c.provider, c.model]),
    ),
  );
  return (
    <Panel title={t("Расход на принятый результат", "Spend per delivery")}>
      <p className="lab-caption">
        {t(
          "Для каждой модели делим токены всей группы на число принятых задач. Включены доработки, неудачные задачи, привязанные фоновые ревью и авторазбор ошибок P100. При неполном учёте среднее скрыто.",
          "Each model’s tokens across the group are divided by accepted tasks. Includes retries, unsuccessful jobs, linked background reviews and P100 failure triage. Incomplete groups have no average.",
        )}
      </p>
      {!selected.length ? (
        <Empty>
          {t(
            "Нет закрытых задач с подходящими данными.",
            "No matching closed jobs.",
          )}
        </Empty>
      ) : (
        <div
          className="lab-table"
          tabIndex={0}
          role="region"
          aria-label={t("Расход исполнителей", "Worker spend")}
        >
          <table>
            <thead>
              <tr>
                {[
                  t("Группа", "Group"),
                  t("Принято / закрыто", "Accepted / closed"),
                  t("Полный учёт", "Full coverage"),
                  t("Модель", "Model"),
                  t("Токены", "Tokens"),
                  t("Из них на сбои", "Of which failed"),
                  t("Из них на ревью", "Of which reviews"),
                  t("На результат", "Per delivery"),
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            {selected.map((g) => (
              <tbody key={JSON.stringify([g.category, g.complexity, g.kind])}>
                {(g.components.length ? g.components : [null]).map(
                  (part, i) => (
                    <tr
                      key={
                        part
                          ? JSON.stringify([part.provider, part.model])
                          : "none"
                      }
                    >
                      {i === 0 && (
                        <>
                          <th
                            scope="rowgroup"
                            rowSpan={g.components.length || 1}
                          >
                            {g.category}
                            <small>
                              {g.kind} · {g.complexity}
                            </small>
                          </th>
                          <td rowSpan={g.components.length || 1}>
                            {g.accepted} / {g.closed}
                            {!!g.retries && (
                              <small>
                                {t("Ручные повторы", "Manual retries")} ·{" "}
                                {g.retries}
                              </small>
                            )}
                            {g.unsettled && (
                              <small>
                                {t(
                                  "Есть расход без подтверждённого итога",
                                  "Includes spend without a confirmed outcome",
                                )}
                              </small>
                            )}
                            {g.switched > 0 && (
                              <small>
                                {t("Со сменой агента", "With handoff")} ·{" "}
                                {g.switched}
                              </small>
                            )}
                          </td>
                          <td rowSpan={g.components.length || 1}>
                            {g.covered} / {g.closed}
                            {g.covered !== g.closed && (
                              <small>
                                {t("Есть пропуски", "Missing data")}
                              </small>
                            )}
                          </td>
                        </>
                      )}
                      {part ? (
                        <>
                          <th scope="row">
                            {part.provider}
                            {part.provider === "p100" && (
                              <small>
                                {t(
                                  "Авторазбор ошибок",
                                  "Automatic failure triage",
                                )}
                              </small>
                            )}
                            <small>{usageModelLabel(part.model, t)}</small>
                          </th>
                          <td>
                            {part.reported ? number(part.tokens, t, 0) : "—"}
                            <small>
                              {t("Полных замеров", "Complete samples")} ·{" "}
                              {part.complete} / {part.attempts}
                            </small>
                            {part.provider === "p100" &&
                              part.runtime_reports != null && (
                                <small>
                                  {t("Среда известна", "Runtime recorded")} ·{" "}
                                  {part.runtime_reports} / {part.attempts}
                                </small>
                              )}
                          </td>
                          <td>
                            {part.failed_reported
                              ? number(part.failed_tokens, t, 0)
                              : "—"}
                            {part.failed > 0 && (
                              <small>
                                {part.failed_reported} / {part.failed}
                              </small>
                            )}
                          </td>
                          <td>
                            {part.review_reported
                              ? number(part.review_tokens, t, 0)
                              : "—"}
                            {part.reviews > 0 && (
                              <small>
                                {part.review_reported} / {part.reviews}
                              </small>
                            )}
                          </td>
                          <td>
                            <strong>
                              {number(perDelivery(g, part), t, 1)}
                            </strong>
                          </td>
                        </>
                      ) : (
                        <td colSpan={5}>
                          {t("Нет данных о запусках", "No attempt data")}
                        </td>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            ))}
          </table>
        </div>
      )}
      <p className="lab-caption">
        {t(
          "Попытки ревью со сбоем входят в обе подгруппы. Расход чата и ручного ревью неизвестен. Единицы разных моделей учитываются отдельно.",
          "A failed review belongs to both subsets. Chat and manual review costs are unknown. Model units are reported separately.",
        )}
      </p>
    </Panel>
  );
}

function Efficiency({
  rows,
  t,
  query,
}: {
  rows: LabCohort[];
  query: string;
  t: T;
}) {
  const matches = searchMatcher(query);
  const selected = rows.filter((entry) =>
    matches(
      entry.provider,
      entry.model,
      entry.category,
      entry.complexity,
      environmentLabel(entry.environment, t),
    ),
  );
  return (
    <Panel title={t("Результаты по группам задач", "Results by task cohort")}>
      <p className="lab-caption">
        {t(
          "Сравнивайте строки одной категории, сложности и типа работы. Интервал относится к независимо проверенным результатам. Токены на принятый результат учитывают только принятые задачи с полным измерением всех попыток одной модели.",
          "Compare cohorts with the same category, complexity, and workload. The interval covers independently evaluated outcomes. Tokens per accepted task cover accepted work with complete measurements from a single model.",
        )}
      </p>
      {!selected.length ? (
        <Empty>
          {t(
            "Нет наблюдений в этой выборке.",
            "No observations in this selection.",
          )}
        </Empty>
      ) : (
        <div
          className="lab-table"
          tabIndex={0}
          role="region"
          aria-label={t("Таблица эффективности", "Efficiency table")}
        >
          <table>
            <thead>
              <tr>
                {[
                  t("Провайдер и модель", "Provider and model"),
                  t("Категория и сложность", "Category and complexity"),
                  t("Принято / проверено", "Accepted / evaluated"),
                  t("С первого раза", "First pass"),
                  t("Доработка", "Reworked"),
                  t("Ошибки", "Failed"),
                  t("Переключения", "Failovers"),
                  t("Интервал 95%", "95% interval"),
                  t("Время до принятия, среднее", "Mean time to acceptance"),
                  t("Учтено токенов", "Reported tokens"),
                  t(
                    "Полные замеры / попыток",
                    "Complete measurements / attempts",
                  ),
                  t("Токены / принято", "Tokens / accepted"),
                ].map((text) => (
                  <th scope="col" key={text}>
                    {text}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {selected.map((entry) => (
                <tr
                  key={JSON.stringify([
                    entry.provider,
                    entry.model,
                    entry.category,
                    entry.complexity,
                    entry.background,
                    entry.environment?.group,
                  ])}
                >
                  <th scope="row">
                    <strong>{entry.provider}</strong>
                    <small>{usageModelLabel(entry.model, t)}</small>
                    {entry.model_pairs?.map((pair, index) => (
                      <small key={index} data-model-pair={pair.comparison}>
                        {pair.attempts} × {modelSummary(pair, t)}
                      </small>
                    ))}
                    <Environment env={entry.environment} t={t} />
                  </th>
                  <td>
                    {entry.category}
                    <small>
                      {entry.complexity}
                      {entry.background ? t(" · фон", " · background") : ""}
                    </small>
                  </td>
                  <td>
                    {entry.accepted} / {entry.outcome_samples}
                    <small>
                      {t("Всего задач", "Total tasks")} · {entry.tasks}
                    </small>
                  </td>
                  <td>
                    {entry.first_pass} / {entry.first_pass_samples}
                  </td>
                  <td>{entry.reworked}</td>
                  <td>
                    {entry.failed}
                    {entry.timeout_attempts > 0 && (
                      <small>
                        {t("Таймауты", "Timeouts")} · {entry.timeout_attempts}
                      </small>
                    )}
                  </td>
                  <td>{entry.failovers}</td>
                  <td>
                    {intervalLabel(entry, t)}
                    {!entry.sufficient_evidence && (
                      <small>{t("Мало данных", "Low sample size")}</small>
                    )}
                  </td>
                  <td>
                    {entry.acceptance_timed
                      ? duration(
                          entry.acceptance_seconds / entry.acceptance_timed,
                        )
                      : "—"}
                    {entry.acceptance_timed > 0 && (
                      <small>
                        {t("Замеров", "Samples")} · {entry.acceptance_timed}
                      </small>
                    )}
                  </td>
                  <td>
                    {entry.measured_attempts > 0
                      ? number(entry.known_tokens, t, 0)
                      : "—"}
                    {entry.measured_attempts > 0 &&
                      entry.fully_measured_attempts < entry.attempts && (
                        <small>
                          {t("Частичные данные", "Partial telemetry")}
                        </small>
                      )}
                    {entry.review_attempts > 0 && (
                      <small>
                        {t("Попытки ревью", "Review attempts")} ·{" "}
                        {entry.review_attempts}
                      </small>
                    )}
                  </td>
                  <td>
                    {entry.fully_measured_attempts} / {entry.attempts}
                    {entry.delivery_counts && (
                      <small>{deliverySummary(entry.delivery_counts, t)}</small>
                    )}
                  </td>
                  <td>
                    {number(cloudTokensPerAccepted(entry), t, 1)}
                    {["codex", "kimi"].includes(entry.provider) && (
                      <small>
                        {t("Измерено", "Measured")} · {entry.accepted_measured}{" "}
                        / {entry.accepted}
                      </small>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="lab-caption">
        {t(
          "Денежная стоимость, использование детерминированных инструментов и предотвращённые дубликаты в этом отчёте недоступны.",
          "This report has no pricing, deterministic tool share, or count of prevented duplicates.",
        )}
      </p>
    </Panel>
  );
}

type HistoryView = {
  decisions?: DecisionSource[];
  project: string;
  limited: boolean;
  current_revision: string | null;
  entries: Array<{
    id: string;
    type: string;
    status: string;
    source: string;
    at: number | null;
    revision: string | null;
    freshness: string;
  }>;
  timeline: ReplayEvent[];
  before: number;
  profile_version: number;
  observed_head?: { revision: string; at: number } | null;
  next_cursor?: string;
  page_cursor?: string;
};
const names: Record<string, [string, string]> = {
  VECTOR_GAPS: ["Фрагменты без векторов", "Chunks missing vectors"],
  ACKNOWLEDGED_DUPLICATES: [
    "Отмеченные похожие карточки",
    "Flagged similar cards",
  ],
  EXACT_READS_COALESCED: [
    "Объединённые обращения на чтение",
    "Coalesced read requests",
  ],
  VERIFIED_READS_REUSED: [
    "Повторно использованные проверенные отчёты",
    "Verified reports reused",
  ],
  REPEATED_SEARCHES: ["Повторы поиска", "Repeated searches"],
  EMPTY_SEARCHES: ["Запросы без совпадений", "Searches with no hits"],
  LIMITED_SEARCHES: ["Ограниченные выборки", "Limited result sets"],
  TIMEOUT_ATTEMPTS: ["Попытки с таймаутом", "Timed-out attempts"],
  FAILED_ATTEMPTS: ["Неудачные попытки", "Failed attempts"],
  PROVIDER_HANDOFFS: ["Смены исполнителя", "Provider handoffs"],
  REWORKED_TASKS: ["Доработанные задачи", "Reworked tasks"],
};
function RouteComparison({
  report,
  t,
  query,
}: {
  report: NonNullable<LabSnapshot["route_shadow"]>;
  t: T;
  query: string;
}) {
  const title = t("Выбор исполнителя", "Provider selection");
  const reasons = {
    UNCHANGED: t("Исходный выбор сохранён", "Initial choice retained"),
    AVOID_FAILURE: t(
      "Учтены сбой или замечание",
      "Failure or concern respected",
    ),
    SUPPORTED: t("Достаточно оценок для смены", "Evidence supports switching"),
    LOW_EVIDENCE: t(
      "Строгое правило сохранило бы исходный выбор",
      "Stricter rule would keep the initial choice",
    ),
  };
  const matches = searchMatcher(query);
  const tags = [
    title,
    "маршрутизация",
    "routing",
    "Wilson",
    "Уилсон",
    "Codex",
    "Kimi",
  ];
  const rows = report.groups.filter((row) =>
    matches(
      ...tags,
      row.category,
      row.role,
      row.kind,
      row.reason,
      reasons[row.reason],
    ),
  );
  if (!rows.length && !matches(...tags)) return null;
  return (
    <details className="lab-record" data-route-comparison>
      <summary>
        {title} ·{" "}
        {report.assignments
          ? t("Расхождения", "Disagreements") +
            " " +
            report.differences +
            " / " +
            report.assignments
          : t("Нет наблюдений", "No observations")}
      </summary>
      <p>
        {t(
          "Сравниваем первые автоматические назначения, когда допущены и Codex, и Kimi. Альтернативный вариант не запускается. Его результат и стоимость неизвестны.",
          "First automatic assignments where both Codex and Kimi qualified. The alternative did not run. Its outcome and cost are unknown.",
        )}
      </p>
      {!!report.assignments && (
        <p>
          <strong>
            {t("Изменено адаптивным правилом", "Adaptive overrides")} ·{" "}
            {report.overrides} / {report.assignments}
          </strong>
          {" · "}
          {t(
            "Строгое правило выбрало бы другого исполнителя",
            "Stricter rule would choose differently",
          )}{" "}
          · {report.differences} / {report.assignments}
        </p>
      )}
      {rows.map((row) => (
        <details
          key={[
            row.category,
            row.role,
            row.kind,
            row.baseline,
            row.actual,
            row.reason,
            row.good,
            row.total,
          ].join("/")}
          open={row.actual !== row.alternative || rows.length === 1}
        >
          <summary>
            <strong>
              {row.category} · {row.role} · {row.kind}
            </strong>
            {" · "}
            {t("Назначений", "Assignments")} {row.assignments}
          </summary>
          <div className="lab-cards">
            <div>
              <small>{t("Исходный выбор", "Initial choice")}</small>
              <div>
                <strong>{row.baseline}</strong>
              </div>
            </div>
            <div>
              <small>{t("Назначен", "Assigned")}</small>
              <div>
                <strong>{row.actual}</strong>
              </div>
            </div>
            <div>
              <small>{t("Строгое правило", "Stricter rule")}</small>
              <div>
                <strong>{row.alternative}</strong>
              </div>
            </div>
          </div>
          <p>{reasons[row.reason]}</p>
          <p className="lab-caption">
            {t("Предыдущие положительные оценки", "Prior positive ratings")} (
            {row.actual}) · {row.good} / {row.total} ·{" "}
            {t("Нижняя граница Уилсона", "Wilson lower bound")}{" "}
            {row.lower == null ? "—" : (row.lower * 100).toFixed(1) + "%"}
          </p>
          <p>
            {t("Оценено", "Judged")} · {row.judged} / {row.assignments} ·{" "}
            {t("Принято", "Accepted")} {row.accepted} ·{" "}
            {t("Без подтверждения", "Unconfirmed")}{" "}
            {row.assignments - row.judged}
          </p>
        </details>
      ))}
      <details>
        <summary>
          {t("Как читать сравнение", "How to read this comparison")}
        </summary>
        <p>
          {t(
            "Для смены по качеству требуется нижняя граница 95% интервала Уилсона от",
            "A quality-based switch requires a 95% Wilson lower bound of at least",
          )}{" "}
          {report.floor * 100}%.{" "}
          {t(
            "Сбои и замечания учитываются в обоих вариантах. История исполнителя может включать разные модели. Оценки отобраны диспетчером, интервал служит ориентиром.",
            "Both rules respect failures and concerns. Provider history may span models. Ratings reflect selected assignments and the interval is a heuristic.",
          )}
        </p>
        <p className="lab-caption">
          {t("Лимит предыдущих оценок", "Prior rating limit")} {report.window} ·{" "}
          {t("Дней", "Days")} {report.days} ·{" "}
          {t("Последних событий службы", "Recent service events")} {report.tail}{" "}
          · {t("Лимит назначений проекта", "Project assignment limit")}{" "}
          {report.limit} · {t("Версия", "Version")}{" "}
          <code>{report.version.slice(0, 12)}</code>
        </p>
        <p>
          {t(
            "В итогах учитываются только подтверждённые решения после единственной завершённой попытки. Поиск фильтрует строки, итоги относятся ко всей выборке.",
            "Outcomes require a verified decision after a single completed attempt. Search filters rows only. Totals cover the whole sample.",
          )}
        </p>
      </details>
    </details>
  );
}
function Findings({
  data,
  t,
  query,
}: {
  data: LabSnapshot;
  t: T;
  query: string;
}) {
  const matches = searchMatcher(query);
  return (
    <Panel title={t("Наблюдения за работой", "Operational observations")}>
      <p className="lab-caption">
        {t(
          "Теневой режим. Маршрутизация не меняется. Счётчики относятся к разным этапам и периодам, их нельзя складывать.",
          "Shadow mode. No routing changes. Observations span different time windows and should not be added together.",
        )}
      </p>
      {data.route_shadow && (
        <RouteComparison report={data.route_shadow} t={t} query={query} />
      )}
      {data.shadow?.optimization &&
        (data.shadow.optimization.items.length > 0 ||
          data.shadow.optimization.missing > 0) &&
        matches(
          "Atlas",
          "оптимизация индекса",
          "index optimization",
          "VECTOR_GAPS",
          "Фрагменты без векторов",
          "Chunks missing vectors",
          ...data.shadow.optimization.items.flatMap((row) => [
            row.id,
            row.stage,
            row.revision,
          ]),
        ) && (
          <details className="lab-record">
            <summary>
              {t("Оптимизация индекса Atlas", "Atlas index optimization")} ·{" "}
              {data.shadow.optimization.items.length}
            </summary>
            <IndexProposals data={data.shadow.optimization} t={t} />
          </details>
        )}
      {!data.route_shadow &&
        !data.shadow?.findings.length &&
        !data.shadow?.optimization?.items.length && (
          <Empty>{t("Наблюдений пока нет.", "No observations yet.")}</Empty>
        )}
      {data.shadow?.findings.map((f) => {
        const title = names[f.code] ? t(...names[f.code]) : f.code;
        if (!matches(title, f.code)) return null;
        return (
          <details key={f.code} className="lab-record">
            <summary>
              {title} · {f.count}
            </summary>
            <p>
              {t(f.risk, "A signal alone does not establish a regression.")}
            </p>
            <p>
              {t(
                f.verification,
                "Compare matched evidence from the same project before making changes.",
              )}
            </p>
            <p>
              {t(f.rollback, "Keep the current policy available for rollback.")}
            </p>
          </details>
        );
      })}
    </Panel>
  );
}
function ReviewSignals({
  csrf,
  data,
  t,
  query,
}: {
  csrf: string;
  data: LabSnapshot;
  t: T;
  query: string;
}) {
  const matches = searchMatcher(query);
  const riskNames: Record<string, string> = {
    PYTHON_ARGUMENT_CONFLICT: t(
      "Возможная несовместимость аргументов",
      "Possible argument mismatch",
    ),
    PYTHON_PUBLIC_DECLARATION_CHANGED: t(
      "Проверьте вызовы изменённых публичных объявлений",
      "Check callers of changed public declarations",
    ),
    PYTHON_IMPORTS_CHANGED: t(
      "Изменились импорты Python",
      "Python imports changed",
    ),
    CONCURRENT_CHANGE: "Параллельные изменения тех же файлов",
    PRIOR_NEGATIVE_EVIDENCE: "Ранее проверки завершились ошибкой",
    KNOWN_DEPENDENTS: "Есть связанные файлы",
    SENSITIVE_SUBSYSTEM: "Чувствительная подсистема",
    BUILD_INPUT_CHANGED: "Изменились параметры сборки",
    DOWNSTREAM_TASK: "Есть зависимая задача",
    REVISION_TESTS_FAILED: "Проверки этой версии не прошли",
    INCOMPLETE_CHANGE_EVIDENCE: "Неполные сведения об изменениях",
  };
  const riskLabel = (signal: string) =>
    signal.startsWith("PYTHON_")
      ? (riskNames[signal] ?? signal)
      : t(riskNames[signal] ?? signal, signal);
  const checkLabels: Record<string, string> = {
    revision_tests: t("Проверки версии", "Revision tests"),
    dependents: t("Зависимые задачи", "Downstream tasks"),
    source_dependencies: t("Зависимости кода", "Source dependencies"),
    changed_symbols: t("Изменения объявлений", "Declaration changes"),
    file_ownership: t("Владение файлами", "File ownership"),
    api_compatibility: t("Совместимость API", "API compatibility"),
    test_coverage: t("Покрытие тестами", "Test coverage"),
  };
  const labels: Record<string, string> = {
    UNKNOWN: t("Нет данных", "Unknown"),
    OBSERVED: t("Есть подтверждение", "Observed"),
    STATIC_CALLS: t("Прямые вызовы", "Direct calls"),
    POSSIBLE_BREAK: t("Проверьте аргументы", "Check arguments"),
    IMPORTS_CHANGED: t("Изменились импорты", "Imports changed"),
    NOT_RUN: t("Нет результата", "No result"),
    FAILED: t("Ошибка", "Failed"),
    PASSED: t("Пройдены", "Passed"),
  };
  const rows = (data.risks ?? []).filter((r) =>
    matches(
      r.task_id,
      ...r.signals,
      ...(r.python
        ? ["Python", t("Объявления и импорты", "Declarations and imports")]
        : []),
      ...(r.calls
        ? [t("Проверка аргументов прямых вызовов", "Direct call arguments")]
        : []),
      ...r.signals.map(riskLabel),
    ),
  );
  const extensions = (data.extensions ?? []).filter((r) =>
    matches(r.id, r.agent, r.category, r.kind, r.status),
  );
  return (
    <>
      <Panel title={t("Риски перед ревью", "Review signals")}>
        <p className="lab-caption">
          {t(
            "Подсказки по последним задачам. Независимое ревью обязательно даже при отсутствии сигналов.",
            "Recent task evidence. Independent review is required even if there are no signals.",
          )}
        </p>
        {!rows.length && (
          <Empty>
            {t("Нет подходящих задач на ревью.", "No matching review tasks.")}
          </Empty>
        )}
        {rows.map((r) => (
          <details key={r.task_id} className="lab-record">
            <summary>
              {r.task_id.slice(0, 10)} · {t("Тесты", "Tests")} ·{" "}
              {labels[r.checks.revision_tests] ?? r.checks.revision_tests} ·{" "}
              {r.python && (
                <>
                  Python {r.python.files}/{r.python.visible} ·{" "}
                </>
              )}
              {r.signals.map(riskLabel).join(" · ") ||
                t("Нет сигналов", "No signals")}
            </summary>
            <code className="lab-hash">{r.result_digest ?? "UNKNOWN"}</code>
            {r.python && (
              <div data-review-python="">
                <p className="lab-caption">
                  {r.python.partial
                    ? t(
                        "Частичный анализ Python. Проверьте остальные изменения вручную.",
                        "Partial Python analysis. Review the remaining changes manually.",
                      )
                    : t(
                        "Сравнены видимые файлы Python. Совместимость API требует отдельной проверки.",
                        "Visible Python files compared. API compatibility needs separate verification.",
                      )}
                </p>
                <CenterFields
                  entries={[
                    [
                      t("Объявления", "Declarations"),
                      t(
                        `Добавлено ${r.python.added} · изменено ${r.python.modified} · удалено ${r.python.removed}`,
                        `Added ${r.python.added} · modified ${r.python.modified} · removed ${r.python.removed}`,
                      ),
                    ],
                    [
                      t("Публичные сигнатуры", "Public signatures"),
                      t(
                        `Изменено ${r.python.public_changed} · удалено ${r.python.public_removed}`,
                        `Changed ${r.python.public_changed} · removed ${r.python.public_removed}`,
                      ),
                    ],
                    [
                      t("Цели импорта", "Import targets"),
                      t(
                        `Добавлено ${r.python.imports_added} · удалено ${r.python.imports_removed}`,
                        `Added ${r.python.imports_added} · removed ${r.python.imports_removed}`,
                      ),
                    ],
                  ]}
                />
              </div>
            )}
            {r.calls && (
              <div
                data-review-calls=""
                className={r.calls.conflicts ? "lab-call-conflict" : undefined}
              >
                <strong>
                  {r.calls.conflicts
                    ? t(
                        `Вызовы с несовместимыми аргументами — ${r.calls.conflicts} из ${r.calls.checked}`,
                        `New signature rejects ${r.calls.conflicts} of ${r.calls.checked} calls`,
                      )
                    : t(
                        `Сопоставлено вызовов — ${r.calls.checked}`,
                        `Calls compared — ${r.calls.checked}`,
                      )}
                </strong>
                <p className="lab-caption">
                  {t(
                    `Файлы с вызовами — ${r.calls.callers} из ${r.calls.files} · без вывода — ${r.calls.uncertain}`,
                    `Files with calls — ${r.calls.callers} of ${r.calls.files} · inconclusive calls — ${r.calls.uncertain}`,
                  )}
                </p>
                <p className="lab-caption">
                  {r.calls.partial &&
                    t(
                      "Проверена часть файлов. ",
                      "Only some files were checked. ",
                    )}
                  {t(
                    "Сравнены формы прямых вызовов, которые встречаются в обоих снимках и подходили прежней сигнатуре. Реальное поведение проверяется тестами.",
                    "Only direct call shapes present in both snapshots and accepted by the previous signature were compared. Verify behavior with tests.",
                  )}
                </p>
              </div>
            )}
            <CenterFields
              entries={Object.entries(r.checks).map(([name, value]) => [
                checkLabels[name] ?? name,
                labels[value] ?? value,
              ])}
            />
          </details>
        ))}
      </Panel>
      {extensions.length > 0 && (
        <Panel
          title={t(
            "Проверенные расширения проекта",
            "Reviewed project extensions",
          )}
        >
          {extensions.map((r) => (
            <details className="lab-record" key={r.id + "/" + r.version}>
              <summary>
                {r.id} v{r.version} · {r.kind} · {r.status} · {r.agent}
              </summary>
              <p>
                {r.category} · {r.task}
              </p>
              {r.kind === "evaluation" ? (
                <p>
                  {t("Пробные запуски", "Shadow runs")} · {r.shadow_calls ?? 0}
                  {" · "}
                  {t("Рабочие запуски", "Active runs")} ·{" "}
                  {r.calls - (r.shadow_calls ?? 0)}
                  <br />
                  {t(
                    "Оценено примеров с повторами",
                    "Cases scored including repeats",
                  )}{" "}
                  · {r.cases_scored ?? 0}
                  {" · "}
                  {t("Время в изоляции", "Sandbox time")} ·{" "}
                  {(r.elapsed_ns / 1e6).toFixed(1)} ms
                </p>
              ) : (
                <p>
                  {t("Вызовы с учётом пробных", "Calls including shadow")}{" "}
                  {r.calls} · {t("Время вычислений", "Compute time")}{" "}
                  {(r.elapsed_ns / 1e6).toFixed(3)} ms
                </p>
              )}
              {csrf && (
                <RecipeComparison data={data} candidate={r} csrf={csrf} t={t} />
              )}
            </details>
          ))}
        </Panel>
      )}
    </>
  );
}
function Experience({
  project,
  csrf,
  t,
  query,
}: {
  project: string;
  csrf: string;
  t: T;
  query: string;
}) {
  const [open, setOpen] = useState(false);
  const matches = searchMatcher(query);
  const [cutoff, setCutoff] = useState("");
  const [date, setDate] = useState("");
  const [trail, setTrail] = useState<string[]>([]);
  const [cursor, setCursor] = useState("");
  const endpoint = open
    ? "lab/" +
      encodeURIComponent(project) +
      "/experience" +
      (cursor
        ? "?cursor=" + encodeURIComponent(cursor)
        : cutoff
          ? "?before=" + cutoff
          : "")
    : "";
  function seek(at?: number, position = "") {
    setCutoff(at === undefined ? "" : String(at));
    setTrail([]);
    setCursor(position);
    if (at === undefined) setDate("");
  }
  // The cursor identifies one operator session. Closing history must
  // release its trail and previews, even if a page is still loading.
  function toggle() {
    if (open) seek();
    setOpen(!open);
  }
  const history = useSnapshot<HistoryView>(endpoint, 0, 0, 12_000);
  const staleCursor = !!cursor && history.error === "409";
  const [pin, setPin] = useState<DecisionPin>();
  useEffect(() => {
    if (!open || history.error) setPin(undefined);
  }, [open, history.error]);
  const info =
    open && !history.error && history.data?.project === project
      ? history.data
      : null;
  return (
    <Panel
      title={t("История и опыт проекта", "Project history and experience")}
    >
      <div className="row wrap">
        <button aria-expanded={open} onClick={toggle}>
          {open ? t("Свернуть", "Hide") : t("Показать историю", "Show history")}
        </button>
        {open && (
          <>
            <button
              onClick={() => {
                seek();
                history.refresh();
              }}
            >
              {t("К последним событиям", "Latest events")}
            </button>
            <form
              className="row wrap"
              onSubmit={(event) => {
                event.preventDefault();
                const ms = Date.parse(date);
                if (Number.isFinite(ms) && ms > 0) seek(ms / 1000);
              }}
            >
              <label>
                {t("Местное время", "Local time")}{" "}
                <input
                  type="datetime-local"
                  value={date}
                  step="1"
                  required
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <button type="submit" disabled={!date}>
                {t("На эту дату", "As of date")}
              </button>
            </form>
          </>
        )}
      </div>
      {staleCursor ? (
        <p role="alert" className="center-note">
          {t(
            "Срез недоступен. Вернитесь к последним событиям или выберите дату заново.",
            "This snapshot is unavailable. Return to the latest events or choose a date again.",
          )}
        </p>
      ) : (
        open && (
          <CenterMessage
            t={t}
            pending={!info}
            error={history.error || ""}
            refresh={history.refresh}
          />
        )
      )}
      {info && (
        <>
          <p className="lab-caption">
            {t("Текущая ревизия", "Current revision")} ·{" "}
            {info.current_revision?.slice(0, 12) ?? "UNKNOWN"}
            {info.limited &&
              t(" · Показана часть истории", " · Partial history")}
          </p>
          <div className="row wrap lab-caption">
            <span>
              {t("Срез", "As of")} · {dateTime(info.before)}
            </span>
            <span>
              {t("Версия профиля", "Profile version")} ·{" "}
              {info.profile_version || "—"}
            </span>
            <span title={info.observed_head?.revision}>
              {t("Последнее наблюдение Git", "Last Git observation")} ·{" "}
              {info.observed_head
                ? info.observed_head.revision.slice(0, 12) +
                  " · " +
                  dateTime(info.observed_head.at)
                : t("нет данных", "unknown")}
            </span>
          </div>
          <LabReplay
            project={project}
            csrf={csrf}
            key={endpoint + query + info.before}
            t={t}
            query={query}
            rows={info.timeline}
            older={
              info.next_cursor && info.page_cursor
                ? () => {
                    setTrail((previous) => [
                      ...previous.slice(-63),
                      info.page_cursor!,
                    ]);
                    setCursor(info.next_cursor!);
                  }
                : undefined
            }
            newer={
              trail.length
                ? () => {
                    setCursor(trail[trail.length - 1]);
                    setTrail((previous) => previous.slice(0, -1));
                  }
                : undefined
            }
            atEvent={(stamp, position) => {
              setDate("");
              seek(stamp, position);
            }}
          />
          <DecisionHistory
            key={project + endpoint + info.before}
            project={project}
            docs={info.decisions ?? []}
            pin={pin}
            onPin={setPin}
            query={query}
            t={t}
          />
          <h3>{t("Сохранившиеся свидетельства", "Retained evidence")}</h3>
          <p className="lab-caption">
            {t(
              "Доступность записей и их актуальность проверяются сейчас. Журнал событий ограничен выбранной датой.",
              "Availability and freshness are checked now. The event log ends at the selected time.",
            )}
          </p>
          {info.entries
            .filter((v) =>
              matches(v.type, v.status, v.source, v.revision ?? ""),
            )
            .map((v) => (
              <article className="lab-record" key={v.id}>
                <div className="row wrap">
                  <strong>
                    {v.type} · {v.status}
                  </strong>
                  <Badge s={v.freshness} />
                </div>
                <small>
                  {v.source} · {dateTime(v.at)} ·{" "}
                  {v.revision?.slice(0, 12) ?? "UNKNOWN"}
                </small>
              </article>
            ))}
          {!info.entries.length && (
            <Empty>
              {t("Подходящих записей пока нет.", "No matching records yet.")}
            </Empty>
          )}
        </>
      )}
    </Panel>
  );
}

export default function ModelLab({
  starts,
  project,
  projects,
  choose,
  events,
  monitor,
  query,
  csrf,
  efficiency,
  t,
}: Props) {
  const selected = projects.find(
    (entry) => entry.id === project && !entry.archived,
  );
  const endpoint = selected ? "lab/" + encodeURIComponent(project) : "";
  const event = events.find(
    (entry) =>
      (entry.project_id === project || !entry.project_id) &&
      (entry.event_type.startsWith("LAB_") ||
        (efficiency &&
          /^(TASK_|REVIEW_|INTEGRATION_|TURN_COMPLETED)/.test(
            entry.event_type,
          ))),
  )?.event_id;
  // Only servers advertising this capability get the extra requests.
  // Keep the capability during a denial so the next successful read
  // triggers a fresh full report before showing any project data.
  const [live, setLive] = useState(false);
  const feed = useSnapshot<NodeFeed>(
    endpoint && !efficiency && live ? endpoint + "/nodes" : "",
    0,
    2_000,
    1_800,
  );
  const denied = ["401", "403", "409"].includes(feed.error ?? "");
  const snapshot = useSnapshot<LabSnapshot>(
    denied ? "" : endpoint,
    event,
    efficiency ? 30_000 : 12_000,
  );
  const data = asSnapshot(snapshot.data, project);
  useEffect(() => {
    if (data) setLive(data.reservation_feed === 1);
  }, [data]);
  const legacy = data?.reservation_feed === undefined;
  function refresh() {
    snapshot.refresh();
    if (!efficiency) feed.refresh();
  }
  const periods =
    efficiency && csrf && !snapshot.error ? (
      <LabPeriods
        key={selected?.id || ""}
        project={selected?.id || ""}
        projects={projects}
        csrf={csrf}
        query={query}
        t={t}
      />
    ) : null;
  if (!selected)
    return (
      <div className="lab-root">
        {periods}
        <Panel title={t("Выберите проект", "Choose a project")}>
          <Picker
            t={t}
            label={t("Проект лаборатории", "Lab project")}
            value=""
            onChange={choose}
            options={projects
              .filter((entry) => !entry.archived)
              .map((entry) => ({
                value: entry.id,
                label: entry.name,
                detail: entry.id,
              }))}
          />
        </Panel>
      </div>
    );
  return (
    <div className="lab-root">
      <div className="row wrap lab-summary">
        <strong>{selected.name}</strong>
        <button
          type="button"
          onClick={refresh}
          aria-label={t("Обновить лабораторию", "Refresh lab")}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <CenterMessage
        pending={!data}
        error={
          denied
            ? feed.error
            : snapshot.error || (snapshot.data && !data ? "UNSUPPORTED" : "")
        }
        refresh={refresh}
        t={t}
      />
      {!efficiency && data?.strata_pair === 1 && csrf && !snapshot.error && (
        <StrataPair
          key={project}
          project={project}
          history={data.strata_series}
          csrf={csrf}
          t={t}
        />
      )}
      {data &&
        (efficiency ? (
          <>
            {!snapshot.error && (
              <ProjectCards plugins={data.plugins} query={query} t={t} />
            )}
            {periods}
            <WorkloadCosts rows={data.efficiency} t={t} query={query} />
            {data.workflows && (
              <WorkflowCosts rows={data.workflows} t={t} query={query} />
            )}
            {!snapshot.error && data.skill_evidence && (
              <SkillEvidence data={data.skill_evidence} t={t} query={query} />
            )}
            {data.rag_costs && (
              <RagLifecycle costs={data.rag_costs} t={t} query={query} />
            )}
            {!snapshot.error && data.strata_costs?.version === 1 && (
              <StrataCosts costs={data.strata_costs} t={t} query={query} />
            )}
            {!snapshot.error && data.training_costs && (
              <TrainingCosts
                costs={data.training_costs}
                jobs={data.jobs}
                paired={data.paired ?? []}
                query={query}
                t={t}
              />
            )}
            <Efficiency rows={data.efficiency} t={t} query={query} />
            <Findings data={data} t={t} query={query} />
            <ReviewSignals
              data={data}
              t={t}
              query={query}
              csrf={snapshot.error ? "" : csrf}
            />
            {csrf && !snapshot.error && (
              <Experience
                csrf={csrf}
                key={project}
                project={project}
                t={t}
                query={query}
              />
            )}
            <RagUsage data={monitor} project={project} t={t} />
          </>
        ) : (
          <LabContents
            starts={starts}
            nodes={
              legacy && !snapshot.error
                ? data.nodes
                : feed.error || data.reservation_feed !== 1
                  ? []
                  : liveNodes(data.nodes, feed.data, project)
            }
            data={data}
            disabled={!!snapshot.error}
            endpoint={endpoint}
            csrf={csrf}
            refresh={refresh}
            query={query}
            t={t}
          />
        ))}
    </div>
  );
}

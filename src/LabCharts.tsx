import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { T } from "./api";
import type { Epoch } from "./labModel";

export default function LabCharts({ history, t }: { history: Epoch[]; t: T }) {
  const values = history.filter((row) => Number.isInteger(row.epoch));
  const training = t("Потери обучения", "Training loss");
  const validation = t("Потери валидации", "Validation loss");
  const memory = t("Пиковая RAM, MiB", "Peak RAM, MiB");
  return values.length ? (
    <div className="lab-charts">
      <figure aria-label={t("Потери за эпоху", "Loss per epoch")}>
        <figcaption>{t("Потери за эпоху", "Loss per epoch")}</figcaption>
        <ResponsiveContainer width="100%" height={185}>
          <LineChart data={values} accessibilityLayer>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" />
            <XAxis dataKey="epoch" tick={{ fill: "var(--muted)" }} />
            <YAxis width={47} tick={{ fill: "var(--muted)" }} />
            <Tooltip
              contentStyle={{
                background: "var(--panel)",
                color: "var(--fg)",
                borderColor: "var(--line)",
              }}
            />
            <Legend />
            <Line
              dataKey="loss"
              name={training}
              stroke="var(--accent)"
              isAnimationActive={false}
            />
            <Line
              dataKey="validation_loss"
              name={validation}
              stroke="var(--blue)"
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </figure>
      {values.some((row) => Number.isFinite(row.ram_mb)) && (
        <figure aria-label={memory}>
          <figcaption>{memory}</figcaption>
          <ResponsiveContainer width="100%" height={185}>
            <LineChart data={values} accessibilityLayer>
              <CartesianGrid stroke="var(--line)" strokeDasharray="3 4" />
              <XAxis dataKey="epoch" tick={{ fill: "var(--muted)" }} />
              <YAxis width={47} tick={{ fill: "var(--muted)" }} />
              <Tooltip
                contentStyle={{
                  background: "var(--panel)",
                  color: "var(--fg)",
                  borderColor: "var(--line)",
                }}
              />
              <Line
                dataKey="ram_mb"
                name={memory}
                stroke="var(--gold)"
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </figure>
      )}
    </div>
  ) : null;
}

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
import type { TrendPoint } from "@si/contracts/api";
import { useT } from "@/i18n";
import { intlLocale } from "@si/twin-core/i18n";

// Recessive chart chrome on the dark surface.
const AXIS = { stroke: "#5d6b82", fontSize: 11, tickLine: false, axisLine: false } as const;
const GRID = "#222e43";
const PRIMARY = "#4f7cff";
const NEUTRAL_BAR = "#5d7ba8";

function ChartTooltip({ active, payload, label, extra }: TooltipProps<number, string> & { extra?: (label: string) => string | null }) {
  if (!active || !payload?.length) return null;
  const sub = extra?.(String(label));
  return (
    <div className="rounded-md border border-border-strong bg-surface-3 px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-foreground">{label}</p>
      {payload.map((p) => (
        <p key={p.name} className="text-muted">
          {p.name}: <span className="tabular-nums text-foreground">{p.value}</span>
        </p>
      ))}
      {sub && <p className="text-muted">{sub}</p>}
    </div>
  );
}

function monthLabel(period: string) {
  const [y, m] = period.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(intlLocale(), { month: "short", year: "2-digit" });
}

/** Single series (inspections per month); defect count is shown in the tooltip only. */
export function InspectionTrendChart({ data }: { data: TrendPoint[] }) {
  const t = useT();
  const rows = data.map((d) => ({ ...d, label: monthLabel(d.period) }));
  const defectsBy = Object.fromEntries(rows.map((r) => [r.label, r.defects]));
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={rows} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" {...AXIS} interval="preserveStartEnd" />
        <YAxis {...AXIS} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: "rgb(255 255 255 / 0.04)" }}
          content={<ChartTooltip extra={(l) => t("dashboard.charts.defectRecords", { n: defectsBy[l] ?? 0 })} />}
        />
        <Bar dataKey="inspections" name={t("dashboard.charts.inspections")} fill={PRIMARY} radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export interface CategoryDatum {
  key: string;
  label: string;
  value: number;
  color?: string;
}

/**
 * Horizontal bars with the category name on the axis and the value at the bar end,
 * so identity never depends on colour alone (severity colours are not CVD-distinct).
 */
export function HorizontalBars({ data, onSelect }: { data: CategoryDatum[]; onSelect?: (key: string) => void }) {
  const t = useT();
  const height = Math.max(120, data.length * 34 + 16);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, left: 0, bottom: 4 }} barCategoryGap={6}>
        <XAxis type="number" hide allowDecimals={false} />
        <YAxis type="category" dataKey="label" {...AXIS} width={150} tick={{ fill: "#8b98ad", fontSize: 12 }} />
        <Tooltip cursor={{ fill: "rgb(255 255 255 / 0.04)" }} content={<ChartTooltip />} />
        <Bar
          dataKey="value"
          name={t("dashboard.charts.count")}
          radius={[0, 4, 4, 0]}
          maxBarSize={18}
          onClick={(d: CategoryDatum) => onSelect?.(d.key)}
          style={onSelect ? { cursor: "pointer" } : undefined}
        >
          {data.map((d) => (
            <Cell key={d.key} fill={d.color ?? NEUTRAL_BAR} />
          ))}
          <LabelList dataKey="value" position="right" fill="#e6ebf2" fontSize={12} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

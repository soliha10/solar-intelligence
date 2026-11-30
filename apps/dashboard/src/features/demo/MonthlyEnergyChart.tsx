import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { intlLocale } from "@si/twin-core/i18n";
import type { MonthEnergy } from "./api";

const AXIS = { stroke: "#5d6b82", fontSize: 11, tickLine: false, axisLine: false } as const;

function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(y, mo - 1, 1).toLocaleDateString(intlLocale(), { month: "short" }).replace(".", "");
}

/** 12 months: generation (bars, GWh) and losses by cause (lines, MWh). DEMO DATA. */
export function MonthlyEnergyChart({ data }: { data: MonthEnergy[] }) {
  const t = useT();
  const generation = t("demo.chart.generation");
  const rows = data.map((m) => ({
    month: monthLabel(m.month) + (m.days < 28 ? "*" : ""),
    energy: m.energy_kwh / 1e6,
    soiling: m.loss_soiling / 1e3,
    defects: m.loss_defects / 1e3,
    downtime: m.loss_downtime / 1e3,
  }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -10 }}>
          <CartesianGrid stroke="#222e43" vertical={false} />
          <XAxis dataKey="month" {...AXIS} />
          <YAxis yAxisId="e" {...AXIS} width={40} />
          <YAxis yAxisId="l" orientation="right" {...AXIS} width={44} />
          <Tooltip
            contentStyle={{ background: "#1b2639", border: "1px solid #2e3c55", fontSize: 12 }}
            formatter={(v: number, name: string) => (name === generation ? `${formatNumber(v, 2)} ${t("demo.unit.gwh")}` : `${formatNumber(v, 0)} ${t("demo.unit.mwh")}`)}
          />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar yAxisId="e" dataKey="energy" name={generation} fill="#3b6cf6" radius={[3, 3, 0, 0]} animationDuration={900} />
          <Line yAxisId="l" dataKey="soiling" name={t("demo.chart.lossSoiling")} stroke="#eab308" dot={false} strokeWidth={2} animationDuration={1200} />
          <Line yAxisId="l" dataKey="defects" name={t("demo.chart.lossDefects")} stroke="#f97316" dot={false} strokeWidth={2} animationDuration={1200} />
          <Line yAxisId="l" dataKey="downtime" name={t("demo.chart.lossDowntime")} stroke="#ef4444" dot={false} strokeWidth={2} animationDuration={1200} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

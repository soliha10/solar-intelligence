import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DemoBadge } from "@/components/common/badges";
import { Skeleton } from "@/components/ui/primitives";
import { useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { analyticsApi, type ScadaRow, type ScadaSeries } from "./api";

const AXIS = { stroke: "#5d6b82", fontSize: 11, tickLine: false, axisLine: false } as const;
const START = 24; // 06:00
const END = 80; // 20:00
export const ANOMALY_PCT = 8;

/** Drop of one inverter against the mean of its (same-size) neighbours, %. */
export function inverterDrop(row: ScadaRow, inverter: string, inverters: string[]): number | null {
  const others = inverters.filter((i) => i !== inverter);
  const ref = others.reduce((s, i) => s + Number(row[i]), 0) / Math.max(1, others.length);
  if (ref < 200) return null; // too little sun to judge
  return (1 - Number(row[inverter]) / ref) * 100;
}

function worstInverter(series: ScadaSeries, row: ScadaRow) {
  let best: { inverter: string; drop: number } | null = null;
  for (const inv of series.inverters) {
    const d = inverterDrop(row, inv, series.inverters);
    if (d != null && (!best || d > best.drop)) best = { inverter: inv, drop: d };
  }
  return best;
}

/**
 * Live SCADA stream for one plant: the demo day plays at an accelerated clock (1 s = 37,5 min).
 * Pass `index` to drive the clock from outside (the 2-minute demo scenario).
 */
export function ScadaStream({ plantId, index: controlled, compact = false }: { plantId: number; index?: number; compact?: boolean }) {
  const t = useT();
  const q = useQuery({ queryKey: ["scada", plantId], queryFn: () => analyticsApi.scada(plantId), staleTime: Infinity });
  const [own, setOwn] = useState(START + 4);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (controlled !== undefined || !playing) return;
    const id = setInterval(() => setOwn((i) => (i >= END ? START : i + 1)), 400);
    return () => clearInterval(id);
  }, [controlled, playing]);
  const index = Math.max(START, Math.min(END, controlled ?? own));

  const series = q.data;
  const focus = series?.demo_fault?.inverter ?? series?.inverters[0];
  const data = useMemo(() => {
    if (!series || !focus) return [];
    const n = series.inverters.length;
    return series.rows.slice(START, END + 1).map((r, k) => {
      const shown = START + k <= index;
      return {
        time: r.time,
        actual: shown ? r.actual_kw / 1000 : null,
        expected: r.expected_kw / 1000,
        inv: shown ? Number(r[focus]) / 1000 : null,
        invExpected: r.expected_kw / n / 1000,
      };
    });
  }, [series, focus, index]);

  if (q.isLoading || !series || !focus) return <Skeleton className={compact ? "h-32 w-full" : "h-64 w-full"} />;
  const row = series.rows[index];
  const worst = worstInverter(series, row);
  const alarm = worst && worst.drop >= ANOMALY_PCT ? worst : null;
  const firstAlarm = series.rows.slice(START, index + 1).find((r) => (worstInverter(series, r)?.drop ?? 0) >= ANOMALY_PCT);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="font-mono text-base font-semibold tabular-nums text-foreground">{row.time}</span>
        <span className="text-muted">
          {t("demo.scada.plant")} <b className="tabular-nums text-foreground">{formatNumber(row.actual_kw / 1000, 1)} {t("demo.unit.mw")}</b> {t("demo.scada.of", { v: formatNumber(row.expected_kw / 1000, 1) })}
        </span>
        <span className="text-muted">
          GHI <b className="tabular-nums text-foreground">{row.ghi}</b> {t("demo.unit.wm2")} · {formatNumber(row.t_amb, 1)} °C
        </span>
        {alarm ? (
          <span className="scada-alarm inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 font-semibold text-warning">
            <AlertTriangle className="h-3.5 w-3.5" /> {alarm.inverter}: -{formatNumber(alarm.drop, 1)} % · {t("demo.scada.anomaly")}
          </span>
        ) : (
          <span className="text-subtle">{t("demo.scada.allOk")}</span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {!compact && <DemoBadge label={t("demo.badge.label")} tooltip={t("demo.scada.badgeTooltip")} />}
          {controlled === undefined && (
            <button className="cursor-pointer rounded p-1 text-muted hover:bg-surface-3" onClick={() => setPlaying(!playing)} aria-label={playing ? t("demo.scada.pause") : t("demo.scada.play")}>
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
          )}
        </span>
      </div>
      <div className={compact ? "h-32" : "h-60"}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
            <defs>
              <linearGradient id="scada-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f7cff" stopOpacity={0.45} />
                <stop offset="100%" stopColor="#4f7cff" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#222e43" vertical={false} />
            <XAxis dataKey="time" {...AXIS} interval={compact ? 11 : 7} />
            <YAxis yAxisId="plant" {...AXIS} width={44} unit="" />
            <YAxis yAxisId="inv" orientation="right" {...AXIS} width={compact ? 0 : 36} hide={compact} />
            {!compact && (
              <Tooltip
                contentStyle={{ background: "#1b2639", border: "1px solid #2e3c55", fontSize: 12 }}
                formatter={(v: number) => `${formatNumber(v, 2)} ${t("demo.unit.mw")}`}
              />
            )}
            <Area yAxisId="plant" type="monotone" dataKey="actual" name={t("demo.scada.plantActual")} stroke="#4f7cff" fill="url(#scada-fill)" strokeWidth={2} isAnimationActive={false} connectNulls={false} />
            <Line yAxisId="plant" type="monotone" dataKey="expected" name={t("demo.scada.plantExpected")} stroke="#8b98ad" strokeDasharray="4 4" dot={false} strokeWidth={1} isAnimationActive={false} />
            <Line yAxisId="inv" type="monotone" dataKey="inv" name={t("demo.scada.actual", { name: focus })} stroke="#ff9f43" dot={false} strokeWidth={2} isAnimationActive={false} />
            <Line yAxisId="inv" type="monotone" dataKey="invExpected" name={t("demo.scada.expected", { name: focus })} stroke="#ff9f43" strokeOpacity={0.35} strokeDasharray="3 3" dot={false} strokeWidth={1} isAnimationActive={false} />
            {firstAlarm && <ReferenceLine yAxisId="plant" x={firstAlarm.time} stroke="#f59e0b" strokeDasharray="2 2" label={{ value: t("demo.scada.anomaly"), fill: "#f59e0b", fontSize: 10, position: "insideTopRight" }} />}
            <ReferenceLine yAxisId="plant" x={row.time} stroke="#e6ebf2" strokeOpacity={0.35} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {!compact && (
        <p className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-subtle">
          <span><span className="mr-1 inline-block h-2 w-3 rounded-sm bg-[#4f7cff]" />{t("demo.scada.legendPlant")}</span>
          <span><span className="mr-1 inline-block h-0.5 w-3 bg-[#ff9f43] align-middle" />{t("demo.scada.legendInv", { name: focus })}</span>
          <span>{t("demo.scada.legendDashed")}</span>
        </p>
      )}
    </div>
  );
}

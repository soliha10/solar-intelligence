import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/common/states";
import { Card, CardBody, CardHeader, Skeleton } from "@/components/ui/primitives";
import { useT } from "@/i18n";
import { formatDate, formatNumber } from "@/utils/format";
import { analyticsApi } from "./api";
import { formatEnergy, formatPct, formatSum } from "./format";
import { MonthlyEnergyChart } from "./MonthlyEnergyChart";
import { ScadaStream } from "./ScadaStream";

/** Plant energy tab: live SCADA, KPIs, 12 months, cleanings (Smart Cleaning) and inverter outages. DEMO DATA. */
export function PlantEnergyTab({ plantId }: { plantId: number }) {
  const t = useT();
  const q = useQuery({ queryKey: ["plants", "energy", plantId], queryFn: () => analyticsApi.plant(plantId), retry: false });
  if (q.isLoading) return <Skeleton className="h-96 w-full" />;
  if (!q.data) return <Card><EmptyState title={t("demo.plant.noData")} description={t("demo.plant.noDataHint")} /></Card>;
  const { summary: s, monthly, cleanings, outages } = q.data;
  const l = s.last_30d.losses;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          [t("demo.plant.today"), formatEnergy(s.today.energy_kwh), t("demo.plant.expected", { v: formatEnergy(s.today.expected_kwh) })],
          [t("demo.kpi.pr"), formatPct(s.last_30d.pr), t("demo.plant.availability", { v: formatPct(s.last_30d.availability, 2) })],
          [t("demo.kpi.losses"), formatSum(l.total_sum), t("demo.plant.lossesHint", { total: formatEnergy(l.total_kwh), soiling: formatEnergy(l.kwh.soiling, 0) })],
          [t("demo.plant.soiling"), `${formatNumber(s.soiling_pct, 1)} %`, s.last_cleaning ? t("demo.plant.cleaning", { date: formatDate(s.last_cleaning.date) }) : "-"],
        ].map(([k, v, h]) => (
          <div key={k} className="kpi-card rounded-lg border border-border bg-surface p-4">
            <p className="text-xs text-muted">{k}</p>
            <p className="mt-1.5 text-xl font-semibold tabular-nums">{v}</p>
            <p className="text-xs text-subtle">{h}</p>
          </div>
        ))}
      </div>
      <Card>
        <CardHeader title={t("demo.plant.scadaTitle")} description={t("demo.plant.scadaDesc", { blocks: s.blocks.join(", "), inverters: s.inverters.length, tmin: s.meteo.t_min, tmax: s.meteo.t_max, wind: s.meteo.wind_ms })} />
        <CardBody><ScadaStream plantId={plantId} /></CardBody>
      </Card>
      <Card>
        <CardHeader title={t("demo.monthly.title")} />
        <CardBody><MonthlyEnergyChart data={monthly} /></CardBody>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("demo.plant.cleaningsTitle")} description={t("demo.plant.cleaningsDesc")} />
          <ul className="max-h-64 divide-y divide-border overflow-y-auto">
            {[...cleanings].reverse().map((c) => (
              <li key={c.date} className="flex justify-between px-4 py-2 text-sm">
                <span>{formatDate(c.date)} · {c.reason === "SMART_CLEANING" ? "Smart Cleaning" : t("demo.plant.scheduled")}</span>
                <span className="text-muted">{t("demo.plant.lossBefore", { v: formatNumber(c.soiling_before_pct, 1) })}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title={t("demo.plant.outagesTitle")} />
          {outages.length === 0 ? <EmptyState title={t("demo.plant.noOutages")} className="py-8" /> : (
            <ul className="max-h-64 divide-y divide-border overflow-y-auto">
              {[...outages].reverse().map((o) => (
                <li key={o.date + o.inverter} className="flex justify-between px-4 py-2 text-sm">
                  <span>{formatDate(o.date)} · {o.inverter}</span>
                  <span className="text-muted">{o.from} - {o.to}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Card, CardBody, CardHeader, Skeleton } from "@/components/ui/primitives";
import { usePlants } from "@/hooks/queries";
import { useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { cn } from "@/utils/cn";
import { analyticsApi } from "./api";
import { EnergyKpis } from "./EnergyKpis";
import { formatEnergy, formatPct } from "./format";
import { liveBus } from "./liveBus";
import { MonthlyEnergyChart } from "./MonthlyEnergyChart";
import { PortfolioMap } from "./PortfolioMap";
import { ScadaStream } from "./ScadaStream";
import { useCountUp } from "./useCountUp";

export function CountNumber({ value, digits = 0 }: { value: number; digits?: number }) {
  return <>{formatNumber(useCountUp(value), digits)}</>;
}

/** Energy KPIs, pulsing GIS map, live SCADA stream and 12-month generation (DEMO DATA). */
export function PortfolioSection() {
  const t = useT();
  const q = useQuery({ queryKey: ["dashboard", "portfolio"], queryFn: analyticsApi.portfolio, staleTime: 60_000, retry: false });
  const plantsList = usePlants({ page_size: 100, sort: "name" });
  const [selected, setSelected] = useState<number | null>(null);
  const [fresh, setFresh] = useState<Record<number, number>>({});
  // A plant pulses orange for a minute after a new defect arrives on the live event channel.
  useEffect(
    () =>
      liveBus.subscribe((e, id) => {
        if (e.type !== "defect.created" && e.type !== "scada.anomaly") return;
        setFresh((f) => ({ ...f, [id]: (f[id] ?? 0) + 1 }));
        setTimeout(() => setFresh((f) => ({ ...f, [id]: Math.max(0, (f[id] ?? 1) - 1) })), 60_000);
      }),
    [],
  );
  if (q.isError) return null; // no fixtures: the record-based dashboard below still works
  const data = q.data;
  const plantId = selected ?? data?.plants[0]?.plant_id ?? null;
  const alerts = Object.fromEntries((plantsList.data?.items ?? []).map((p) => [p.id, p.open_defects]));

  return (
    <div className="mb-6 space-y-5">
      <EnergyKpis data={data} />
      <div className="grid gap-5 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader title={t("demo.portfolio.mapTitle")} description={t("demo.portfolio.mapDesc")} />
          <div className="relative h-56 overflow-hidden">{data ? <PortfolioMap plants={data.plants} alerts={fresh} /> : <Skeleton className="h-full w-full" />}</div>
          <ul className="divide-y divide-border border-t border-border">
            {(data?.plants ?? []).map((p) => (
              <li key={p.plant_id}>
                <button
                  className={cn("grid w-full cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-3 px-4 py-2 text-left text-xs hover:bg-surface-2", p.plant_id === plantId && "bg-surface-2")}
                  onClick={() => setSelected(p.plant_id)}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{p.name}</span>
                    <span className="text-subtle">{t("demo.portfolio.plantLine", { mw: p.capacity_mw, t: p.meteo.t_max, dust: formatNumber(p.meteo.dust_index * 100) })}</span>
                  </span>
                  <span className="text-right tabular-nums text-muted">{formatEnergy(p.today.energy_kwh)}<br />PR {formatPct(p.last_30d.pr)}</span>
                  <span className={cn("rounded px-1.5 py-0.5 tabular-nums", (alerts[p.plant_id] ?? 0) > 0 ? "bg-danger-soft text-red-400" : "bg-success-soft text-green-400")}>
                    {alerts[p.plant_id] ?? 0}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="xl:col-span-3">
          <CardHeader
            title={t("demo.portfolio.scadaTitle")}
            description={plantId ? t("demo.portfolio.scadaDesc", { name: data?.plants.find((p) => p.plant_id === plantId)?.name ?? "" }) : undefined}
            action={plantId ? <Link className="text-xs text-primary hover:underline" to={`/plants/${plantId}`}>{t("demo.portfolio.more")}</Link> : undefined}
          />
          <CardBody>{plantId ? <ScadaStream key={plantId} plantId={plantId} /> : <Skeleton className="h-64 w-full" />}</CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader title={t("demo.monthly.title")} description={data ? t("demo.portfolio.monthlyDesc", { start: data.period.start, end: data.period.end }) : undefined} />
        <CardBody>{data ? <MonthlyEnergyChart data={data.monthly} /> : <Skeleton className="h-64 w-full" />}</CardBody>
      </Card>
    </div>
  );
}

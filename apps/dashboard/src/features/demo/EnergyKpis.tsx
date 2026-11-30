import { Activity, Gauge, SunMedium, TrendingDown, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { DemoBadge } from "@/components/common/badges";
import { Skeleton } from "@/components/ui/primitives";
import { useT } from "@/i18n";
import { OUTCOME_TONE, type OutcomeTone } from "@/components/common/tone";
import { cn } from "@/utils/cn";
import { intlLocale } from "@si/twin-core/i18n";
import type { Portfolio } from "./api";
import { formatEnergy, formatPct, formatSum } from "./format";
import { useCountUp } from "./useCountUp";

function Kpi({ label, value, hint, icon, tone = "default" }: { label: string; value: ReactNode; hint?: ReactNode; icon: ReactNode; tone?: OutcomeTone }) {
  const c = OUTCOME_TONE[tone];
  return (
    <div className={cn("kpi-card rounded-lg border p-4", c.card)} data-tone={tone}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">{label}</span>
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-md [&_svg]:h-4 [&_svg]:w-4", c.icon)}>{icon}</span>
      </div>
      <p className={cn("mt-2 text-2xl font-semibold tabular-nums tracking-tight", c.value)}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-subtle">{hint}</p>}
    </div>
  );
}

/** Portfolio energy KPIs with count-up animation (DEMO DATA from services/mock). */
export function EnergyKpis({ data }: { data: Portfolio | undefined }) {
  const tr = useT();
  const t = data?.totals;
  const today = useCountUp(t?.energy_today_kwh);
  const month = useCountUp(t?.energy_30d_kwh);
  const pr = useCountUp(t?.pr_30d ?? undefined);
  const avail = useCountUp(t?.availability_30d ?? undefined);
  const loss = useCountUp(t?.losses_30d.total_sum);
  if (!t) return <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)}</div>;
  const l = t.losses_30d.kwh;
  return (
    <section aria-label={tr("demo.kpi.aria")}>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="text-sm font-semibold">{tr("demo.kpi.title")}</h2>
        <DemoBadge label={tr("demo.badge.label")} tooltip={tr("demo.kpi.badgeTooltip")} />
        <span className="text-xs text-subtle">{tr("demo.kpi.demoDay", { date: new Date(data.period.demo_day).toLocaleDateString(intlLocale()) })}</span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label={tr("demo.kpi.today")} value={formatEnergy(today)} icon={<SunMedium />} hint={tr("demo.kpi.todayHint", { plants: t.plants, mw: t.capacity_mw })} />
        <Kpi label={tr("demo.kpi.month")} value={formatEnergy(month)} icon={<Zap />} hint={tr("demo.kpi.monthHint", { v: formatEnergy(t.energy_year_kwh) })} />
        <Kpi label={tr("demo.kpi.pr")} value={formatPct(pr)} icon={<Gauge />} hint={tr("demo.kpi.prHint")} />
        <Kpi label={tr("demo.kpi.availability")} value={formatPct(avail, 2)} icon={<Activity />} hint={tr("demo.kpi.availabilityHint")} />
        <Kpi
          label={tr("demo.kpi.losses")}
          value={formatSum(loss)}
          icon={<TrendingDown />}
          tone="danger"
          hint={tr("demo.kpi.lossesHint", { soiling: formatEnergy(l.soiling, 0), defects: formatEnergy(l.defects, 0), downtime: formatEnergy(l.downtime, 0) })}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-subtle">{tr("demo.kpi.tariffNote", { tariff: data.tariff_sum_per_kwh })}</p>
    </section>
  );
}

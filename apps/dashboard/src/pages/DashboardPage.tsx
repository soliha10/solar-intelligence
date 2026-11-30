import { AlertOctagon, Bug, ClipboardList, Grid3x3, Plane, ScanSearch, SunMedium, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  DemoBadge,
  InspectionStatusBadge,
  PlantStatusBadge,
  SeverityBadge,
  SourceBadge,
} from "@/components/common/badges";
import { PageHeader, StatTile } from "@/components/common/layout-parts";
import { countTone } from "@/components/common/tone";
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, Skeleton } from "@/components/ui/primitives";
import { HorizontalBars, InspectionTrendChart } from "@/features/dashboard/charts";
import { CountNumber, PortfolioSection } from "@/features/demo/PortfolioSection";
import {
  useActivity,
  useDashboardOverview,
  useDashboardTrends,
  useDefects,
  useDefectStatistics,
  useInspections,
  usePlants,
} from "@/hooks/queries";
import type { Activity, DefectType, TaskStatus } from "@si/contracts/api";
import { formatDate, formatNumber, formatRelative } from "@/utils/format";
import {
  DEFECT_TYPE_LABEL,
  INSPECTION_TYPE_LABEL,
  SEVERITIES,
  SEVERITY_COLOR,
  SEVERITY_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
} from "@si/twin-core/utils/labels";
import { t } from "@/i18n";

function ChartCard({ title, description, children, loading, empty }: { title: string; description?: string; children: ReactNode; loading: boolean; empty: boolean }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>
        {loading ? <Skeleton className="h-44 w-full" /> : empty ? <EmptyState title={t("page.dashboard.noData")} className="py-8" /> : children}
      </CardBody>
    </Card>
  );
}

function activityText(a: Activity): string {
  const status = (a.details?.status ?? null) as { to?: TaskStatus } | null;
  if (status?.to) return t("page.dashboard.activity.status", { id: a.entity_id, status: TASK_STATUS_LABEL[status.to] });
  if (a.action === "created") return t("page.dashboard.activity.created", { id: a.entity_id });
  if (a.action === "updated") return t("page.dashboard.activity.updated", { id: a.entity_id });
  return t("page.dashboard.activity.other", { action: a.action.replaceAll("_", " "), id: a.entity_id });
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const overview = useDashboardOverview();
  const trends = useDashboardTrends(12);
  const stats = useDefectStatistics();
  const recentInspections = useInspections({ page_size: 5, sort: "-inspection_date" });
  const criticalDefects = useDefects({ severity: "CRITICAL", page_size: 5, sort: "-created_at" });
  const activity = useActivity({ entity_type: "MAINTENANCE_TASK", limit: 6 });
  const plants = usePlants({ page_size: 6, sort: "-open_defects" });

  const o = overview.data;
  const severityData = SEVERITIES.map((s) => ({
    key: s,
    label: SEVERITY_LABEL[s],
    value: stats.data?.by_severity[s] ?? 0,
    color: SEVERITY_COLOR[s],
  }));
  const categoryData = Object.entries(stats.data?.by_category ?? {})
    .map(([k, v]) => ({ key: k, label: DEFECT_TYPE_LABEL[k as DefectType], value: v ?? 0 }))
    .sort((a, b) => b.value - a.value);
  const taskData = TASK_STATUSES.map((s) => ({ key: s, label: TASK_STATUS_LABEL[s], value: stats.data?.tasks_by_status[s] ?? 0 }));

  return (
    <>
      <PageHeader
        title={t("page.dashboard.title")}
        description={t("page.dashboard.description")}
      />

      <PortfolioSection />

      {overview.error ? (
        <Card>
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        </Card>
      ) : (
        <>
          {o?.contains_demo_data && (
            <DemoNotice className="mb-5">
              <span className="font-semibold text-amber-300">{t("page.dashboard.sim.title")}</span> {t("page.dashboard.sim.body")}
            </DemoNotice>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {!o ? (
              Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
            ) : (
              <>
                <StatTile label={t("page.common.plant")} value={<CountNumber value={o.total_plants} />} icon={<SunMedium />} hint={t("page.dashboard.stat.installed", { n: formatNumber(o.total_capacity_mw, 1) })} />
                <StatTile label={t("page.dashboard.stat.twinPanels")} value={<CountNumber value={o.total_panels} />} icon={<Grid3x3 />} hint={t("page.dashboard.stat.inspected", { n: formatNumber(o.inspected_panels) })} />
                <StatTile label={t("page.dashboard.stat.activeMissions")} value={<CountNumber value={o.active_missions} />} icon={<Plane />} hint={t("page.dashboard.stat.totalMissions", { n: formatNumber(o.total_missions) })} />
                <StatTile label={t("page.dashboard.stat.inspections")} value={<CountNumber value={o.total_inspections} />} icon={<ScanSearch />} />
                <StatTile label={t("page.dashboard.stat.defects")} value={<CountNumber value={o.total_defects} />} icon={<Bug />} hint={t("page.dashboard.stat.defectSources")} />
                <StatTile label={t("page.dashboard.stat.critical")} value={<CountNumber value={o.critical_defects} />} icon={<AlertOctagon />} tone={countTone(o.critical_defects)} />
                <StatTile label={t("page.dashboard.stat.openTasks")} value={<CountNumber value={o.open_tasks} />} icon={<Wrench />} tone={countTone(o.open_tasks)} />
              </>
            )}
          </div>
        </>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard title={t("page.dashboard.chart.byMonth")} description={t("page.dashboard.chart.byMonthHint")} loading={trends.isLoading} empty={!trends.data?.some((m) => m.inspections)}>
          <InspectionTrendChart data={trends.data ?? []} />
        </ChartCard>
        <ChartCard title={t("page.dashboard.chart.bySeverity")} description={t("page.dashboard.chart.bySeverityHint")} loading={stats.isLoading} empty={!severityData.some((d) => d.value)}>
          <HorizontalBars data={severityData} onSelect={(k) => navigate(`/defects?severity=${k}`)} />
        </ChartCard>
        <ChartCard title={t("page.dashboard.chart.byCategory")} loading={stats.isLoading} empty={categoryData.length === 0}>
          <HorizontalBars data={categoryData} onSelect={(k) => navigate(`/defects?defect_type=${k}`)} />
        </ChartCard>
        <ChartCard title={t("page.dashboard.chart.tasksByStatus")} loading={stats.isLoading} empty={!taskData.some((d) => d.value)}>
          <HorizontalBars data={taskData} onSelect={(k) => navigate(`/maintenance?status=${k}`)} />
        </ChartCard>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title={t("page.dashboard.recentInspections")}
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/inspections">{t("page.common.all")}</Link>
              </Button>
            }
          />
          {recentInspections.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !recentInspections.data?.items.length ? (
            <EmptyState icon={ScanSearch} title={t("page.dashboard.noInspections")} />
          ) : (
            <ul className="divide-y divide-border">
              {recentInspections.data.items.map((i) => (
                <li key={i.id}>
                  <Link to={`/inspections/${i.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{i.title}</p>
                      <p className="truncate text-xs text-subtle">
                        {i.plant.name} · {INSPECTION_TYPE_LABEL[i.inspection_type]} · {formatDate(i.inspection_date)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="hidden text-xs text-muted sm:inline">{t("page.dashboard.defectsCount", { n: i.total_defects })}</span>
                      <InspectionStatusBadge status={i.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t("page.dashboard.criticalDefects")}
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/defects?severity=CRITICAL">{t("page.common.all")}</Link>
              </Button>
            }
          />
          {criticalDefects.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !criticalDefects.data?.items.length ? (
            <EmptyState icon={AlertOctagon} title={t("page.dashboard.noCritical")} />
          ) : (
            <ul className="divide-y divide-border">
              {criticalDefects.data.items.map((d) => (
                <li key={d.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-medium">#{d.id} {d.title}</p>
                    <SourceBadge source={d.detection_source} />
                  </div>
                  <p className="mt-0.5 flex items-center gap-2 truncate text-xs text-subtle">
                    <SeverityBadge severity={d.severity} /> {d.plant.name}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader
            title={t("page.dashboard.plantHealth")}
            description={t("page.dashboard.plantHealthHint")}
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/plants">{t("page.common.allPlants")}</Link>
              </Button>
            }
          />
          {plants.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !plants.data?.items.length ? (
            <EmptyState icon={SunMedium} title={t("page.twin.empty.title")} action={<Button asChild size="sm"><Link to="/plants">{t("page.plants.add")}</Link></Button>} />
          ) : (
            <ul className="divide-y divide-border">
              {plants.data.items.map((p) => (
                <li key={p.id}>
                  <Link to={`/plants/${p.id}`} className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 hover:bg-surface-2 sm:grid-cols-[1fr_120px_110px_auto]">
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-sm font-medium">
                        <span className="truncate">{p.name}</span>
                        {p.is_demo && <DemoBadge />}
                      </p>
                      <p className="truncate text-xs text-subtle">{p.location_name}</p>
                    </div>
                    <span className="hidden text-xs text-muted sm:block">{t("page.common.mw", { n: formatNumber(p.installed_capacity_mw, 1) })}</span>
                    <span className="hidden text-xs text-muted sm:block">{t("page.dashboard.openDefectsCount", { n: p.open_defects })}</span>
                    <PlantStatusBadge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title={t("page.dashboard.recentActivity")}
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/maintenance">{t("page.dashboard.openOm")}</Link>
              </Button>
            }
          />
          {activity.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !activity.data?.length ? (
            <EmptyState icon={ClipboardList} title={t("page.dashboard.noActivity")} />
          ) : (
            <ul className="divide-y divide-border">
              {activity.data.map((a) => (
                <li key={a.id} className="px-4 py-3 text-sm">
                  <span className="font-medium">{a.user?.full_name ?? t("page.dashboard.system")}</span>{" "}
                  <span className="text-muted">{activityText(a)}</span>
                  <p className="text-xs text-subtle">{formatRelative(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}

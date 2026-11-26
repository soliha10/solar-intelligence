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
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader, Skeleton } from "@/components/ui/primitives";
import { HorizontalBars, InspectionTrendChart } from "@/features/dashboard/charts";
import {
  useActivity,
  useDashboardOverview,
  useDashboardTrends,
  useDefects,
  useDefectStatistics,
  useInspections,
  usePlants,
} from "@/hooks/queries";
import type { Activity, DefectType, TaskStatus } from "@/types/api";
import { formatDate, formatNumber, formatRelative } from "@/utils/format";
import {
  DEFECT_TYPE_LABEL,
  INSPECTION_TYPE_LABEL,
  SEVERITIES,
  SEVERITY_COLOR,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
} from "@/utils/labels";

function ChartCard({ title, description, children, loading, empty }: { title: string; description?: string; children: ReactNode; loading: boolean; empty: boolean }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody>
        {loading ? <Skeleton className="h-44 w-full" /> : empty ? <EmptyState title="No data yet" className="py-8" /> : children}
      </CardBody>
    </Card>
  );
}

function activityText(a: Activity): string {
  const status = (a.details?.status ?? null) as { to?: TaskStatus } | null;
  if (status?.to) return `moved task #${a.entity_id} to ${TASK_STATUS_LABEL[status.to]}`;
  if (a.action === "created") return `created task #${a.entity_id}`;
  return `${a.action.replaceAll("_", " ")} task #${a.entity_id}`;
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
    label: s.charAt(0) + s.slice(1).toLowerCase(),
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
        title="Operations overview"
        description="Portfolio-wide inspection, defect and maintenance status. All figures are computed from platform records."
      />

      {overview.error ? (
        <Card>
          <ErrorState error={overview.error} onRetry={() => overview.refetch()} />
        </Card>
      ) : (
        <>
          {o?.contains_demo_data && (
            <DemoNotice className="mb-5">
              <span className="font-semibold text-amber-300">Simulated environment.</span> Demo plants are fictional, drone
              missions are simulated in the 3D twin, and defects are detected by models trained only on synthetic images.
              Nothing here is an operational measurement.
            </DemoNotice>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {!o ? (
              Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
            ) : (
              <>
                <StatTile label="Solar plants" value={formatNumber(o.total_plants)} icon={<SunMedium />} hint={`${formatNumber(o.total_capacity_mw, 1)} MW installed`} />
                <StatTile label="Twin panels" value={formatNumber(o.total_panels)} icon={<Grid3x3 />} hint={`${formatNumber(o.inspected_panels)} inspected`} />
                <StatTile label="Active drone missions" value={formatNumber(o.active_missions)} icon={<Plane />} hint={`${formatNumber(o.total_missions)} total (simulated)`} />
                <StatTile label="Inspections" value={formatNumber(o.total_inspections)} icon={<ScanSearch />} />
                <StatTile label="Defect records" value={formatNumber(o.total_defects)} icon={<Bug />} hint="AI, manual and demo sources" />
                <StatTile label="Open critical defects" value={formatNumber(o.critical_defects)} icon={<AlertOctagon />} tone="danger" />
                <StatTile label="Open maintenance tasks" value={formatNumber(o.open_tasks)} icon={<Wrench />} tone="warning" />
              </>
            )}
          </div>
        </>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartCard title="Inspections over time" description="Per month, last 12 months (by inspection date)" loading={trends.isLoading} empty={!trends.data?.some((t) => t.inspections)}>
          <InspectionTrendChart data={trends.data ?? []} />
        </ChartCard>
        <ChartCard title="Defects by severity" description="All defect records · click a bar to filter" loading={stats.isLoading} empty={!severityData.some((d) => d.value)}>
          <HorizontalBars data={severityData} onSelect={(k) => navigate(`/defects?severity=${k}`)} />
        </ChartCard>
        <ChartCard title="Defects by category" loading={stats.isLoading} empty={categoryData.length === 0}>
          <HorizontalBars data={categoryData} onSelect={(k) => navigate(`/defects?defect_type=${k}`)} />
        </ChartCard>
        <ChartCard title="Maintenance tasks by status" loading={stats.isLoading} empty={!taskData.some((d) => d.value)}>
          <HorizontalBars data={taskData} onSelect={(k) => navigate(`/maintenance?status=${k}`)} />
        </ChartCard>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Recent inspections"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/inspections">View all</Link>
              </Button>
            }
          />
          {recentInspections.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !recentInspections.data?.items.length ? (
            <EmptyState icon={ScanSearch} title="No inspections yet" />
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
                      <span className="hidden text-xs text-muted sm:inline">{i.total_defects} defects</span>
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
            title="Critical defects"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/defects?severity=CRITICAL">View all</Link>
              </Button>
            }
          />
          {criticalDefects.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !criticalDefects.data?.items.length ? (
            <EmptyState icon={AlertOctagon} title="No critical defects" />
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
            title="Plant status overview"
            description="Sorted by open defects"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/plants">All plants</Link>
              </Button>
            }
          />
          {plants.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !plants.data?.items.length ? (
            <EmptyState icon={SunMedium} title="No plants yet" action={<Button asChild size="sm"><Link to="/plants">Add a plant</Link></Button>} />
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
                    <span className="hidden text-xs text-muted sm:block">{formatNumber(p.installed_capacity_mw, 1)} MW</span>
                    <span className="hidden text-xs text-muted sm:block">{p.open_defects} open defects</span>
                    <PlantStatusBadge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Recent maintenance activity"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/maintenance">Open O&M</Link>
              </Button>
            }
          />
          {activity.isLoading ? (
            <CardBody><Skeleton className="h-40 w-full" /></CardBody>
          ) : !activity.data?.length ? (
            <EmptyState icon={ClipboardList} title="No maintenance activity yet" />
          ) : (
            <ul className="divide-y divide-border">
              {activity.data.map((a) => (
                <li key={a.id} className="px-4 py-3 text-sm">
                  <span className="font-medium">{a.user?.full_name ?? "System"}</span>{" "}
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

import { PlantEnergyTab } from "@/features/demo/PlantEnergyTab";
import {
  Bug,
  ClipboardList,
  FileText,
  Info,
  LayoutGrid,
  Map as MapIcon,
  MapPin,
  MapPinOff,
  Pencil,
  Plus,
  ScanSearch,
  SunMedium,
  Trash2,
  Wrench,
  Zap,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { DemoBadge, PlantStatusBadge, SeverityBadge } from "@/components/common/badges";
import { DetailList, PageHeader, StatTile } from "@/components/common/layout-parts";
import { countTone } from "@/components/common/tone";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, CardBody, CardHeader, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { DefectDetailModal } from "@/features/defects/DefectDetailModal";
import { DefectsTable } from "@/features/defects/DefectsTable";
import { InspectionFormModal } from "@/features/inspections/InspectionFormModal";
import { InspectionsTable } from "@/features/inspections/InspectionsTable";
import { TasksTable } from "@/features/maintenance/TasksTable";
import { DefectMap } from "@/features/map/DefectMap";
import { PlantFormModal } from "@/features/plants/PlantFormModal";
import { ReportsTable } from "@/features/reports/ReportsTable";
import { useDeletePlant, useInspections, usePlant, usePlantMap } from "@/hooks/queries";
import type { MapDefect, PlantDetail } from "@si/contracts/api";
import { formatDate, formatNumber } from "@/utils/format";
import { DEFECT_TYPES, DEFECT_TYPE_LABEL, SEVERITIES, SEVERITY_COLOR, SEVERITY_LABEL } from "@si/twin-core/utils/labels";
import { t } from "@/i18n";

function NotFound() {
  return (
    <EmptyState
      icon={SunMedium}
      title={t("page.plantDetail.notFound.title")}
      description={t("page.plantDetail.notFound.description")}
      action={
        <Button asChild variant="outline">
          <Link to="/plants">{t("page.plantDetail.notFound.back")}</Link>
        </Button>
      }
    />
  );
}

function SeverityBreakdown({ counts }: { counts: PlantDetail["stats"]["defects_by_severity"] }) {
  const total = SEVERITIES.reduce((n, s) => n + (counts[s] ?? 0), 0);
  if (!total) return <p className="text-sm text-muted">{t("page.plantDetail.noOpenDefects")}</p>;
  return (
    <div className="space-y-3">
      <div className="flex h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        {SEVERITIES.map((s) =>
          counts[s] ? <div key={s} style={{ width: `${((counts[s] ?? 0) / total) * 100}%`, background: SEVERITY_COLOR[s] }} /> : null,
        )}
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {SEVERITIES.map((s) => (
          <li key={s} className="flex items-center justify-between rounded-md bg-surface-2 px-3 py-2">
            <SeverityBadge severity={s} />
            <span className="text-sm font-medium tabular-nums">{counts[s] ?? 0}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UnlocatedList({ defects, onSelect }: { defects: MapDefect[]; onSelect: (id: number) => void }) {
  return (
    <Card className="flex flex-col">
      <CardHeader
        title={t("page.plantDetail.unlocated.title")}
        description={t("page.plantDetail.unlocated.description")}
      />
      {defects.length === 0 ? (
        <p className="p-4 text-sm text-muted">{t("page.map.allLocated")}</p>
      ) : (
        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
          {defects.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                onClick={() => onSelect(d.id)}
                className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-2 cursor-pointer"
              >
                <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{d.title}</span>
                  <span className="block text-xs text-subtle">
                    #{d.id} · {DEFECT_TYPE_LABEL[d.defect_type]} · {d.inspection_title}
                  </span>
                </span>
                <SeverityBadge severity={d.severity} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function DigitalTwinTab({ plant, onSelect }: { plant: PlantDetail; onSelect: (id: number) => void }) {
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [inspectionId, setInspectionId] = useState("");
  const inspections = useInspections({ plant_id: plant.id, page_size: 100 });
  const map = usePlantMap(plant.id, { severity, defect_type: category, inspection_id: inspectionId });

  const defects = map.data?.defects ?? [];
  const unlocated = useMemo(() => defects.filter((d) => d.latitude === null || d.longitude === null), [defects]);
  const markers = useMemo(() => [{ id: plant.id, name: plant.name, latitude: plant.latitude, longitude: plant.longitude }], [plant]);
  const center = useMemo<[number, number]>(() => [plant.longitude, plant.latitude], [plant.longitude, plant.latitude]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Select
          className="sm:w-44"
          aria-label={t("page.map.filter.severity")}
          value={severity}
          onValueChange={setSeverity}
          options={toOptions(SEVERITIES, SEVERITY_LABEL)}
          allowAll={t("page.map.anySeverity")}
        />
        <Select
          className="sm:w-56"
          aria-label={t("page.map.filter.category")}
          value={category}
          onValueChange={setCategory}
          options={toOptions(DEFECT_TYPES, DEFECT_TYPE_LABEL)}
          allowAll={t("page.map.allCategories")}
        />
        <Select
          className="sm:w-72"
          aria-label={t("page.map.filter.inspection")}
          value={inspectionId}
          onValueChange={setInspectionId}
          options={(inspections.data?.items ?? []).map((i) => ({ value: String(i.id), label: `${i.title} (${formatDate(i.inspection_date)})` }))}
          allowAll={t("page.map.allInspections")}
        />
      </div>

      {!plant.has_boundary && (
        <div className="flex items-start gap-3 rounded-lg border border-info/30 bg-info-soft px-4 py-3 text-sm text-sky-200" role="note">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
          {t("page.plantDetail.noBoundary")}
        </div>
      )}

      {map.isError ? (
        <ErrorState error={map.error} onRetry={() => map.refetch()} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <DefectMap
            className="h-[520px]"
            defects={defects}
            center={center}
            boundary={map.data?.boundary ?? null}
            plants={markers}
            imagePoints={map.data?.image_points}
            onSelectDefect={onSelect}
          />
          <div className="space-y-4">
            <Card>
              <CardBody className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-subtle">{t("page.plantDetail.onMap")}</p>
                  <p className="text-lg font-semibold tabular-nums">{map.isLoading ? "…" : defects.length - unlocated.length}</p>
                </div>
                <div>
                  <p className="text-xs text-subtle">{t("page.plantDetail.noCoords")}</p>
                  <p className="text-lg font-semibold tabular-nums">{map.isLoading ? "…" : unlocated.length}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-subtle">{t("page.plantDetail.capturePoints")}</p>
                  <p className="text-sm tabular-nums">{t("page.plantDetail.geotagged", { n: map.data?.image_points.length ?? 0 })}</p>
                </div>
              </CardBody>
            </Card>
            <UnlocatedList defects={unlocated} onSelect={onSelect} />
          </div>
        </div>
      )}
    </div>
  );
}

function OverviewTab({ plant }: { plant: PlantDetail }) {
  const markers = useMemo(() => [{ id: plant.id, name: plant.name, latitude: plant.latitude, longitude: plant.longitude }], [plant]);
  const center = useMemo<[number, number]>(() => [plant.longitude, plant.latitude], [plant.longitude, plant.latitude]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label={t("page.dashboard.stat.inspections")} value={plant.stats.inspection_count} icon={<ScanSearch />} hint={t("page.plantDetail.lastInspection", { date: formatDate(plant.latest_inspection_date) })} />
        <StatTile label={t("page.plants.col.openDefects")} value={plant.stats.open_defects} icon={<Bug />} tone={countTone(plant.stats.open_defects)} />
        <StatTile label={t("page.dashboard.stat.openTasks")} value={plant.stats.open_tasks} icon={<Wrench />} tone={countTone(plant.stats.open_tasks)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title={t("page.plantDetail.info")} />
          <CardBody>
            <DetailList
              items={[
                { label: t("page.plants.col.location"), value: plant.location_name },
                { label: t("page.plantDetail.coords"), value: `${plant.latitude.toFixed(5)}, ${plant.longitude.toFixed(5)}` },
                { label: t("page.plantDetail.capacity"), value: t("page.common.mw", { n: formatNumber(plant.installed_capacity_mw, 1) }) },
                { label: t("page.plantDetail.panelCount"), value: formatNumber(plant.panel_count) },
                { label: t("page.plantDetail.manufacturer"), value: plant.panel_manufacturer ?? "-" },
                { label: t("page.plantDetail.commissioning"), value: formatDate(plant.commissioning_date) },
                { label: t("page.plantDetail.boundary"), value: plant.has_boundary ? t("page.plantDetail.boundaryLoaded") : t("page.plantDetail.boundaryMissing") },
                { label: t("page.plantDetail.updated"), value: formatDate(plant.updated_at) },
              ]}
            />
            {plant.description && <p className="mt-4 border-t border-border pt-3 text-sm text-muted">{plant.description}</p>}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title={t("page.plantDetail.openBySeverity")} />
            <CardBody>
              <SeverityBreakdown counts={plant.stats.defects_by_severity} />
            </CardBody>
          </Card>
          <DefectMap className="h-60" defects={[]} center={center} plants={markers} boundary={plant.boundary} />
        </div>
      </div>
    </div>
  );
}

export default function PlantDetailPage() {
  const plantId = Number(useParams().plantId);
  const navigate = useNavigate();
  const { can } = useAuth();
  const query = usePlant(plantId);
  const del = useDeletePlant();
  const [editOpen, setEditOpen] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedDefect, setSelectedDefect] = useState<number | null>(null);

  if (!Number.isFinite(plantId)) return <NotFound />;
  if (query.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-4 w-56" />
        <div className="grid grid-cols-3 gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (query.isError) {
    const status = (query.error as { response?: { status?: number } })?.response?.status;
    return status === 404 ? <NotFound /> : <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  }
  const plant = query.data;
  if (!plant) return <NotFound />;

  return (
    <>
      <PageHeader
        breadcrumb={{ label: t("nav.plants"), to: "/plants" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {plant.name}
            {plant.is_demo && <DemoBadge tooltip={t("page.plants.demoTooltip")} />}
            <PlantStatusBadge status={plant.status} />
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            {t("page.plantDetail.subtitle", { location: plant.location_name, mw: formatNumber(plant.installed_capacity_mw, 1), n: formatNumber(plant.panel_count) })}
          </span>
        }
        actions={
          <>
            {can("plant:write") && (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil /> {t("page.common.edit")}
              </Button>
            )}
            {can("plant:delete") && (
              <Button variant="outline" className="text-red-400" onClick={() => setDeleteOpen(true)}>
                <Trash2 /> {t("page.common.delete")}
              </Button>
            )}
            {can("inspection:write") && (
              <Button onClick={() => setInspectionOpen(true)}>
                <Plus /> {t("page.inspections.new")}
              </Button>
            )}
          </>
        }
      />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">
            <LayoutGrid /> {t("page.plantDetail.tab.overview")}
          </TabsTrigger>
          <TabsTrigger value="energy">
            <Zap /> {t("page.plantDetail.tab.energy")}
          </TabsTrigger>
          <TabsTrigger value="inspections">
            <ScanSearch /> {t("page.dashboard.stat.inspections")}
          </TabsTrigger>
          <TabsTrigger value="twin">
            <MapIcon /> {t("page.plantDetail.tab.twin")}
          </TabsTrigger>
          <TabsTrigger value="defects">
            <Bug /> {t("nav.defects")}
          </TabsTrigger>
          <TabsTrigger value="maintenance">
            <ClipboardList /> {t("nav.maintenance")}
          </TabsTrigger>
          <TabsTrigger value="reports">
            <FileText /> {t("nav.reports")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab plant={plant} />
        </TabsContent>
        <TabsContent value="energy">
          <PlantEnergyTab plantId={plant.id} />
        </TabsContent>
        <TabsContent value="inspections">
          <Card>
            <InspectionsTable fixedFilters={{ plant_id: plant.id }} hidePlantColumn />
          </Card>
        </TabsContent>
        <TabsContent value="twin">
          <DigitalTwinTab plant={plant} onSelect={setSelectedDefect} />
        </TabsContent>
        <TabsContent value="defects">
          <Card>
            <DefectsTable fixedFilters={{ plant_id: plant.id }} hideColumns={["plant"]} />
          </Card>
        </TabsContent>
        <TabsContent value="maintenance">
          <Card>
            <TasksTable fixedFilters={{ plant_id: plant.id }} hidePlantColumn />
          </Card>
        </TabsContent>
        <TabsContent value="reports">
          <Card>
            <ReportsTable fixedFilters={{ plant_id: plant.id }} hidePlantColumn />
          </Card>
        </TabsContent>
      </Tabs>

      <PlantFormModal open={editOpen} onOpenChange={setEditOpen} plant={plant} />
      <InspectionFormModal open={inspectionOpen} onOpenChange={setInspectionOpen} defaultPlantId={plant.id} />
      <DefectDetailModal defectId={selectedDefect} onClose={() => setSelectedDefect(null)} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("page.plants.delete.title")}
        description={
          <>
            <strong className="text-foreground">{plant.name}</strong> {t("page.plants.delete.body")}
          </>
        }
        confirmLabel={t("page.plants.delete.confirm")}
        loading={del.isPending}
        onConfirm={() =>
          del.mutate(plant.id, {
            onSuccess: () => {
              toast.success(t("page.plants.delete.done", { name: plant.name }));
              navigate("/plants", { replace: true });
            },
          })
        }
      />
    </>
  );
}

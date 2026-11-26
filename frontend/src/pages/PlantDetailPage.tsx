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
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { DemoBadge, PlantStatusBadge, SeverityBadge } from "@/components/common/badges";
import { DetailList, PageHeader, StatTile } from "@/components/common/layout-parts";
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
import type { MapDefect, PlantDetail } from "@/types/api";
import { formatDate, formatNumber } from "@/utils/format";
import { DEFECT_TYPES, DEFECT_TYPE_LABEL, SEVERITIES, SEVERITY_COLOR } from "@/utils/labels";

function NotFound() {
  return (
    <EmptyState
      icon={SunMedium}
      title="Plant not found"
      description="This plant does not exist or has been deleted."
      action={
        <Button asChild variant="outline">
          <Link to="/plants">Back to plants</Link>
        </Button>
      }
    />
  );
}

function SeverityBreakdown({ counts }: { counts: PlantDetail["stats"]["defects_by_severity"] }) {
  const total = SEVERITIES.reduce((n, s) => n + (counts[s] ?? 0), 0);
  if (!total) return <p className="text-sm text-muted">No open defects.</p>;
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
        title="Location unavailable"
        description="Defects whose source image has no GPS metadata and no manual coordinates."
      />
      {defects.length === 0 ? (
        <p className="p-4 text-sm text-muted">All defects in this view are geolocated.</p>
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
          aria-label="Filter by severity"
          value={severity}
          onValueChange={setSeverity}
          options={SEVERITIES.map((s) => ({ value: s, label: s.charAt(0) + s.slice(1).toLowerCase() }))}
          allowAll="All severities"
        />
        <Select
          className="sm:w-56"
          aria-label="Filter by category"
          value={category}
          onValueChange={setCategory}
          options={toOptions(DEFECT_TYPES, DEFECT_TYPE_LABEL)}
          allowAll="All categories"
        />
        <Select
          className="sm:w-72"
          aria-label="Filter by inspection"
          value={inspectionId}
          onValueChange={setInspectionId}
          options={(inspections.data?.items ?? []).map((i) => ({ value: String(i.id), label: `${i.title} (${formatDate(i.inspection_date)})` }))}
          allowAll="All inspections"
        />
      </div>

      {!plant.has_boundary && (
        <div className="flex items-start gap-3 rounded-lg border border-info/30 bg-info-soft px-4 py-3 text-sm text-sky-200" role="note">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden />
          A detailed site map has not been uploaded for this plant — showing the plant location only. Add a GeoJSON site
          boundary by editing the plant.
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
                  <p className="text-xs text-subtle">Mapped defects</p>
                  <p className="text-lg font-semibold tabular-nums">{map.isLoading ? "…" : defects.length - unlocated.length}</p>
                </div>
                <div>
                  <p className="text-xs text-subtle">Without coordinates</p>
                  <p className="text-lg font-semibold tabular-nums">{map.isLoading ? "…" : unlocated.length}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-subtle">Image capture points</p>
                  <p className="text-sm tabular-nums">{map.data?.image_points.length ?? 0} geotagged images</p>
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
        <StatTile label="Inspections" value={plant.stats.inspection_count} icon={<ScanSearch />} hint={`Latest: ${formatDate(plant.latest_inspection_date)}`} />
        <StatTile label="Open defects" value={plant.stats.open_defects} icon={<Bug />} tone={plant.stats.open_defects ? "warning" : "default"} />
        <StatTile label="Open maintenance tasks" value={plant.stats.open_tasks} icon={<Wrench />} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Plant information" />
          <CardBody>
            <DetailList
              items={[
                { label: "Location", value: plant.location_name },
                { label: "Coordinates", value: `${plant.latitude.toFixed(5)}, ${plant.longitude.toFixed(5)}` },
                { label: "Installed capacity", value: `${formatNumber(plant.installed_capacity_mw, 1)} MW` },
                { label: "Panel count", value: formatNumber(plant.panel_count) },
                { label: "Panel manufacturer", value: plant.panel_manufacturer ?? "—" },
                { label: "Commissioning date", value: formatDate(plant.commissioning_date) },
                { label: "Site boundary", value: plant.has_boundary ? "Available" : "Not uploaded" },
                { label: "Last updated", value: formatDate(plant.updated_at) },
              ]}
            />
            {plant.description && <p className="mt-4 border-t border-border pt-3 text-sm text-muted">{plant.description}</p>}
          </CardBody>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Open defects by severity" />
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
        breadcrumb={{ label: "Solar plants", to: "/plants" }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {plant.name}
            {plant.is_demo && <DemoBadge tooltip="Fictional plant created by the demo seed script." />}
            <PlantStatusBadge status={plant.status} />
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            {plant.location_name} · {formatNumber(plant.installed_capacity_mw, 1)} MW · {formatNumber(plant.panel_count)} panels
          </span>
        }
        actions={
          <>
            {can("plant:write") && (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil /> Edit
              </Button>
            )}
            {can("plant:delete") && (
              <Button variant="outline" className="text-red-400" onClick={() => setDeleteOpen(true)}>
                <Trash2 /> Delete
              </Button>
            )}
            {can("inspection:write") && (
              <Button onClick={() => setInspectionOpen(true)}>
                <Plus /> New inspection
              </Button>
            )}
          </>
        }
      />

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">
            <LayoutGrid /> Overview
          </TabsTrigger>
          <TabsTrigger value="inspections">
            <ScanSearch /> Inspections
          </TabsTrigger>
          <TabsTrigger value="twin">
            <MapIcon /> Digital Twin
          </TabsTrigger>
          <TabsTrigger value="defects">
            <Bug /> Defects
          </TabsTrigger>
          <TabsTrigger value="maintenance">
            <ClipboardList /> Maintenance
          </TabsTrigger>
          <TabsTrigger value="reports">
            <FileText /> Reports
          </TabsTrigger>
        </TabsList>
        <TabsContent value="overview">
          <OverviewTab plant={plant} />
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
        title="Delete solar plant?"
        description={
          <>
            <strong className="text-foreground">{plant.name}</strong> will be permanently deleted together with all of its
            inspections, images, defects, maintenance tasks and reports. This cannot be undone.
          </>
        }
        confirmLabel="Delete plant"
        loading={del.isPending}
        onConfirm={() =>
          del.mutate(plant.id, {
            onSuccess: () => {
              toast.success(`Plant "${plant.name}" deleted`);
              navigate("/plants", { replace: true });
            },
          })
        }
      />
    </>
  );
}

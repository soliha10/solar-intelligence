import { MapPinOff } from "lucide-react";
import { useMemo, useState } from "react";
import { SeverityBadge } from "@/components/common/badges";
import { PageHeader } from "@/components/common/layout-parts";
import { ErrorState } from "@/components/common/states";
import { Card, CardHeader } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { DefectDetailModal } from "@/features/defects/DefectDetailModal";
import { DefectMap } from "@/features/map/DefectMap";
import { useInspections, useMapDefects, usePlants } from "@/hooks/queries";
import { formatDate } from "@/utils/format";
import { DEFECT_TYPES, DEFECT_TYPE_LABEL, SEVERITIES, SEVERITY_LABEL } from "@si/twin-core/utils/labels";
import { useT } from "@/i18n";

export default function MapPage() {
  const t = useT();
  const [plantId, setPlantId] = useState("");
  const [severity, setSeverity] = useState("");
  const [category, setCategory] = useState("");
  const [inspectionId, setInspectionId] = useState("");
  const [selected, setSelected] = useState<number | null>(null);

  const plants = usePlants({ page_size: 100, sort: "name" });
  const inspections = useInspections({ plant_id: plantId, page_size: 100 });
  const defectsQuery = useMapDefects({ plant_id: plantId, severity, defect_type: category, inspection_id: inspectionId });

  const defects = defectsQuery.data ?? [];
  const unlocated = useMemo(() => defects.filter((d) => d.latitude === null || d.longitude === null), [defects]);
  const markers = useMemo(
    () =>
      (plants.data?.items ?? [])
        .filter((p) => !plantId || String(p.id) === plantId)
        .map((p) => ({ id: p.id, name: p.name, latitude: p.latitude, longitude: p.longitude })),
    [plants.data, plantId],
  );

  return (
    <>
      <PageHeader
        title={t("page.map.title")}
        description={t("page.map.description")}
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Select
          className="sm:w-64"
          aria-label={t("page.map.filter.plant")}
          value={plantId}
          onValueChange={(v) => {
            setPlantId(v);
            setInspectionId("");
          }}
          options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          allowAll={t("page.common.allPlants")}
        />
        <Select
          className="sm:w-72"
          aria-label={t("page.map.filter.inspection")}
          value={inspectionId}
          onValueChange={setInspectionId}
          options={(inspections.data?.items ?? []).map((i) => ({
            value: String(i.id),
            label: `${i.title} (${formatDate(i.inspection_date)})`,
          }))}
          allowAll={t("page.map.allInspections")}
        />
        <Select
          className="sm:w-44"
          aria-label={t("page.map.filter.severity")}
          value={severity}
          onValueChange={setSeverity}
          options={SEVERITIES.map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))}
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
      </div>

      {defectsQuery.isError ? (
        <ErrorState error={defectsQuery.error} onRetry={() => defectsQuery.refetch()} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <DefectMap className="h-[calc(100vh-260px)] min-h-[420px]" defects={defects} plants={markers} onSelectDefect={setSelected} />
          <Card className="flex max-h-[calc(100vh-260px)] min-h-[420px] flex-col">
            <CardHeader
              title={t("nav.dashboard")}
              description={
                defectsQuery.isLoading
                  ? t("page.common.loading")
                  : t("page.map.summary", { onMap: defects.length - unlocated.length, unlocated: unlocated.length })
              }
            />
            <p className="border-b border-border px-4 py-2 text-xs font-medium text-muted">{t("page.map.noLocation")}</p>
            {unlocated.length === 0 ? (
              <p className="p-4 text-sm text-muted">
                {defects.length ? t("page.map.allLocated") : t("page.map.noDefects")}
              </p>
            ) : (
              <ul className="flex-1 divide-y divide-border overflow-y-auto">
                {unlocated.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      onClick={() => setSelected(d.id)}
                      className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-2 cursor-pointer"
                    >
                      <MapPinOff className="mt-0.5 h-4 w-4 shrink-0 text-subtle" aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{d.title}</span>
                        <span className="block truncate text-xs text-subtle">
                          {d.plant_name} · {DEFECT_TYPE_LABEL[d.defect_type]}
                        </span>
                      </span>
                      <SeverityBadge severity={d.severity} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
      <DefectDetailModal defectId={selected} onClose={() => setSelected(null)} />
    </>
  );
}

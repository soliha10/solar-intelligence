import { useQuery } from "@tanstack/react-query";
import { MousePointerClick, Wrench } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DefectStatusBadge, SeverityBadge, SourceBadge } from "@/components/common/badges";
import { DetailList } from "@/components/common/layout-parts";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Badge, Skeleton } from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { TaskFormModal, type TaskFormModalProps } from "@/features/maintenance/TaskFormModal";
import { twinApi } from "@/services/twinApi";
import { useTwinStore } from "@/store/twinStore";
import type { PanelCondition, PanelDetail } from "@/types/twin";
import { CONDITION_COLOR, CONDITION_LABEL } from "@/three/geometry";
import { formatDateTime } from "@/utils/format";
import { DEFECT_TYPE_LABEL } from "@/utils/labels";

export function ConditionBadge({ condition }: { condition: PanelCondition }) {
  return (
    <Badge>
      <span className="h-2 w-2 rounded-full" style={{ background: CONDITION_COLOR[condition] }} aria-hidden />
      {CONDITION_LABEL[condition]}
    </Badge>
  );
}

export function PanelDetailsView({ panel, plantId }: { panel: PanelDetail; plantId: number }) {
  const { can } = useAuth();
  const [taskDefect, setTaskDefect] = useState<TaskFormModalProps["defect"]>();

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-mono text-base font-semibold">{panel.code}</p>
          <p className="text-xs text-subtle">
            Row {panel.row_label} · column {panel.col_index + 1}
          </p>
        </div>
        <ConditionBadge condition={panel.condition} />
      </div>
      <DetailList
        items={[
          { label: "Inspection status", value: panel.inspection_status === "INSPECTED" ? "Inspected" : "Not inspected" },
          { label: "Last inspection", value: formatDateTime(panel.last_inspected_at) },
          { label: "Open defects", value: panel.open_defects },
          { label: "Position (m)", value: <span className="font-mono text-xs">{panel.position.map((v) => v.toFixed(2)).join(", ")}</span> },
        ]}
      />

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h4 className="text-sm font-semibold">Detected defects</h4>
          <Link to={`/defects?plant_id=${plantId}&search=${encodeURIComponent(panel.code)}`} className="text-xs text-primary hover:underline">
            Open in defects
          </Link>
        </div>
        {panel.defects.length === 0 ? (
          <p className="text-sm text-muted">{panel.inspection_status === "INSPECTED" ? "No defects detected." : "Panel not inspected yet."}</p>
        ) : (
          <ul className="space-y-2">
            {panel.defects.map((d) => (
              <li key={d.id} className="rounded-md border border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    #{d.id} {DEFECT_TYPE_LABEL[d.defect_type]}
                  </span>
                  <SeverityBadge severity={d.severity} />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                  <DefectStatusBadge status={d.status} />
                  <SourceBadge source={d.detection_source} />
                  {d.image_type && <Badge>{d.image_type === "THERMAL" ? "Thermal (sim.)" : "RGB"}</Badge>}
                  <span>conf. {d.confidence_score !== null ? `${(d.confidence_score * 100).toFixed(0)}%` : "—"}</span>
                  <span>· {formatDateTime(d.created_at)}</span>
                </div>
                {can("task:create") && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    onClick={() => setTaskDefect({ id: d.id, title: d.title, plant_id: plantId, severity: d.severity })}
                  >
                    <Wrench /> Create maintenance task
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h4 className="mb-2 text-sm font-semibold">Inspection history</h4>
        {panel.history.length === 0 ? (
          <p className="text-sm text-muted">No inspections recorded.</p>
        ) : (
          <ol className="space-y-1.5 border-l border-border pl-3">
            {panel.history.map((h) => (
              <li key={`${h.inspection_id}-${h.inspected_at}`} className="flex items-center justify-between gap-2 text-xs">
                <Link to={`/inspections/${h.inspection_id}`} className="text-muted hover:text-foreground">
                  {formatDateTime(h.inspected_at)}
                  {h.mission_id ? ` · mission #${h.mission_id}` : ""}
                </Link>
                <ConditionBadge condition={h.condition} />
              </li>
            ))}
          </ol>
        )}
      </section>
      <TaskFormModal open={!!taskDefect} onOpenChange={(o) => !o && setTaskDefect(undefined)} defect={taskDefect} />
    </div>
  );
}

/** Details of the panel selected in the 3D scene. Refetches when the panel is updated live. */
export function PanelDetails() {
  const selected = useTwinStore((s) => s.selectedPanelId);
  const panel = useTwinStore((s) => (selected !== null ? s.panels[selected] : undefined));
  const plantId = useTwinStore((s) => s.plantId);
  const query = useQuery({
    queryKey: ["panels", selected, panel?.last_inspected_at, panel?.open_defects, panel?.condition],
    queryFn: () => twinApi.panel(selected as number),
    enabled: selected !== null,
  });

  if (selected === null)
    return <EmptyState icon={MousePointerClick} title="No panel selected" description="Click a solar panel in the 3D scene to see its status, defects and history." />;
  if (query.isLoading)
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  if (query.error || !query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return <PanelDetailsView panel={query.data} plantId={plantId ?? query.data.plant_id} />;
}

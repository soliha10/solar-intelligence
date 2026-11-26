import { ExternalLink, ImageOff, Wrench } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DefectStatusBadge, PriorityBadge, SeverityBadge, SourceBadge, TaskStatusBadge } from "@/components/common/badges";
import { DetailList } from "@/components/common/layout-parts";
import { DemoNotice, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { TaskFormModal } from "@/features/maintenance/TaskFormModal";
import { useDefect, useUpdateDefect } from "@/hooks/queries";
import type { DefectDetail, DefectStatus } from "@/types/api";
import { formatCoords, formatDate, formatDateTime } from "@/utils/format";
import { DEFECT_STATUSES, DEFECT_STATUS_LABEL, DEFECT_TYPE_LABEL, IMAGE_TYPE_LABEL } from "@/utils/labels";
import { AnnotatedImage } from "./AnnotatedImage";

export function confidenceLabel(d: { confidence_score: number | null; detection_source: string }): string {
  if (d.confidence_score === null) return d.detection_source === "DEMO" ? "N/A (demo)" : "—";
  return `${Math.round(d.confidence_score * 100)}%`;
}

function DefectBody({ defect }: { defect: DefectDetail }) {
  const { can } = useAuth();
  const update = useUpdateDefect(defect.id);
  const [taskOpen, setTaskOpen] = useState(false);
  const demo = defect.detection_source === "DEMO";

  return (
    <div className="space-y-5">
      {demo && (
        <DemoNotice>
          <span className="font-semibold text-amber-300">Simulated result.</span> This record was produced by the demo
          diagnostics provider for product demonstration. It is not a validated AI prediction and must be verified on site.
        </DemoNotice>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge severity={defect.severity} />
        <DefectStatusBadge status={defect.status} />
        <SourceBadge source={defect.detection_source} />
        <span className="text-xs text-subtle">Detected {formatDateTime(defect.created_at)}</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div>
          {defect.image ? (
            <AnnotatedImage
              src={defect.image.url}
              alt={`Source image ${defect.image.original_file_name}`}
              width={defect.image.width}
              height={defect.image.height}
              annotations={
                defect.bounding_box
                  ? [{ id: defect.id, severity: defect.severity, box: defect.bounding_box, source: defect.detection_source }]
                  : []
              }
            />
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-md border border-border bg-surface-2 text-sm text-muted">
              <ImageOff className="h-5 w-5" aria-hidden />
              No source image linked
            </div>
          )}
          {defect.image && (
            <p className="mt-1.5 text-xs text-subtle">
              {IMAGE_TYPE_LABEL[defect.image.image_type]} · {defect.image.original_file_name}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <DetailList
            className="sm:grid-cols-1"
            items={[
              { label: "Category", value: `${DEFECT_TYPE_LABEL[defect.defect_type]} (${IMAGE_TYPE_LABEL[defect.modality]} modality)` },
              {
                label: "Confidence",
                value: (
                  <>
                    {confidenceLabel(defect)}
                    {defect.confidence_score === null && (
                      <span className="block text-xs text-subtle">
                        {demo
                          ? "Simulated results have no model confidence."
                          : "No confidence score is recorded for this source."}
                      </span>
                    )}
                  </>
                ),
              },
              {
                label: "Coordinates",
                value:
                  defect.latitude !== null ? (
                    <span className="font-mono text-xs">{formatCoords(defect.latitude, defect.longitude)}</span>
                  ) : (
                    <span className="text-muted">{defect.location_note ?? "Location unavailable"}</span>
                  ),
              },
              { label: "Panel identifier", value: defect.panel_identifier ?? "Not recorded" },
              {
                label: "Plant",
                value: (
                  <Link to={`/plants/${defect.plant.id}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                    {defect.plant.name} <ExternalLink className="h-3 w-3" />
                  </Link>
                ),
              },
              {
                label: "Inspection",
                value: (
                  <Link
                    to={`/inspections/${defect.inspection.id}`}
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    {defect.inspection.title} · {formatDate(defect.inspection.inspection_date)}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                ),
              },
            ]}
          />
          {can("defect:write") && (
            <div className="space-y-1.5">
              <p className="text-xs text-subtle">Review status</p>
              <Select
                aria-label="Defect status"
                value={defect.status}
                onValueChange={(v) => update.mutate({ status: v as DefectStatus })}
                options={toOptions(DEFECT_STATUSES, DEFECT_STATUS_LABEL)}
                disabled={update.isPending}
              />
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-subtle">Description</h4>
          <p className="mt-1 text-sm text-foreground">{defect.description ?? "—"}</p>
        </section>
        <section>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-subtle">Recommendation</h4>
          <p className="mt-1 text-sm text-foreground">{defect.recommendation ?? "—"}</p>
        </section>
      </div>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-subtle">Maintenance tasks</h4>
          {can("task:create") && defect.status !== "FALSE_POSITIVE" && (
            <Button size="sm" variant="secondary" onClick={() => setTaskOpen(true)}>
              <Wrench /> Create maintenance task
            </Button>
          )}
        </div>
        {defect.tasks.length === 0 ? (
          <p className="text-sm text-muted">No maintenance tasks linked to this defect.</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {defect.tasks.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <Link to={`/maintenance?task=${t.id}`} className="min-w-0 truncate hover:text-primary">
                  <span className="text-subtle">#{t.id}</span> {t.title}
                </Link>
                <span className="flex shrink-0 gap-1.5">
                  <PriorityBadge priority={t.priority} />
                  <TaskStatusBadge status={t.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <TaskFormModal
        open={taskOpen}
        onOpenChange={setTaskOpen}
        defect={{ id: defect.id, title: defect.title, plant_id: defect.plant_id, severity: defect.severity }}
      />
    </div>
  );
}

export function DefectDetailModal({ defectId, onClose }: { defectId: number | null; onClose: () => void }) {
  const query = useDefect(defectId);
  return (
    <Modal
      open={defectId !== null}
      onOpenChange={(o) => !o && onClose()}
      size="xl"
      title={query.data ? `#${query.data.id} · ${query.data.title}` : "Defect details"}
    >
      {query.isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : query.data ? (
        <DefectBody defect={query.data} />
      ) : null}
    </Modal>
  );
}

import axios from "axios";
import { Bug, Check, CheckCheck, Cpu, FileSearch, Images, Pencil, Play, ScanSearch, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { DemoBadge, InspectionStatusBadge, SeverityBadge } from "@/components/common/badges";
import { PageHeader, StatTile } from "@/components/common/layout-parts";
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, Card, CardBody, CardHeader, Skeleton, Table, Td, Th, Tooltip, Tr } from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { DefectsTable } from "@/features/defects/DefectsTable";
import { ImageGallery } from "@/features/inspections/ImageGallery";
import { ImageUploader } from "@/features/inspections/ImageUploader";
import { InspectionFormModal } from "@/features/inspections/InspectionFormModal";
import { GenerateReportButton } from "@/features/reports/GenerateReportButton";
import { useDiagnostics, useInspection, useInspectionTransition, useRunDiagnostics } from "@/hooks/queries";
import type { InspectionDetail, InspectionStatus } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatDate, formatDateTime } from "@/utils/format";
import { INSPECTION_STATUS_LABEL, INSPECTION_TYPE_LABEL, SEVERITIES } from "@/utils/labels";

export const DEMO_WARNING =
  "Demo diagnostics use simulated results. These results are for product demonstration only and are not validated AI predictions.";

const STEPS: InspectionStatus[] = ["PLANNED", "IN_PROGRESS", "PROCESSING", "COMPLETED"];

function WorkflowStepper({ inspection }: { inspection: InspectionDetail }) {
  const failed = inspection.status === "FAILED";
  // A failed run happened at the PROCESSING step.
  const currentIndex = failed ? 2 : STEPS.indexOf(inspection.status);
  return (
    <Card>
      <CardBody>
        <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-0" aria-label="Inspection workflow">
          {STEPS.map((step, i) => {
            const done = i < currentIndex || (i === currentIndex && step === "COMPLETED");
            const current = i === currentIndex && !done;
            const isFailed = failed && i === currentIndex;
            return (
              <li key={step} className="flex flex-1 items-center gap-3" aria-current={current ? "step" : undefined}>
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                    isFailed
                      ? "border-danger bg-danger-soft text-danger"
                      : done
                        ? "border-primary bg-primary text-primary-foreground"
                        : current
                          ? "border-primary text-primary"
                          : "border-border-strong text-subtle",
                  )}
                >
                  {isFailed ? <X className="h-3.5 w-3.5" /> : done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className={cn("text-sm", isFailed ? "text-danger" : current || done ? "text-foreground" : "text-subtle")}>
                  {isFailed ? "Failed" : INSPECTION_STATUS_LABEL[step]}
                </span>
                {i < STEPS.length - 1 && <span className="mx-3 hidden h-px flex-1 bg-border sm:block" aria-hidden />}
              </li>
            );
          })}
        </ol>
        {failed && (
          <p className="mt-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-red-300" role="alert">
            Diagnostics failed{inspection.latest_run?.error_message ? `: ${inspection.latest_run.error_message}` : "."} You can
            retry diagnostics or upload more images.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

function DiagnosticsCard({ inspectionId }: { inspectionId: number }) {
  const q = useDiagnostics(inspectionId);
  return (
    <Card>
      <CardHeader
        title="Diagnostics"
        description="Provider used to analyse this inspection's images and the run history."
        action={
          q.data &&
          (q.data.provider_is_simulated ? (
            <DemoBadge label="SIMULATED PROVIDER" />
          ) : (
            <Badge tone="info">{q.data.provider}</Badge>
          ))
        }
      />
      {q.isLoading ? (
        <CardBody>
          <Skeleton className="h-16 w-full" />
        </CardBody>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data ? (
        <>
          <CardBody className="space-y-2 text-sm">
            <p>
              <span className="text-subtle">Active provider:</span>{" "}
              <span className="font-mono text-xs">{q.data.provider}</span>
              {q.data.provider_is_simulated && <span className="text-muted"> — simulated, no trained model</span>}
            </p>
            {q.data.disclaimer && <p className="text-xs text-amber-300/90">{q.data.disclaimer}</p>}
          </CardBody>
          {q.data.runs.length === 0 ? (
            <EmptyState icon={Cpu} title="Diagnostics have not been run" className="py-6" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Run</Th>
                  <Th>Provider</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Images</Th>
                  <Th className="text-right">Defects</Th>
                  <Th>Started</Th>
                  <Th>Finished</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.runs.map((r) => (
                  <Tr key={r.id}>
                    <Td className="font-mono text-xs text-subtle">#{r.id}</Td>
                    <Td>
                      <span className="font-mono text-xs">
                        {r.provider} v{r.provider_version}
                      </span>{" "}
                      {r.is_simulated && <DemoBadge />}
                    </Td>
                    <Td>
                      <Badge tone={r.status === "SUCCEEDED" ? "success" : r.status === "FAILED" ? "danger" : "warning"}>
                        {r.status.charAt(0) + r.status.slice(1).toLowerCase()}
                      </Badge>
                      {r.error_message && <p className="mt-1 text-xs text-danger">{r.error_message}</p>}
                    </Td>
                    <Td className="text-right tabular-nums">{r.images_processed}</Td>
                    <Td className="text-right tabular-nums">{r.defects_created}</Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(r.started_at)}</Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(r.finished_at)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      ) : null}
    </Card>
  );
}

function Actions({ inspection }: { inspection: InspectionDetail }) {
  const { can } = useAuth();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);
  const [confirmComplete, setConfirmComplete] = useState(false);
  const transition = useInspectionTransition(inspection.id);
  const run = useRunDiagnostics(inspection.id);
  const { status } = inspection;
  const editable = status !== "PROCESSING" && status !== "COMPLETED";

  const runnableStatus = status === "IN_PROGRESS" || status === "FAILED";
  const canRun = runnableStatus && inspection.total_images > 0;
  const runReason =
    status === "COMPLETED"
      ? "Diagnostics already completed for this inspection."
      : status === "PROCESSING"
        ? "Diagnostics are running."
        : inspection.total_images === 0
          ? "Upload at least one image first."
          : status === "PLANNED"
            ? "Start the inspection or upload images first."
            : "";

  const runButton = (
    <Button onClick={() => setConfirmRun(true)} disabled={!canRun} loading={run.isPending || status === "PROCESSING"}>
      {!run.isPending && status !== "PROCESSING" && <Sparkles />}
      Run Demo Diagnostics
    </Button>
  );

  return (
    <>
      {can("inspection:write") && editable && (
        <Button variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil /> Edit
        </Button>
      )}
      {can("inspection:write") && status === "PLANNED" && (
        <Button variant="secondary" onClick={() => transition.mutate("start")} loading={transition.isPending}>
          {!transition.isPending && <Play />} Start inspection
        </Button>
      )}
      {can("inspection:write") && status === "IN_PROGRESS" && (
        <Button variant="secondary" onClick={() => setConfirmComplete(true)}>
          <CheckCheck /> Mark complete
        </Button>
      )}
      <GenerateReportButton inspectionId={inspection.id} disabled={status === "PROCESSING"} />
      {can("diagnostics:run") &&
        (canRun ? (
          runButton
        ) : (
          <Tooltip content={runReason}>
            <span tabIndex={0}>{runButton}</span>
          </Tooltip>
        ))}

      <InspectionFormModal open={editOpen} onOpenChange={setEditOpen} inspection={inspection} />
      <ConfirmDialog
        open={confirmRun}
        onOpenChange={setConfirmRun}
        tone="primary"
        title="Run demo diagnostics?"
        confirmLabel="Run demo diagnostics"
        loading={run.isPending}
        description={
          <div className="space-y-2">
            <p className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-amber-200">{DEMO_WARNING}</p>
            <p>
              {inspection.total_images} image{inspection.total_images === 1 ? "" : "s"} will be processed. Results are saved as
              defect records marked <span className="font-semibold text-amber-300">DEMO</span>.
            </p>
          </div>
        }
        onConfirm={() => run.mutate(undefined, { onSettled: () => setConfirmRun(false) })}
      />
      <ConfirmDialog
        open={confirmComplete}
        onOpenChange={setConfirmComplete}
        tone="primary"
        title="Complete without diagnostics?"
        confirmLabel="Mark complete"
        loading={transition.isPending}
        description="The inspection will be closed without running diagnostics. Images can no longer be uploaded and diagnostics cannot be run afterwards."
        onConfirm={() => transition.mutate("complete", { onSettled: () => setConfirmComplete(false) })}
      />
    </>
  );
}

export default function InspectionDetailPage() {
  const { inspectionId } = useParams();
  const id = Number(inspectionId);
  const { can } = useAuth();
  const q = useInspection(id);

  if (q.isLoading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-1/3" />
        <Skeleton className="h-20 w-full" />
        <div className="grid gap-4 sm:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      </div>
    );
  }
  if (q.isError || !q.data) {
    const notFound = axios.isAxiosError(q.error) && q.error.response?.status === 404;
    return notFound || !Number.isFinite(id) ? (
      <EmptyState
        icon={FileSearch}
        title="Inspection not found"
        description="It may have been deleted together with its plant."
        action={
          <Button asChild variant="outline">
            <Link to="/inspections">Back to inspections</Link>
          </Button>
        }
      />
    ) : (
      <ErrorState error={q.error} onRetry={() => q.refetch()} />
    );
  }

  const insp = q.data;
  const severityTotal = SEVERITIES.reduce((n, s) => n + (insp.defects_by_severity[s] ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumb={{ label: "Inspections", to: "/inspections" }}
        title={insp.title}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to={`/plants/${insp.plant.id}`} className="text-primary hover:underline">
              {insp.plant.name}
            </Link>
            <span>{INSPECTION_TYPE_LABEL[insp.inspection_type]}</span>
            <span>{formatDate(insp.inspection_date)}</span>
            <InspectionStatusBadge status={insp.status} />
            {insp.has_simulated_results && <DemoBadge label="SIMULATED RESULTS" />}
          </span>
        }
        actions={<Actions inspection={insp} />}
      />

      {insp.description && <p className="-mt-3 max-w-3xl text-sm text-muted">{insp.description}</p>}

      <WorkflowStepper inspection={insp} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="RGB images" value={insp.images_by_type.RGB ?? 0} icon={<Images />} />
        <StatTile label="Thermal images" value={insp.images_by_type.THERMAL ?? 0} icon={<ScanSearch />} />
        <StatTile
          label="Defect records"
          value={insp.total_defects}
          icon={<Bug />}
          tone={insp.total_defects ? "warning" : "default"}
          hint={insp.has_simulated_results ? "Includes simulated (demo) records" : undefined}
        />
        <div className="rounded-lg border border-border bg-surface p-4">
          <span className="text-xs font-medium text-muted">Severity summary</span>
          {severityTotal === 0 ? (
            <p className="mt-3 text-sm text-subtle">No defects</p>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SEVERITIES.filter((s) => insp.defects_by_severity[s]).map((s) => (
                <span key={s} className="flex items-center gap-1 text-sm tabular-nums">
                  <SeverityBadge severity={s} />
                  {insp.defects_by_severity[s]}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {can("image:upload") && <ImageUploader inspection={insp} />}
      <ImageGallery inspection={insp} />
      <DiagnosticsCard inspectionId={insp.id} />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Detected defects</h2>
        {insp.has_simulated_results && <DemoNotice />}
        <Card>
          <DefectsTable fixedFilters={{ inspection_id: insp.id }} hideColumns={["plant", "inspection"]} />
        </Card>
      </section>
    </div>
  );
}

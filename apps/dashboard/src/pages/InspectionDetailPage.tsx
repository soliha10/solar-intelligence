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
import type { InspectionDetail, InspectionStatus, RunStatus } from "@si/contracts/api";
import { cn } from "@/utils/cn";
import { formatDate, formatDateTime } from "@/utils/format";
import { INSPECTION_STATUS_LABEL, INSPECTION_TYPE_LABEL, SEVERITIES } from "@si/twin-core/utils/labels";
import { t, type MessageKey } from "@/i18n";

const RUN_STATUS_KEY: Record<RunStatus, MessageKey> = {
  RUNNING: "page.inspectionDetail.run.running",
  SUCCEEDED: "page.inspectionDetail.run.succeeded",
  FAILED: "page.inspectionDetail.run.failed",
};

const STEPS: InspectionStatus[] = ["PLANNED", "IN_PROGRESS", "PROCESSING", "COMPLETED"];

function WorkflowStepper({ inspection }: { inspection: InspectionDetail }) {
  const failed = inspection.status === "FAILED";
  // A failed run happened at the PROCESSING step.
  const currentIndex = failed ? 2 : STEPS.indexOf(inspection.status);
  return (
    <Card>
      <CardBody>
        <ol className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-0" aria-label={t("page.inspectionDetail.steps")}>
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
                  {isFailed ? t("page.inspectionDetail.run.failed") : INSPECTION_STATUS_LABEL[step]}
                </span>
                {i < STEPS.length - 1 && <span className="mx-3 hidden h-px flex-1 bg-border sm:block" aria-hidden />}
              </li>
            );
          })}
        </ol>
        {failed && (
          <p className="mt-3 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-red-300" role="alert">
            {inspection.latest_run?.error_message
              ? t("page.inspectionDetail.failedWithMessage", { message: inspection.latest_run.error_message })
              : t("page.inspectionDetail.failed")}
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
        title={t("page.inspectionDetail.diag.title")}
        description={t("page.inspectionDetail.diag.description")}
        action={
          q.data &&
          (q.data.provider_is_simulated ? (
            <DemoBadge label={t("page.inspectionDetail.diag.simulatedProvider")} />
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
              <span className="text-subtle">{t("page.inspectionDetail.diag.activeProvider")}</span>{" "}
              <span className="font-mono text-xs">{q.data.provider}</span>
              {q.data.provider_is_simulated && <span className="text-muted"> {t("page.inspectionDetail.diag.simNote")}</span>}
            </p>
            {q.data.disclaimer && <p className="text-xs text-amber-300/90">{q.data.disclaimer}</p>}
          </CardBody>
          {q.data.runs.length === 0 ? (
            <EmptyState icon={Cpu} title={t("page.inspectionDetail.diag.never")} className="py-6" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>{t("page.inspectionDetail.col.run")}</Th>
                  <Th>{t("page.inspectionDetail.col.provider")}</Th>
                  <Th>{t("page.common.status")}</Th>
                  <Th className="text-right">{t("page.ai.captures.title")}</Th>
                  <Th className="text-right">{t("nav.defects")}</Th>
                  <Th>{t("page.missions.col.started")}</Th>
                  <Th>{t("page.missionDetail.completedAt")}</Th>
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
                        {RUN_STATUS_KEY[r.status] ? t(RUN_STATUS_KEY[r.status]) : r.status}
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
      ? t("page.inspectionDetail.reason.completed")
      : status === "PROCESSING"
        ? t("page.inspectionDetail.reason.processing")
        : inspection.total_images === 0
          ? t("page.inspectionDetail.reason.noImages")
          : status === "PLANNED"
            ? t("page.inspectionDetail.reason.planned")
            : "";

  const runButton = (
    <Button onClick={() => setConfirmRun(true)} disabled={!canRun} loading={run.isPending || status === "PROCESSING"}>
      {!run.isPending && status !== "PROCESSING" && <Sparkles />}
      {t("page.inspectionDetail.runDemo")}
    </Button>
  );

  return (
    <>
      {can("inspection:write") && editable && (
        <Button variant="outline" onClick={() => setEditOpen(true)}>
          <Pencil /> {t("page.common.edit")}
        </Button>
      )}
      {can("inspection:write") && status === "PLANNED" && (
        <Button variant="secondary" onClick={() => transition.mutate("start")} loading={transition.isPending}>
          {!transition.isPending && <Play />} {t("page.inspectionDetail.start")}
        </Button>
      )}
      {can("inspection:write") && status === "IN_PROGRESS" && (
        <Button variant="secondary" onClick={() => setConfirmComplete(true)}>
          <CheckCheck /> {t("page.inspectionDetail.complete")}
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
        title={t("page.inspectionDetail.runConfirm.title")}
        confirmLabel={t("page.inspectionDetail.runDemo")}
        loading={run.isPending}
        description={
          <div className="space-y-2">
            <p className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-amber-200">{t("page.inspectionDetail.demoWarning")}</p>
            <p>
              {t("page.inspectionDetail.runConfirm.body", { n: inspection.total_images })}{" "}
              <span className="font-semibold text-amber-300">{t("comp.demoBadge.label")}</span>.
            </p>
          </div>
        }
        onConfirm={() => run.mutate(undefined, { onSettled: () => setConfirmRun(false) })}
      />
      <ConfirmDialog
        open={confirmComplete}
        onOpenChange={setConfirmComplete}
        tone="primary"
        title={t("page.inspectionDetail.completeConfirm.title")}
        confirmLabel={t("page.inspectionDetail.complete")}
        loading={transition.isPending}
        description={t("page.inspectionDetail.completeConfirm.description")}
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
        title={t("page.inspectionDetail.notFound.title")}
        description={t("page.inspectionDetail.notFound.description")}
        action={
          <Button asChild variant="outline">
            <Link to="/inspections">{t("page.inspectionDetail.notFound.back")}</Link>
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
        breadcrumb={{ label: t("nav.inspections"), to: "/inspections" }}
        title={insp.title}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Link to={`/plants/${insp.plant.id}`} className="text-primary hover:underline">
              {insp.plant.name}
            </Link>
            <span>{INSPECTION_TYPE_LABEL[insp.inspection_type]}</span>
            <span>{formatDate(insp.inspection_date)}</span>
            <InspectionStatusBadge status={insp.status} />
            {insp.has_simulated_results && <DemoBadge label={t("page.inspectionDetail.simulatedResults")} />}
          </span>
        }
        actions={<Actions inspection={insp} />}
      />

      {insp.description && <p className="-mt-3 max-w-3xl text-sm text-muted">{insp.description}</p>}

      <WorkflowStepper inspection={insp} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label={t("page.inspectionDetail.stat.rgb")} value={insp.images_by_type.RGB ?? 0} icon={<Images />} />
        <StatTile label={t("page.inspectionDetail.stat.thermal")} value={insp.images_by_type.THERMAL ?? 0} icon={<ScanSearch />} />
        <StatTile
          label={t("page.dashboard.stat.defects")}
          value={insp.total_defects}
          icon={<Bug />}
          tone={insp.total_defects ? "danger" : insp.status === "COMPLETED" ? "success" : "default"}
          hint={insp.has_simulated_results ? t("page.inspectionDetail.stat.includesDemo") : undefined}
        />
        <div className="rounded-lg border border-border bg-surface p-4">
          <span className="text-xs font-medium text-muted">{t("page.inspectionDetail.severitySummary")}</span>
          {severityTotal === 0 ? (
            <p className="mt-3 text-sm text-subtle">{t("page.inspectionDetail.noDefects")}</p>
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
        <h2 className="text-sm font-semibold">{t("page.inspectionDetail.detectedDefects")}</h2>
        {insp.has_simulated_results && <DemoNotice />}
        <Card>
          <DefectsTable fixedFilters={{ inspection_id: insp.id }} hideColumns={["plant", "inspection"]} />
        </Card>
      </section>
    </div>
  );
}

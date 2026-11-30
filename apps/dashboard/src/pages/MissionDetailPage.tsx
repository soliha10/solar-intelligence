import { Box, CircleStop, House, Pause, Play, RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { DetailList, PageHeader, StatTile } from "@/components/common/layout-parts";
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardBody, CardHeader, Skeleton, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { CaptureViewer } from "@/features/ai/CaptureViewer";
import { useAuth } from "@/features/auth/AuthContext";
import { MissionStatusBadge } from "@/features/missions/MissionStatusBadge";
import { GenerateReportButton } from "@/features/reports/GenerateReportButton";
import { useCaptures, useMission, useMissionAction } from "@/hooks/missionQueries";
import type { MissionDetail, Waypoint, WaypointKind } from "@si/contracts/twin";
import { IMAGE_TYPE_LABEL } from "@si/twin-core/utils/labels";
import { formatDateTime } from "@/utils/format";
import { t, type MessageKey } from "@/i18n";

const WP_COLOR: Record<Waypoint["status"], string> = {
  PENDING: "#5d6b82",
  REACHED: "#38bdf8",
  CAPTURED: "#22c55e",
  FAILED: "#ef4444",
  SKIPPED: "#8b98ad",
};

const WP_STATUS_KEY: Record<Waypoint["status"], MessageKey> = {
  PENDING: "page.missionDetail.wp.pending",
  REACHED: "page.missionDetail.wp.reached",
  CAPTURED: "page.missionDetail.wp.captured",
  FAILED: "page.missionDetail.wp.failed",
  SKIPPED: "page.missionDetail.wp.skipped",
};
const wpStatusLabel = (s: Waypoint["status"]) => (WP_STATUS_KEY[s] ? t(WP_STATUS_KEY[s]) : s);

const WP_KIND_KEY: Record<WaypointKind, MessageKey> = {
  HOME: "page.missionDetail.kind.home",
  TAKEOFF: "page.missionDetail.kind.takeoff",
  TRANSIT: "page.missionDetail.kind.transit",
  INSPECT: "page.missionDetail.kind.inspect",
  RETURN: "page.missionDetail.kind.return",
  LAND: "page.missionDetail.kind.land",
};
const wpKindLabel = (k: WaypointKind) => (WP_KIND_KEY[k] ? t(WP_KIND_KEY[k]) : k);

/** Top-down (X/Z) plot of the planned route; INSPECT waypoints coloured by status. */
function RouteMap({ mission }: { mission: MissionDetail }) {
  const pts = mission.waypoints;
  const bounds = useMemo(() => {
    const xs = pts.map((w) => w.position[0]);
    const zs = pts.map((w) => w.position[2]);
    return { x0: Math.min(...xs) - 2, x1: Math.max(...xs) + 2, z0: Math.min(...zs) - 2, z1: Math.max(...zs) + 2 };
  }, [pts]);
  const w = bounds.x1 - bounds.x0;
  const h = bounds.z1 - bounds.z0;
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p.position[0] - bounds.x0},${p.position[2] - bounds.z0}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-72 w-full rounded-md border border-border bg-surface-2" role="img" aria-label={t("page.missionDetail.routeAria")}>
      <path d={path} fill="none" stroke="#2e3c55" strokeWidth={0.25} strokeDasharray="0.6 0.4" />
      {pts.map((p) =>
        p.kind === "INSPECT" ? (
          <circle key={p.id} cx={p.position[0] - bounds.x0} cy={p.position[2] - bounds.z0} r={0.38} fill={WP_COLOR[p.status]}>
            <title>{`${p.panel_code} - ${wpStatusLabel(p.status)}`}</title>
          </circle>
        ) : p.kind === "HOME" ? (
          <rect key={p.id} x={p.position[0] - bounds.x0 - 1} y={p.position[2] - bounds.z0 - 1} width={2} height={2} fill="none" stroke="#e6ebf2" strokeWidth={0.2}>
            <title>{t("page.missionDetail.homePad")}</title>
          </rect>
        ) : null,
      )}
      {mission.telemetry && (
        <circle cx={mission.telemetry.position[0] - bounds.x0} cy={mission.telemetry.position[2] - bounds.z0} r={0.7} fill="none" stroke="#facc15" strokeWidth={0.25}>
          <title>{t("page.missionDetail.lastPosition")}</title>
        </circle>
      )}
    </svg>
  );
}

export default function MissionDetailPage() {
  const id = Number(useParams().missionId);
  const navigate = useNavigate();
  const { can } = useAuth();
  const { data: m, isLoading, error, refetch } = useMission(id);
  const action = useMissionAction(id);
  const live = !!m && ["RUNNING", "PAUSED", "RETURNING"].includes(m.status);
  const captures = useCaptures({ mission_id: id, with_detections: true, page_size: 8 }, live);

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (error || !m) return <ErrorState error={error} onRetry={() => refetch()} />;

  const twinUrl = `/plants/${m.plant_id}/twin?mission=${m.id}`;
  const inspects = m.waypoints.filter((w) => w.kind === "INSPECT");
  const counts = inspects.reduce<Record<string, number>>((acc, w) => ((acc[w.status] = (acc[w.status] ?? 0) + 1), acc), {});
  const canRun = can("mission:run");

  return (
    <>
      <PageHeader
        breadcrumb={{ label: t("nav.missions"), to: "/missions" }}
        title={
          <span className="flex items-center gap-3">
            {m.code} <MissionStatusBadge status={m.status} /> <Badge tone="warning">{t("page.missionDetail.simulation")}</Badge>
          </span>
        }
        description={t("page.missionDetail.subtitle", { plant: m.plant_name, rows: m.rows.join(", "), altitude: m.altitude, speed: m.speed })}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to={twinUrl}>
                <Box /> {t("page.missionDetail.open3d")}
              </Link>
            </Button>
            {canRun && m.status === "PLANNED" && (
              <Button onClick={() => navigate(`${twinUrl}&autostart=1`)}>
                <Play /> {t("page.missionDetail.startInTwin")}
              </Button>
            )}
            {canRun && m.status === "RUNNING" && (
              <Button variant="secondary" loading={action.isPending} onClick={() => action.mutate("pause")}>
                <Pause /> {t("page.missionDetail.pause")}
              </Button>
            )}
            {canRun && m.status === "PAUSED" && (
              <Button loading={action.isPending} onClick={() => action.mutate("resume")}>
                <Play /> {t("page.missionDetail.resume")}
              </Button>
            )}
            {canRun && (m.status === "RUNNING" || m.status === "PAUSED") && (
              <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate("return-home")}>
                <House /> {t("page.missionDetail.returnHome")}
              </Button>
            )}
            {canRun && live && (
              <Button variant="danger" disabled={action.isPending} onClick={() => action.mutate("stop")}>
                <CircleStop /> {t("page.missionDetail.stop")}
              </Button>
            )}
            {canRun && ["COMPLETED", "ABORTED", "FAILED"].includes(m.status) && (
              <Button variant="secondary" loading={action.isPending}
                onClick={() => action.mutate("restart", { onSuccess: (n) => navigate(`/plants/${n.plant_id}/twin?mission=${n.id}&autostart=1`) })}>
                <RotateCcw /> {t("page.missionDetail.restart")}
              </Button>
            )}
            {m.inspection_id && !live && <GenerateReportButton inspectionId={m.inspection_id} />}
          </>
        }
      />
      {live && (
        <DemoNotice className="mb-5">
          {t("page.missionDetail.liveNote.before")} <Link className="underline" to={twinUrl}>{t("page.missionDetail.liveNote.link")}</Link>{" "}
          {t("page.missionDetail.liveNote.after")}
        </DemoNotice>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile
          label={t("page.missionDetail.stat.scanned")}
          value={`${m.scanned_panels} / ${m.total_panels}`}
          tone={m.status === "COMPLETED" && m.scanned_panels >= m.total_panels ? "success" : m.status === "FAILED" || m.status === "ABORTED" ? "danger" : "default"}
        />
        <StatTile label={t("page.missionDetail.stat.defects")} value={m.defects_found} tone={m.defects_found ? "danger" : m.status === "COMPLETED" ? "success" : "default"} />
        <StatTile label={t("page.missionDetail.waypoints")} value={m.waypoints.length} hint={t("page.missionDetail.stat.wpHint", { captured: counts.CAPTURED ?? 0, failed: counts.FAILED ?? 0, skipped: counts.SKIPPED ?? 0 })} />
        <StatTile label={t("page.missionDetail.stat.battery")} value={m.telemetry ? `${Math.round(m.telemetry.battery_pct)}%` : "-"} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader title={t("page.missionDetail.route.title")} description={t("page.missionDetail.route.legend")} />
          <CardBody>
            <RouteMap mission={m} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title={t("page.missionDetail.info")} />
          <CardBody>
            <DetailList
              items={[
                { label: t("page.missions.col.drone"), value: `${m.drone.name} - ${m.drone.model}` },
                { label: t("page.missionDetail.serial"), value: m.drone.serial_number },
                { label: t("page.missionDetail.createdBy"), value: m.created_by?.full_name ?? "-" },
                { label: t("page.missionDetail.createdAt"), value: formatDateTime(m.created_at) },
                { label: t("page.missions.col.started"), value: formatDateTime(m.started_at) },
                { label: t("page.missionDetail.completedAt"), value: formatDateTime(m.completed_at) },
                {
                  label: t("page.reports.modal.inspection"),
                  value: m.inspection_id ? <Link className="text-primary hover:underline" to={`/inspections/${m.inspection_id}`}>#{m.inspection_id}</Link> : t("page.missionDetail.inspectionOnStart"),
                },
                { label: t("page.missionDetail.lastTelemetry"), value: m.telemetry ? formatDateTime(m.telemetry.updated_at ?? null) : "-" },
              ]}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title={t("page.missionDetail.captures")} action={<Button asChild variant="ghost" size="sm"><Link to="/ai">{t("nav.ai")}</Link></Button>} />
        <CardBody>
          {!captures.data?.items.length ? (
            <EmptyState title={t("page.missionDetail.noDetections")} />
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {captures.data.items.map((c) => (
                <figure key={c.id}>
                  <CaptureViewer capture={c} showLabels={false} />
                  <figcaption className="mt-1 text-xs text-muted">
                    {c.panel_code} · {IMAGE_TYPE_LABEL[c.image_type] ?? c.image_type} · {c.detections.filter((d) => d.kept).map((d) => d.class_name).join(", ") || t("page.missionDetail.noneOnPanel")}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader title={t("page.missionDetail.waypoints")} description={t("page.missionDetail.waypointsTotal", { n: m.waypoints.length })} />
        <div className="max-h-96 overflow-y-auto">
          <Table>
            <thead>
              <tr>
                <Th>#</Th>
                <Th>{t("page.missionDetail.col.type")}</Th>
                <Th>{t("page.twin.tab.panel")}</Th>
                <Th>{t("page.missionDetail.col.position")}</Th>
                <Th>{t("page.common.status")}</Th>
              </tr>
            </thead>
            <tbody>
              {m.waypoints.map((w) => (
                <Tr key={w.id}>
                  <Td className="tabular-nums text-muted">{w.seq}</Td>
                  <Td className="text-xs">{wpKindLabel(w.kind)}</Td>
                  <Td className="font-mono text-xs">{w.panel_code ?? "-"}</Td>
                  <Td className="font-mono text-xs text-muted">{w.position.map((v) => v.toFixed(1)).join(", ")}</Td>
                  <Td>
                    <span className="text-xs" style={{ color: WP_COLOR[w.status] }}>{wpStatusLabel(w.status)}</span>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>
    </>
  );
}

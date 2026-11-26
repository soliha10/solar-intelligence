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
import type { MissionDetail, Waypoint } from "@/types/twin";
import { formatDateTime } from "@/utils/format";

const WP_COLOR: Record<Waypoint["status"], string> = {
  PENDING: "#5d6b82",
  REACHED: "#38bdf8",
  CAPTURED: "#22c55e",
  FAILED: "#ef4444",
  SKIPPED: "#8b98ad",
};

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
    <svg viewBox={`0 0 ${w} ${h}`} className="h-72 w-full rounded-md border border-border bg-surface-2" role="img" aria-label="Mission route, top-down view">
      <path d={path} fill="none" stroke="#2e3c55" strokeWidth={0.25} strokeDasharray="0.6 0.4" />
      {pts.map((p) =>
        p.kind === "INSPECT" ? (
          <circle key={p.id} cx={p.position[0] - bounds.x0} cy={p.position[2] - bounds.z0} r={0.38} fill={WP_COLOR[p.status]}>
            <title>{`${p.panel_code} — ${p.status}`}</title>
          </circle>
        ) : p.kind === "HOME" ? (
          <rect key={p.id} x={p.position[0] - bounds.x0 - 1} y={p.position[2] - bounds.z0 - 1} width={2} height={2} fill="none" stroke="#e6ebf2" strokeWidth={0.2}>
            <title>Home / landing pad</title>
          </rect>
        ) : null,
      )}
      {mission.telemetry && (
        <circle cx={mission.telemetry.position[0] - bounds.x0} cy={mission.telemetry.position[2] - bounds.z0} r={0.7} fill="none" stroke="#facc15" strokeWidth={0.25}>
          <title>Last reported drone position</title>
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
        breadcrumb={{ label: "Drone missions", to: "/missions" }}
        title={
          <span className="flex items-center gap-3">
            {m.code} <MissionStatusBadge status={m.status} /> <Badge tone="warning">SIMULATED</Badge>
          </span>
        }
        description={`${m.plant_name} · rows ${m.rows.join(", ")} · ${m.altitude} m · ${m.speed} m/s`}
        actions={
          <>
            <Button asChild variant="secondary">
              <Link to={twinUrl}>
                <Box /> Open live 3D view
              </Link>
            </Button>
            {canRun && m.status === "PLANNED" && (
              <Button onClick={() => navigate(`${twinUrl}&autostart=1`)}>
                <Play /> Start in 3D twin
              </Button>
            )}
            {canRun && m.status === "RUNNING" && (
              <Button variant="secondary" loading={action.isPending} onClick={() => action.mutate("pause")}>
                <Pause /> Pause
              </Button>
            )}
            {canRun && m.status === "PAUSED" && (
              <Button loading={action.isPending} onClick={() => action.mutate("resume")}>
                <Play /> Resume
              </Button>
            )}
            {canRun && (m.status === "RUNNING" || m.status === "PAUSED") && (
              <Button variant="secondary" disabled={action.isPending} onClick={() => action.mutate("return-home")}>
                <House /> Return to home
              </Button>
            )}
            {canRun && live && (
              <Button variant="danger" disabled={action.isPending} onClick={() => action.mutate("stop")}>
                <CircleStop /> Stop
              </Button>
            )}
            {canRun && ["COMPLETED", "ABORTED", "FAILED"].includes(m.status) && (
              <Button variant="secondary" loading={action.isPending}
                onClick={() => action.mutate("restart", { onSuccess: (n) => navigate(`/plants/${n.plant_id}/twin?mission=${n.id}&autostart=1`) })}>
                <RotateCcw /> Restart mission
              </Button>
            )}
            {m.inspection_id && !live && <GenerateReportButton inspectionId={m.inspection_id} />}
          </>
        }
      />
      {live && (
        <DemoNotice className="mb-5">
          The flight is executed by the browser-based simulator in the 3D twin. Keep the <Link className="underline" to={twinUrl}>live 3D view</Link> open
          while the mission runs; controls here change the mission state and the simulator follows it.
        </DemoNotice>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Panels inspected" value={`${m.scanned_panels} / ${m.total_panels}`} />
        <StatTile label="Defects found" value={m.defects_found} tone={m.defects_found ? "warning" : "default"} />
        <StatTile label="Waypoints" value={m.waypoints.length} hint={`${counts.CAPTURED ?? 0} captured · ${counts.FAILED ?? 0} failed · ${counts.SKIPPED ?? 0} skipped`} />
        <StatTile label="Battery (sim.)" value={m.telemetry ? `${Math.round(m.telemetry.battery_pct)}%` : "—"} />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader title="Route (top-down)" description="Green: captured · blue: reached · gray: pending · red: failed" />
          <CardBody>
            <RouteMap mission={m} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Mission information" />
          <CardBody>
            <DetailList
              items={[
                { label: "Drone", value: `${m.drone.name} — ${m.drone.model}` },
                { label: "Serial", value: m.drone.serial_number },
                { label: "Created by", value: m.created_by?.full_name ?? "—" },
                { label: "Created", value: formatDateTime(m.created_at) },
                { label: "Started", value: formatDateTime(m.started_at) },
                { label: "Finished", value: formatDateTime(m.completed_at) },
                {
                  label: "Inspection",
                  value: m.inspection_id ? <Link className="text-primary hover:underline" to={`/inspections/${m.inspection_id}`}>#{m.inspection_id}</Link> : "Created on start",
                },
                { label: "Last telemetry", value: m.telemetry ? formatDateTime(m.telemetry.updated_at ?? null) : "—" },
              ]}
            />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-5">
        <CardHeader title="Captures with detections" action={<Button asChild variant="ghost" size="sm"><Link to="/ai">AI diagnostics</Link></Button>} />
        <CardBody>
          {!captures.data?.items.length ? (
            <EmptyState title="No detections yet" />
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {captures.data.items.map((c) => (
                <figure key={c.id}>
                  <CaptureViewer capture={c} showLabels={false} />
                  <figcaption className="mt-1 text-xs text-muted">
                    {c.panel_code} · {c.image_type} · {c.detections.filter((d) => d.kept).map((d) => d.class_name).join(", ") || "none on panel"}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader title="Waypoints" description={`${m.waypoints.length} waypoints`} />
        <div className="max-h-96 overflow-y-auto">
          <Table>
            <thead>
              <tr>
                <Th>#</Th>
                <Th>Kind</Th>
                <Th>Panel</Th>
                <Th>Position (x, y, z)</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {m.waypoints.map((w) => (
                <Tr key={w.id}>
                  <Td className="tabular-nums text-muted">{w.seq}</Td>
                  <Td className="text-xs">{w.kind}</Td>
                  <Td className="font-mono text-xs">{w.panel_code ?? "—"}</Td>
                  <Td className="font-mono text-xs text-muted">{w.position.map((v) => v.toFixed(1)).join(", ")}</Td>
                  <Td>
                    <span className="text-xs" style={{ color: WP_COLOR[w.status] }}>{w.status}</span>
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

import { Badge, type BadgeTone } from "@/components/ui/primitives";
import { useTwinStore } from "@/store/twinStore";
import type { MissionDetail, MissionStatus } from "@/types/twin";

const STATUS_TONE: Record<MissionStatus, BadgeTone> = {
  PLANNED: "neutral",
  RUNNING: "success",
  PAUSED: "warning",
  RETURNING: "info",
  COMPLETED: "success",
  ABORTED: "danger",
  FAILED: "danger",
};

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{status.charAt(0) + status.slice(1).toLowerCase()}</Badge>;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? `${m} min ${s.toString().padStart(2, "0")} s` : `${s} s`;
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-3 py-2">
      <p className="text-[10px] uppercase tracking-wide text-subtle">{label}</p>
      <p className="mt-0.5 font-mono text-sm tabular-nums text-foreground">{value}</p>
    </div>
  );
}

export function TelemetryHud({ mission }: { mission: MissionDetail }) {
  const telemetry = useTwinStore((s) => s.telemetry);
  const local = useTwinStore((s) => s.local);
  const terminal = ["COMPLETED", "ABORTED", "FAILED"].includes(mission.status);
  const progress = mission.status === "COMPLETED" ? 1 : local?.progress ?? (mission.total_panels ? mission.scanned_panels / mission.total_panels : 0);
  const seq = telemetry?.waypoint_seq ?? mission.current_waypoint_seq;
  const current = mission.waypoints.find((w) => w.seq === seq);
  const row = current?.panel_code?.match(/^PANEL-([A-Z])/)?.[1];
  const scanned = Math.max(telemetry?.scanned_panels ?? 0, mission.scanned_panels);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MissionStatusBadge status={mission.status} />
          <span className="font-mono text-xs text-muted">{mission.code}</span>
        </div>
        {local && !terminal && <span className="text-[11px] text-subtle">phase: {local.phase.toLowerCase()}</span>}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>Mission progress</span>
          <span className="tabular-nums">{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Current row" value={row ?? (current ? current.kind.toLowerCase() : "—")} />
        <Stat label="Scanned" value={`${scanned}/${mission.total_panels}`} />
        <Stat label="Defects" value={mission.defects_found} />
        <Stat label="Altitude" value={telemetry ? `${telemetry.altitude.toFixed(1)} m` : "—"} />
        <Stat label="Speed" value={telemetry ? `${telemetry.speed.toFixed(1)} m/s` : "—"} />
        <Stat label="Heading" value={telemetry ? `${Math.round(telemetry.heading_deg)}°` : "—"} />
        <Stat label="Battery (sim.)" value={telemetry ? `${telemetry.battery_pct.toFixed(0)}%` : "—"} />
        <Stat label="ETA" value={terminal ? "—" : formatEta(local?.etaSeconds ?? 0)} />
        <Stat label="Waypoint" value={`${seq}/${mission.waypoints.length ? mission.waypoints.length - 1 : 0}`} />
      </div>
    </div>
  );
}

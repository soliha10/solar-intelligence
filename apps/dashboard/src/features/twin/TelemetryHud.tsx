import { useEffect, useRef, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/primitives";
import { OUTCOME_TONE, type OutcomeTone } from "@/components/common/tone";
import { cn } from "@/utils/cn";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { MissionDetail, MissionStatus, Telemetry, Vec3, WaypointKind } from "@si/contracts/twin";
import { MISSION_STATUS_LABEL } from "@/features/missions/MissionStatusBadge";
import { t, useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { localized } from "@si/twin-core/i18n";

/** Drone phases, same wording as apps/drone-sim. */
const PHASE_LABEL: Record<string, string> = localized({
  IDLE: { ru: "на площадке", uz: "maydonchada", en: "on the pad" },
  FLYING: { ru: "полёт по маршруту", uz: "marshrut bo'yicha parvoz", en: "flying the route" },
  CAPTURING: { ru: "съёмка панели RGB + ИК", uz: "panelni RGB + IQ suratga olish", en: "capturing panel RGB + IR" },
  PAUSED: { ru: "пауза", uz: "pauza", en: "paused" },
  RETURNING: { ru: "возврат на базу", uz: "bazaga qaytish", en: "returning home" },
  ABORTING: { ru: "аварийный возврат", uz: "favqulodda qaytish", en: "emergency return" },
  COMPLETED: { ru: "посадка выполнена", uz: "qo'nish bajarildi", en: "landed" },
  ABORTED: { ru: "прервано", uz: "to'xtatildi", en: "aborted" },
});

const WAYPOINT_KIND_LABEL: Record<WaypointKind, string> = localized<WaypointKind>({
  HOME: { ru: "база", uz: "baza", en: "home" },
  TAKEOFF: { ru: "взлёт", uz: "ko'tarilish", en: "takeoff" },
  TRANSIT: { ru: "переход", uz: "o'tish", en: "transit" },
  INSPECT: { ru: "инспекция", uz: "inspeksiya", en: "inspection" },
  RETURN: { ru: "возврат", uz: "qaytish", en: "return" },
  LAND: { ru: "посадка", uz: "qo'nish", en: "landing" },
});

const STATUS_TONE: Record<MissionStatus, BadgeTone> = {
  PLANNED: "neutral",
  RUNNING: "info",
  PAUSED: "warning",
  RETURNING: "info",
  COMPLETED: "success",
  ABORTED: "danger",
  FAILED: "danger",
};

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{MISSION_STATUS_LABEL[status]}</Badge>;
}

export function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "-";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m ? t("twin.hud.eta", { m, s: s.toString().padStart(2, "0") }) : t("twin.hud.etaSec", { s });
}

/** Seconds the drone hovers over a panel for the RGB + IR pair (drone-sim capture dwell, approx.). */
const CAPTURE_DWELL_S = 2.5;

const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Route progress and remaining time from the waypoints and the last telemetry, for tabs that do not
 * fly the mission themselves (the dashboard): the flown share of the path, not just scanned panels.
 */
export function routeState(mission: MissionDetail, telemetry: Telemetry | null): { progress: number; eta: number } | null {
  const wps = [...mission.waypoints].sort((a, b) => a.seq - b.seq);
  if (wps.length < 2 || !telemetry) return null;
  let total = 0;
  for (let i = 1; i < wps.length; i++) total += dist(wps[i - 1].position, wps[i].position);
  if (!total) return null;
  const k = Math.max(1, Math.min(wps.length - 1, wps.findIndex((w) => w.seq === telemetry.waypoint_seq)));
  let done = 0;
  for (let i = 1; i < k; i++) done += dist(wps[i - 1].position, wps[i].position);
  // the drone is between waypoint k-1 and its current target k
  const leg = dist(wps[k - 1].position, wps[k].position);
  done += Math.min(leg, dist(wps[k - 1].position, telemetry.position));
  const inspectLeft = wps.slice(k).filter((w) => w.kind === "INSPECT").length;
  const speed = Math.max(0.5, mission.speed);
  return { progress: Math.min(1, done / total), eta: (total - done) / speed + inspectLeft * CAPTURE_DWELL_S };
}

/** Eases a number towards its latest value, so telemetry that arrives once a second moves smoothly. */
function useSmooth(target: number | null, ms = 900): number | null {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (target == null) return setV(null);
    const start = performance.now();
    const a = from.current ?? target;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms);
      const x = a + (target - a) * (1 - (1 - k) ** 3);
      from.current = x;
      setV(x);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

/** Shortest-turn easing for a heading in degrees. */
function useSmoothHeading(target: number | null): number | null {
  const unwrapped = useRef<number | null>(null);
  if (target != null) {
    const prev = unwrapped.current ?? target;
    const d = ((((target - prev) % 360) + 540) % 360) - 180;
    unwrapped.current = prev + d;
  }
  const v = useSmooth(target == null ? null : unwrapped.current);
  return v == null ? null : ((Math.round(v) % 360) + 360) % 360;
}

function Stat({ label, value, tone = "default", flashKey }: { label: string; value: React.ReactNode; tone?: OutcomeTone; flashKey?: string | number }) {
  const c = OUTCOME_TONE[tone];
  return (
    <div className={cn("rounded-md border px-3 py-2", tone === "default" ? "border-border bg-surface-2" : c.card)} data-tone={tone}>
      <p className="text-[10px] uppercase tracking-wide text-subtle">{label}</p>
      <p key={flashKey} className={cn("mt-0.5 rounded font-mono text-sm tabular-nums", flashKey !== undefined && "stat-flash", c.value || "text-foreground")}>
        {value}
      </p>
    </div>
  );
}

export function TelemetryHud({ mission }: { mission: MissionDetail }) {
  const t = useT();
  const telemetry = useTwinStore((s) => s.telemetry);
  const local = useTwinStore((s) => s.local);
  const terminal = ["COMPLETED", "ABORTED", "FAILED"].includes(mission.status);
  const route = local ? null : routeState(mission, telemetry);
  const rawProgress = mission.status === "COMPLETED" ? 1 : local?.progress ?? route?.progress ?? (mission.total_panels ? mission.scanned_panels / mission.total_panels : 0);
  const progress = useSmooth(rawProgress, 600) ?? rawProgress;
  const seq = telemetry?.waypoint_seq ?? mission.current_waypoint_seq;
  const current = mission.waypoints.find((w) => w.seq === seq);
  const row = current?.panel_code?.match(/^PANEL-([A-Z])/)?.[1];
  const failed = mission.waypoints.filter((w) => w.status === "FAILED").length;
  const altitude = useSmooth(telemetry?.altitude ?? null);
  const speed = useSmooth(telemetry?.speed ?? null);
  const heading = useSmoothHeading(telemetry?.heading_deg ?? null);
  const battery = useSmooth(telemetry?.battery_pct ?? null);
  // The remaining time counts down between telemetry updates.
  const etaTarget = terminal ? null : (local?.etaSeconds ?? route?.eta ?? null);
  const [etaNow, setEtaNow] = useState(etaTarget);
  const etaAt = useRef({ v: etaTarget, at: Date.now() });
  useEffect(() => {
    etaAt.current = { v: etaTarget, at: Date.now() };
    setEtaNow(etaTarget);
  }, [etaTarget]);
  useEffect(() => {
    if (terminal || mission.status === "PAUSED") return;
    const id = setInterval(() => {
      const { v, at } = etaAt.current;
      if (v != null) setEtaNow(Math.max(0, v - (Date.now() - at) / 1000));
    }, 500);
    return () => clearInterval(id);
  }, [terminal, mission.status]);
  const phase = local?.phase ?? (mission.status === "PAUSED" ? "PAUSED" : mission.status === "RETURNING" ? "RETURNING" : current?.kind === "INSPECT" ? "CAPTURING" : mission.status === "RUNNING" ? "FLYING" : null);
  const live = !terminal && telemetry !== null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MissionStatusBadge status={mission.status} />
          <span className="font-mono text-xs text-muted">{mission.code}</span>
          {live && (
            <span className="flex items-center gap-1 text-[10px] text-subtle">
              <span className="size-1.5 animate-pulse rounded-full bg-green-400" aria-hidden />
              {t("twin.hud.live")}
            </span>
          )}
        </div>
        {phase && !terminal && <span className="text-[11px] text-subtle">{t("twin.hud.phase", { v: PHASE_LABEL[phase] ?? phase.toLowerCase() })}</span>}
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-muted">
          <span>{t("twin.hud.progress")}</span>
          <span className="tabular-nums">{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={t("twin.hud.progress")}>
          <div className={cn("h-full rounded-full", mission.status === "COMPLETED" ? "bg-success" : "bg-primary")} style={{ width: `${progress * 100}%` }} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={t("twin.hud.row")} value={row ?? (current ? WAYPOINT_KIND_LABEL[current.kind] ?? current.kind.toLowerCase() : "-")} flashKey={row ?? current?.kind} />
        {/* problems are red as soon as there is one; a finished clean mission is green */}
        <Stat label={t("twin.hud.defects")} value={mission.defects_found} flashKey={mission.defects_found} tone={mission.defects_found > 0 ? "danger" : terminal ? "success" : "default"} />
        <Stat label={t("twin.hud.errors")} value={failed} flashKey={failed} tone={failed > 0 ? "danger" : terminal ? "success" : "default"} />
        <Stat label={t("twin.hud.altitude")} value={altitude != null ? t("twin.unit.m", { v: formatNumber(altitude, 1) }) : "-"} />
        <Stat label={t("twin.hud.speed")} value={speed != null ? t("twin.unit.ms", { v: formatNumber(speed, 1) }) : "-"} />
        <Stat label={t("twin.hud.heading")} value={heading != null ? `${heading}°` : "-"} />
        <Stat label={t("twin.hud.battery")} value={battery != null ? `${battery.toFixed(0)}%` : "-"} tone={battery == null ? "default" : battery < 15 ? "danger" : battery < 30 ? "warning" : "default"} />
        <Stat label={t("twin.hud.remaining")} value={terminal || etaNow == null ? "-" : formatEta(etaNow)} />
      </div>
    </div>
  );
}

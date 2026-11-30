// Drone mission lifecycle (app/services/missions.py). The simulated drone flies in the drone-sim tab;
// this module is the source of truth for the mission status and broadcasts every change.
import type { MissionStatus, Telemetry } from "@si/contracts/twin";
import { label, MISSION_ACTION, MISSION_STATUS, quoted } from "../catalog";
import type { Ctx } from "../context";
import { planRoute, ROW_LABELS } from "../geometry";
import { getPlant, missionDetail, missionRead } from "../serialize";
import type { MissionRow } from "../types";
import { byId, conflict, invalid, nextId, notFound, nowIso, todayIso, validationError } from "../util";
import { activeMission, ensureDrone, logActivity } from "./twin";

const TRANSITIONS: Record<string, [MissionStatus[], MissionStatus]> = {
  start: [["PLANNED"], "RUNNING"],
  pause: [["RUNNING"], "PAUSED"],
  resume: [["PAUSED"], "RUNNING"],
  "return-home": [["RUNNING", "PAUSED"], "RETURNING"],
  stop: [["RUNNING", "PAUSED", "RETURNING"], "ABORTED"],
  complete: [["RUNNING", "RETURNING"], "COMPLETED"],
};
export const TERMINAL: MissionStatus[] = ["COMPLETED", "ABORTED", "FAILED"];

export interface MissionCreate {
  plant_id: number;
  rows?: string[] | null;
  panel_ids?: number[] | null;
  altitude?: number;
  speed?: number;
}

export function getMission(ctx: Ctx, id: number): MissionRow {
  const m = byId(ctx.db.missions, id);
  if (!m) throw notFound("Mission");
  return m;
}

export function parseMissionCreate(body: unknown): MissionCreate {
  const b = (body ?? {}) as Record<string, unknown>;
  const issues: { loc: (string | number)[]; msg: string }[] = [];
  if (!Number.isInteger(b.plant_id)) issues.push({ loc: ["body", "plant_id"], msg: "Field required" });
  const altitude = b.altitude === undefined || b.altitude === null ? 8 : Number(b.altitude);
  const speed = b.speed === undefined || b.speed === null ? 4 : Number(b.speed);
  if (!(altitude >= 4 && altitude <= 60)) issues.push({ loc: ["body", "altitude"], msg: "Input should be between 4 and 60" });
  if (!(speed >= 0.5 && speed <= 15)) issues.push({ loc: ["body", "speed"], msg: "Input should be between 0.5 and 15" });
  let rows: string[] | null = null;
  if (Array.isArray(b.rows)) {
    rows = [...new Set((b.rows as string[]).map((r) => String(r).trim().toUpperCase()).filter(Boolean))].sort();
    if (!rows.length) issues.push({ loc: ["body", "rows"], msg: "Value error, Выберите хотя бы один ряд" });
  }
  if (issues.length) throw validationError(issues);
  return { plant_id: b.plant_id as number, rows, panel_ids: Array.isArray(b.panel_ids) ? (b.panel_ids as number[]) : null, altitude, speed };
}

export function createMission(
  ctx: Ctx,
  data: MissionCreate,
  opts: { notifyDroneSim?: boolean; purpose?: MissionRow["purpose"]; targetDefectIds?: number[] | null } = {},
): MissionRow {
  const plant = getPlant(ctx, data.plant_id);
  const labels = [...ROW_LABELS.slice(0, plant.layout_rows)];
  let rows = data.rows ?? labels;
  const unknown = rows.filter((r) => !labels.includes(r));
  if (unknown.length) throw invalid(`Неизвестные ряды для этой СЭС: ${unknown.join(", ")}`);
  const panels = ctx.db.panels.filter((p) => p.plant_id === plant.id);
  if (!panels.length) throw invalid("У этой СЭС нет панелей цифрового двойника");
  let only: Set<string> | undefined;
  if (data.panel_ids?.length) {
    const wanted = new Set(data.panel_ids);
    const chosen = panels.filter((p) => wanted.has(p.id));
    if (chosen.length !== wanted.size) throw invalid("Не все панели принадлежат этой СЭС");
    only = new Set(chosen.map((p) => `${p.row_index}:${p.col_index}`));
    rows = [...new Set(chosen.map((p) => labels[p.row_index]))].sort();
  }
  const drone = ensureDrone(ctx, plant);
  const altitude = data.altitude ?? 8;
  const route = planRoute(plant.layout_rows, plant.layout_panels_per_row, rows.map((r) => labels.indexOf(r)), altitude, only);
  const id = nextId(ctx.db, "missions");
  const mission: MissionRow = {
    id,
    code: `MSN-${String(id).padStart(4, "0")}`,
    plant_id: plant.id,
    drone_id: drone.id,
    status: "PLANNED",
    rows,
    altitude,
    speed: data.speed ?? 4,
    total_panels: route.filter((w) => w.kind === "INSPECT").length,
    scanned_panels: 0,
    defects_found: 0,
    current_waypoint_seq: 0,
    telemetry: null,
    purpose: opts.purpose ?? "INSPECTION",
    target_defect_ids: opts.targetDefectIds ?? null,
    flown_by_server: opts.notifyDroneSim === false,
    started_at: null,
    completed_at: null,
    created_by: ctx.userId,
    created_at: nowIso(),
  };
  ctx.db.missions.push(mission);
  const byKey = new Map(panels.map((p) => [`${p.row_index}:${p.col_index}`, p]));
  route.forEach((wp, seq) => {
    ctx.db.waypoints.push({
      id: nextId(ctx.db, "waypoints"),
      mission_id: mission.id,
      seq,
      kind: wp.kind,
      position: wp.position,
      look_at: wp.look_at,
      panel_id: wp.panel_key ? byKey.get(`${wp.panel_key[0]}:${wp.panel_key[1]}`)?.id ?? null : null,
      status: "PENDING",
    });
  });
  logActivity(ctx, "MISSION", mission.id, "created", { rows, panels: mission.total_panels });
  // The dashboard only plans the mission; the drone simulator receives it and flies it.
  ctx.emit("mission.assigned", missionDetail(ctx, mission), { plant_id: mission.plant_id, drone_sim: !mission.flown_by_server });
  return mission;
}

export function statusEvent(ctx: Ctx, m: MissionRow) {
  ctx.emit("mission.status", missionRead(ctx, m), { plant_id: m.plant_id, mission_id: m.id, drone_sim: !m.flown_by_server });
}

function finaliseInspection(ctx: Ctx, m: MissionRow, now: string) {
  const inspection = ctx.db.inspections.find((i) => i.mission_id === m.id);
  if (!inspection) return;
  inspection.total_images = ctx.db.captures.filter((c) => c.inspection_id === inspection.id).length;
  inspection.total_defects = ctx.db.defects.filter((d) => d.inspection_id === inspection.id).length;
  inspection.status = "COMPLETED";
  inspection.completed_at = now;
  inspection.updated_at = now;
}

export function applyAction(ctx: Ctx, missionId: number, action: string): MissionRow {
  if (action === "restart") return restart(ctx, missionId);
  const rule = TRANSITIONS[action];
  if (!rule) throw invalid(`Неизвестное действие миссии '${action}'`);
  const [allowed, target] = rule;
  const m = getMission(ctx, missionId);
  if (!allowed.includes(m.status))
    throw conflict(`Нельзя ${label(MISSION_ACTION, action)} миссию в статусе ${quoted(MISSION_STATUS, m.status)}`);
  const now = nowIso();
  const drone = byId(ctx.db.drones, m.drone_id)!;
  if (action === "start") {
    const other = activeMission(ctx, m.plant_id);
    if (other && other.id !== m.id) throw conflict(`Миссия ${other.code} уже выполняется на этой СЭС`);
    m.started_at = now;
    drone.status = "FLYING";
    ctx.db.inspections.push({
      id: nextId(ctx.db, "inspections"),
      plant_id: m.plant_id,
      title: `Миссия дрона ${m.code} - ряды ${m.rows.join(", ")}`,
      description: "Автоматическая инспекция СМОДЕЛИРОВАННЫМ дроном (симуляция). Снимки - синтетические рендеры цифрового двойника.",
      inspection_type: "RGB_AND_THERMAL",
      inspection_date: todayIso(),
      status: "IN_PROGRESS",
      total_images: 0,
      total_defects: 0,
      created_by: ctx.userId,
      completed_at: null,
      mission_id: m.id,
      created_at: now,
      updated_at: now,
    });
  } else if (action === "return-home") {
    for (const w of ctx.db.waypoints)
      if (w.mission_id === m.id && (w.kind === "INSPECT" || w.kind === "TRANSIT") && w.status === "PENDING") w.status = "SKIPPED";
  }
  if (TERMINAL.includes(target)) {
    m.completed_at = now;
    drone.status = "IDLE";
    finaliseInspection(ctx, m, now);
    if (target === "COMPLETED")
      for (const w of ctx.db.waypoints) if (w.mission_id === m.id && (w.kind === "RETURN" || w.kind === "LAND")) w.status = "REACHED";
  }
  const previous = m.status;
  m.status = target;
  logActivity(ctx, "MISSION", m.id, action, { from: previous, to: target });
  statusEvent(ctx, m);
  if (TERMINAL.includes(target)) m.flown_by_server = false;
  return m;
}

function restart(ctx: Ctx, missionId: number): MissionRow {
  const old = getMission(ctx, missionId);
  if (!TERMINAL.includes(old.status) && old.status !== "PLANNED") throw conflict("Остановите миссию перед перезапуском");
  return createMission(ctx, { plant_id: old.plant_id, rows: old.rows, altitude: old.altitude, speed: old.speed });
}

export function recordTelemetry(ctx: Ctx, missionId: number, data: Telemetry) {
  const m = getMission(ctx, missionId);
  if (TERMINAL.includes(m.status) || m.status === "PLANNED")
    throw conflict(`Миссия в статусе ${quoted(MISSION_STATUS, m.status)}; телеметрия не принимается`);
  if (data.waypoint_seq < (m.current_waypoint_seq ?? 0)) return; // stale sample: keep the newer state
  const payload = {
    waypoint_seq: data.waypoint_seq,
    position: data.position,
    heading_deg: data.heading_deg,
    altitude: data.altitude,
    speed: data.speed,
    battery_pct: data.battery_pct,
    scanned_panels: data.scanned_panels,
    updated_at: nowIso(),
  };
  m.telemetry = payload;
  m.current_waypoint_seq = data.waypoint_seq;
  for (const w of ctx.db.waypoints)
    if (w.mission_id === m.id && w.seq < data.waypoint_seq && w.status === "PENDING" && w.kind !== "INSPECT") w.status = "REACHED";
  ctx.emit("mission.telemetry", { ...payload, mission_id: m.id }, { mission_id: m.id });
}

export function parseTelemetry(body: unknown): Telemetry {
  const b = (body ?? {}) as Record<string, unknown>;
  const num = (k: string, lo: number, hi: number) => {
    const v = Number(b[k]);
    if (!Number.isFinite(v) || v < lo || v > hi) throw validationError([{ loc: ["body", k], msg: `Input should be between ${lo} and ${hi}` }]);
    return v;
  };
  const pos = b.position;
  if (!Array.isArray(pos) || pos.length !== 3 || pos.some((v) => !Number.isFinite(Number(v))))
    throw validationError([{ loc: ["body", "position"], msg: "Tuple should have 3 items" }]);
  return {
    waypoint_seq: num("waypoint_seq", 0, 1e9),
    position: pos.map(Number) as [number, number, number],
    heading_deg: num("heading_deg", -360, 360),
    altitude: num("altitude", -10, 500),
    speed: num("speed", 0, 100),
    battery_pct: num("battery_pct", 0, 100),
    scanned_panels: num("scanned_panels", 0, 1e9),
  };
}

// Digital twin: panel generation, panel condition, twin payloads (app/services/twin.py).
import type { PanelCondition, PanelDetail, TwinData } from "@si/contracts/twin";
import { OPEN_DEFECT_STATUSES, SEVERITY_RANK } from "../catalog";
import type { Ctx } from "../context";
import { twinGroundTruth, plantEntryByName } from "../fixtures";
import { C, homePosition, panelCode, panelPosition, ROW_LABELS, simulatedCondition } from "../geometry";
import { droneRead, getPlant, missionDetail, panelDefectRead, panelRead } from "../serialize";
import type { ActivityRow, DefectRow, DroneRow, MissionRow, PanelRow, PlantRow } from "../types";
import { byId, conflict, nextId, notFound, nowIso } from "../util";

export const ACTIVE_MISSION = ["RUNNING", "PAUSED", "RETURNING"];

export function logActivity(ctx: Ctx, entity_type: ActivityRow["entity_type"], entity_id: number, action: string, details: Record<string, unknown> | null = null) {
  ctx.db.activity.push({ id: nextId(ctx.db, "activity"), user_id: ctx.userId, entity_type, entity_id, action, details, created_at: nowIso() });
}

/** Ground truth of one panel: exact former-API values for the demo plants, JS generator otherwise. */
function groundTruth(plant: PlantRow, code: string) {
  const entry = plantEntryByName(plant.name);
  const fixed = entry && entry.sim_seed === plant.sim_seed && entry.defect_rate === plant.sim_defect_rate ? twinGroundTruth[entry.key]?.[code] : undefined;
  return structuredClone(fixed ?? simulatedCondition(plant.sim_seed, code, plant.sim_defect_rate));
}

/** (Re)create the panel grid of a plant from its layout. Refused once missions exist. */
export function generatePanels(ctx: Ctx, plant: PlantRow): number {
  if (ctx.db.missions.some((m) => m.plant_id === plant.id))
    throw conflict("Схему цифрового двойника нельзя изменить после выполнения миссий на этой СЭС");
  ctx.db.panels = ctx.db.panels.filter((p) => p.plant_id !== plant.id);
  const rows = plant.layout_rows;
  const cols = plant.layout_panels_per_row;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const code = panelCode(r, c);
      const gt = groundTruth(plant, code);
      ctx.db.panels.push({
        id: nextId(ctx.db, "panels"),
        plant_id: plant.id,
        code,
        row_label: ROW_LABELS[r],
        row_index: r,
        col_index: c,
        position: panelPosition(r, c, rows, cols),
        inspection_status: "NOT_INSPECTED",
        condition: "NOT_INSPECTED",
        last_inspected_at: null,
        sim_condition: gt,
        sim_original: structuredClone(gt),
      });
    }
  }
  ensureDrone(ctx, plant);
  return rows * cols;
}

export function ensureDrone(ctx: Ctx, plant: PlantRow): DroneRow {
  let drone = ctx.db.drones.find((d) => d.plant_id === plant.id);
  if (!drone) {
    drone = {
      id: nextId(ctx.db, "drones"),
      plant_id: plant.id,
      name: `M4TD-${String(plant.id).padStart(2, "0")}`,
      model: "DJI Matrice 4TD + DJI Dock 3 (симуляция)",
      serial_number: `SIM-${String(plant.id).padStart(4, "0")}-01`,
      is_simulated: true,
      status: "IDLE",
    };
    ctx.db.drones.push(drone);
  }
  return drone;
}

export function getPanel(ctx: Ctx, id: number): PanelRow {
  const p = byId(ctx.db.panels, id);
  if (!p) throw notFound("Panel");
  return p;
}

export function conditionFrom(severities: DefectRow["severity"][]): PanelCondition {
  if (!severities.length) return "NORMAL";
  return severities.reduce((a, b) => (SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a));
}

/** Panel condition = worst open defect; NORMAL once inspected with no open defects. */
export function recomputeCondition(ctx: Ctx, panel: PanelRow) {
  if (panel.inspection_status === "NOT_INSPECTED") return;
  const open = ctx.db.defects.filter((d) => d.panel_id === panel.id && OPEN_DEFECT_STATUSES.includes(d.status));
  panel.condition = conditionFrom(open.map((d) => d.severity));
}

/** Recompute a panel's condition after defect changes and notify the twin. */
export function refreshPanel(ctx: Ctx, panelId: number | null) {
  const panel = byId(ctx.db.panels, panelId);
  if (!panel) return;
  recomputeCondition(ctx, panel);
  ctx.emit("panel.updated", panelRead(ctx, panel), { plant_id: panel.plant_id });
}

export function activeMission(ctx: Ctx, plantId: number): MissionRow | undefined {
  return ctx.db.missions
    .filter((m) => m.plant_id === plantId && ACTIVE_MISSION.includes(m.status))
    .sort((a, b) => b.id - a.id)[0];
}

export function listPanels(ctx: Ctx, plantId: number) {
  return ctx.db.panels
    .filter((p) => p.plant_id === plantId)
    .sort((a, b) => a.row_index - b.row_index || a.col_index - b.col_index)
    .map((p) => panelRead(ctx, p));
}

export function twinRead(ctx: Ctx, plantId: number): TwinData {
  const plant = getPlant(ctx, plantId);
  const drone = ensureDrone(ctx, plant);
  const active = activeMission(ctx, plant.id);
  const defects = ctx.db.defects
    .filter((d) => d.plant_id === plant.id && d.panel_id !== null && d.status !== "FALSE_POSITIVE")
    .sort((a, b) => a.id - b.id)
    .map((d) => ({ ...panelDefectRead(ctx, d), panel_id: d.panel_id! }));
  return {
    plant: { id: plant.id, name: plant.name, location_name: plant.location_name, is_demo: plant.is_demo, sim_seed: plant.sim_seed },
    layout: {
      rows: plant.layout_rows,
      panels_per_row: plant.layout_panels_per_row,
      row_labels: [...ROW_LABELS.slice(0, plant.layout_rows)],
      constants: { ...C },
    },
    home: homePosition(plant.layout_rows, plant.layout_panels_per_row),
    panels: listPanels(ctx, plant.id),
    drone: droneRead(drone),
    active_mission: active ? missionDetail(ctx, active) : null,
    defects,
  };
}

export function panelDetail(ctx: Ctx, panelId: number): PanelDetail {
  const panel = getPanel(ctx, panelId);
  const defects = ctx.db.defects.filter((d) => d.panel_id === panel.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const byInspection = new Map<number, DefectRow["severity"][]>();
  for (const d of defects) byInspection.set(d.inspection_id, [...(byInspection.get(d.inspection_id) ?? []), d.severity]);
  const latest = new Map<number, string>();
  for (const c of ctx.db.captures) {
    if (c.panel_id !== panel.id || c.status !== "PROCESSED") continue;
    if ((latest.get(c.inspection_id) ?? "") < c.created_at) latest.set(c.inspection_id, c.created_at);
  }
  const history = [...latest.entries()]
    .sort((a, b) => b[1].localeCompare(a[1]))
    .map(([inspection_id, inspected_at]) => ({
      inspection_id,
      mission_id: byId(ctx.db.inspections, inspection_id)?.mission_id ?? null,
      inspected_at,
      condition: conditionFrom(byInspection.get(inspection_id) ?? []),
    }));
  return { ...panelRead(ctx, panel), plant_id: panel.plant_id, defects: defects.map((d) => panelDefectRead(ctx, d)), history };
}

// Demo seed (app/seed.py + app/demo/history_seed.py): demo accounts, the three fictional plants with
// their digital twins, and 12 months of DEMO inspection history from data/mock/history.json.
// Historical defects are stored with detection_source = DEMO and no confidence.
import type { UserRole } from "@si/contracts/api";
import { HISTORY_RECOMMENDATION, THERMAL_TYPES } from "./catalog";
import type { Ctx } from "./context";
import { catalog, history } from "./fixtures";
import { offsetToLatLon } from "./geometry";
import { createPlant } from "./svc/records";
import { recomputeCondition } from "./svc/twin";
import type { DefectRow, State, TaskRow } from "./types";
import { addMinutes, localAt, nextId, nowIso } from "./util";

export const DEMO_PASSWORD = "admin123";
/** Short demo login: signs in as the administrator (the e-mail addresses keep working too). */
export const DEMO_LOGIN = "admin123";

export const DEMO_USERS: [string, string, UserRole][] = [
  ["Demo Administrator", "admin@solar-intelligence.demo", "ADMIN"],
  ["Dilnoza Karimova", "manager@solar-intelligence.demo", "PLANT_MANAGER"],
  ["Timur Rakhimov", "pilot@solar-intelligence.demo", "DRONE_OPERATOR"],
  ["Aziza Yusupova", "engineer@solar-intelligence.demo", "DIAGNOSTIC_ENGINEER"],
  ["Bekzod Aliyev", "om@solar-intelligence.demo", "OM_SPECIALIST"],
  // Service account used by apps/drone-sim (drone-operator role: flies missions, uploads captures)
  ["Drone Simulator (service)", "drone-sim@solar-intelligence.demo", "DRONE_OPERATOR"],
];

const MONTHS_RU = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];

export function seedUsers(db: State) {
  const existing = new Set(db.users.map((u) => u.email));
  for (const [full_name, email, role] of DEMO_USERS) {
    // demo accounts stored by an older build keep working with the current demo password
    if (existing.has(email)) {
      for (const u of db.users) if (u.email === email) u.password = DEMO_PASSWORD;
      continue;
    }
    db.users.push({ id: nextId(db, "users"), full_name, email, role, is_active: true, password: DEMO_PASSWORD, created_at: nowIso() });
  }
}

const rect = (lat: number, lon: number, dlat: number, dlon: number) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [lon - dlon, lat - dlat],
      [lon + dlon, lat - dlat],
      [lon + dlon, lat + dlat],
      [lon - dlon, lat + dlat],
      [lon - dlon, lat - dlat],
    ],
  ],
});

/** Create the three catalog plants with panels, simulated drone and history. `ctx.user` is the admin. */
export function seedDemoPlants(ctx: Ctx) {
  for (const p of catalog.plants) {
    const plant = createPlant(ctx, {
      name: p.name,
      description: `Демонстрационная СЭС (вымышленная): ${p.blocks} блоков, в цифровом двойнике ${p.blocks} рядов x ${p.panels_per_row} модулей; состояние модулей симулировано (seed ${p.sim_seed}).`,
      location_name: `${p.region}, Узбекистан`,
      latitude: p.latitude,
      longitude: p.longitude,
      installed_capacity_mw: p.capacity_mw,
      panel_count: Math.round(p.capacity_mw * 2200),
      panel_manufacturer: "Demo Panel Co.",
      commissioning_date: p.commissioned,
      status: "OPERATIONAL",
      boundary: rect(p.latitude, p.longitude, 0.00025, 0.00012),
      layout_rows: p.blocks,
      layout_panels_per_row: p.panels_per_row,
      sim_seed: p.sim_seed,
      sim_defect_rate: p.defect_rate,
    });
    plant.is_demo = true;
    loadHistory(ctx, plant.id, p.key);
  }
}

function loadHistory(ctx: Ctx, plantId: number, key: string) {
  const db = ctx.db;
  const plant = db.plants.find((p) => p.id === plantId)!;
  const panels = new Map(db.panels.filter((p) => p.plant_id === plantId).map((p) => [p.code, p]));
  let lastDay: string | null = null;
  for (const insp of history[key].inspections) {
    const month = Number(insp.date.slice(5, 7));
    const inspection = {
      id: nextId(db, "inspections"),
      plant_id: plantId,
      title: `Плановая инспекция · ${MONTHS_RU[month - 1]} ${insp.date.slice(0, 4)}`,
      description: "ДЕМО-ДАННЫЕ: история инспекций сгенерирована services/mock (seed 42).",
      inspection_type: "RGB_AND_THERMAL" as const,
      inspection_date: insp.date,
      status: "COMPLETED" as const,
      total_images: 0,
      total_defects: insp.findings.length,
      created_by: ctx.userId,
      completed_at: localAt(insp.date, 17),
      mission_id: null,
      created_at: localAt(insp.date, 8),
      updated_at: localAt(insp.date, 17),
    };
    db.inspections.push(inspection);
    for (const f of insp.findings) {
      const panel = panels.get(f.panel);
      const [lat, lon] = panel ? offsetToLatLon(plant.latitude, plant.longitude, panel.position[0], panel.position[2]) : [plant.latitude, plant.longitude];
      const detected = localAt(f.detected, 12);
      const extra = Object.entries(f.measurements)
        .map(([k, v]) => `${k} = ${v}`)
        .join(", ");
      const type = f.type as DefectRow["defect_type"];
      const defect: DefectRow = {
        id: nextId(db, "defects"),
        inspection_id: inspection.id,
        plant_id: plantId,
        image_id: null,
        defect_type: type,
        title: `${f.title} · ${f.panel}`,
        description: `ДЕМО-ДАННЫЕ: исторический дефект (появление ${f.onset})${extra ? "; " + extra : ""}.`,
        severity: f.severity as DefectRow["severity"],
        confidence_score: null,
        latitude: Math.round(lat * 1e7) / 1e7,
        longitude: Math.round(lon * 1e7) / 1e7,
        panel_identifier: f.panel,
        bounding_box: null,
        recommendation: HISTORY_RECOMMENDATION[type] ?? null,
        detection_source: "DEMO",
        status: f.status as DefectRow["status"],
        diagnostic_run_id: null,
        panel_id: panel?.id ?? null,
        captured_image_id: null,
        model_name: null,
        image_type: THERMAL_TYPES.has(f.type) ? "THERMAL" : "RGB",
        panel_u: 0.5,
        panel_v: 0.5,
        verification_mission_id: null,
        verification_capture_id: null,
        verification_result: null,
        verified_at: null,
        created_at: detected,
        updated_at: f.resolved ? localAt(f.resolved, 15) : detected,
      };
      db.defects.push(defect);
      const t = f.task;
      const task: TaskRow = {
        id: nextId(db, "tasks"),
        plant_id: plantId,
        defect_id: defect.id,
        title: `${f.panel}: ${f.title}`,
        description: "ДЕМО-ДАННЫЕ: заявка O&M из истории.",
        priority: t.priority as TaskRow["priority"],
        status: t.status as TaskRow["status"],
        assigned_to: null,
        due_date: t.due,
        completed_at: t.completed ? localAt(t.completed, 15) : null,
        resolution_notes: t.completed ? "Выполнено бригадой, дефект устранён (демо)." : null,
        crew: t.crew,
        created_by: ctx.userId,
        created_at: addMinutes(detected, 2),
        updated_at: t.completed ? localAt(t.completed, 15) : addMinutes(detected, 2),
      };
      db.tasks.push(task);
    }
    lastDay = insp.date;
  }
  for (const panel of panels.values()) {
    panel.inspection_status = "INSPECTED";
    panel.last_inspected_at = lastDay ? localAt(lastDay, 12) : null;
    recomputeCondition(ctx, panel);
  }
}

/** Remove plants, twins, missions, inspections, defects, tasks, reports, activity. Keeps users and sessions. */
export function resetOperational(db: State) {
  for (const t of ["plants", "panels", "drones", "missions", "waypoints", "inspections", "images", "runs", "defects", "tasks", "captures", "reports", "activity"] as const) {
    db[t] = [];
    delete db.seq[t];
  }
}

// Plants, inspections, diagnostics, defects, maintenance, reports, map, dashboard, activity
// (app/services/{plants,inspections,diagnostics,defects,maintenance,reports,map,dashboard}.py).
import type { DefectDetail, GeoPolygon, PlantDetail, TaskStatus } from "@si/contracts/api";
import { CATALOG, IMAGE_TYPE, INSPECTION_STATUS, label, OPEN_DEFECT_STATUSES, PRIORITY_FROM_SEVERITY, quoted, TASK_STATUS } from "../catalog";
import { fileUrl, type Ctx } from "../context";
import { analyzeUpload, brightestRegion, UPLOAD_PROVIDER } from "../detector";
import { renderReport, type ReportImage } from "../pdf";
import {
  activityRead,
  defectRead,
  getPlant,
  imageRead,
  modalityOf,
  plantListItem,
  reportRead,
  runRead,
  taskRead,
} from "../serialize";
import type { DefectRow, InspectionRow, PlantRow, ReportRow, TaskRow } from "../types";
import {
  byId,
  can,
  conflict,
  contains,
  countBy,
  forbidden,
  intParam,
  invalid,
  nextId,
  notFound,
  nowIso,
  paging,
  rank,
  sortAndPage,
  strParam,
  validationError,
  type Params,
} from "../util";
import { onTaskCompleted } from "./captures";
import { generatePanels, logActivity, refreshPanel } from "./twin";

const OPEN_TASKS: TaskStatus[] = ["OPEN", "ASSIGNED", "IN_PROGRESS"];

type Body = Record<string, unknown>;

function req<T>(b: Body, key: string, check: (v: unknown) => boolean, msg = "Field required"): T {
  if (!check(b[key])) throw validationError([{ loc: ["body", key], msg }]);
  return b[key] as T;
}
const isStr = (min: number, max: number) => (v: unknown) => typeof v === "string" && v.trim().length >= min && v.length <= max;
const isNum = (lo: number, hi: number) => (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isInt = (lo: number, hi: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const optional = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || v === null || check(v);
const oneOf = (values: string[]) => (v: unknown) => typeof v === "string" && values.includes(v);

function checkPolygon(value: unknown): GeoPolygon | null {
  if (value === undefined || value === null) return null;
  const v = value as GeoPolygon;
  const ok =
    v.type === "Polygon" &&
    Array.isArray(v.coordinates) &&
    v.coordinates.length > 0 &&
    v.coordinates.every(
      (ring) =>
        Array.isArray(ring) &&
        ring.length >= 4 &&
        ring.every((p) => Array.isArray(p) && p.length >= 2 && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) &&
        ring[0][0] === ring[ring.length - 1][0] &&
        ring[0][1] === ring[ring.length - 1][1],
    );
  if (!ok) throw validationError([{ loc: ["body", "boundary"], msg: "Value error, boundary must be a closed GeoJSON Polygon" }]);
  return v;
}

// --- Plants ------------------------------------------------------------------------------------------

const PLANT_STATUSES = ["OPERATIONAL", "UNDER_MAINTENANCE", "UNDER_CONSTRUCTION", "OFFLINE", "DECOMMISSIONED"];
const PLANT_FIELDS: Record<string, (v: unknown) => boolean> = {
  name: isStr(2, 160),
  description: optional(isStr(0, 4000)),
  location_name: isStr(2, 200),
  latitude: isNum(-90, 90),
  longitude: isNum(-180, 180),
  installed_capacity_mw: isNum(0, 100000),
  panel_count: isInt(0, 100_000_000),
  panel_manufacturer: optional(isStr(0, 160)),
  commissioning_date: optional(isDate),
  status: oneOf(PLANT_STATUSES),
  layout_rows: isInt(1, 26),
  layout_panels_per_row: isInt(1, 40),
  sim_seed: isInt(0, 2_147_483_647),
  sim_defect_rate: isNum(0, 1),
};
const NULLABLE = new Set(["description", "panel_manufacturer", "commissioning_date"]);

function parsePlant(body: unknown, partial: boolean): Partial<PlantRow> {
  const b = (body ?? {}) as Body;
  const issues: { loc: string[]; msg: string }[] = [];
  const out: Record<string, unknown> = {};
  const defaults: Record<string, unknown> = { status: "OPERATIONAL", layout_rows: 6, layout_panels_per_row: 12, sim_seed: 42, sim_defect_rate: 0.18 };
  for (const [key, check] of Object.entries(PLANT_FIELDS)) {
    if (!(key in b) || b[key] === undefined) {
      if (partial) continue;
      if (key in defaults) out[key] = defaults[key];
      else if (NULLABLE.has(key)) out[key] = null;
      else issues.push({ loc: ["body", key], msg: "Field required" });
      continue;
    }
    if (b[key] === null && (partial || NULLABLE.has(key))) {
      if (NULLABLE.has(key)) out[key] = null;
      continue;
    }
    if (!check(b[key])) issues.push({ loc: ["body", key], msg: "Invalid value" });
    else out[key] = typeof b[key] === "string" ? (b[key] as string).trim() : b[key];
  }
  if (issues.length) throw validationError(issues);
  if ("boundary" in b) out.boundary = checkPolygon(b.boundary);
  return out as Partial<PlantRow>;
}

export function listPlants(ctx: Ctx, params: Params) {
  const p = paging(params);
  const search = strParam(params, "search");
  const status = strParam(params, "status");
  const rows = ctx.db.plants.filter((pl) => (contains(pl.name, search) || contains(pl.location_name, search)) && (!status || pl.status === status));
  const items = rows.map((r) => plantListItem(ctx, r));
  const page = sortAndPage(
    items,
    p,
    {
      name: (r) => r.name,
      created_at: (r) => r.created_at,
      installed_capacity_mw: (r) => r.installed_capacity_mw,
      panel_count: (r) => r.panel_count,
      latest_inspection_date: (r) => r.latest_inspection_date,
      open_defects: (r) => r.open_defects,
    },
    "name",
  );
  return page;
}

export function plantDetail(ctx: Ctx, id: number): PlantDetail {
  const plant = getPlant(ctx, id);
  const item = plantListItem(ctx, plant);
  const defects = ctx.db.defects.filter((d) => d.plant_id === id);
  const tasks = ctx.db.tasks.filter((t) => t.plant_id === id);
  const tasksByStatus = countBy(tasks, (t) => t.status);
  return {
    ...item,
    boundary: plant.boundary ? structuredClone(plant.boundary) : null,
    stats: {
      inspection_count: item.inspection_count,
      defects_by_severity: countBy(defects.filter((d) => OPEN_DEFECT_STATUSES.includes(d.status)), (d) => d.severity),
      defects_by_status: countBy(defects, (d) => d.status),
      open_defects: item.open_defects,
      tasks_by_status: tasksByStatus,
      open_tasks: OPEN_TASKS.reduce((s, k) => s + (tasksByStatus[k] ?? 0), 0),
    },
  };
}

export function createPlant(ctx: Ctx, body: unknown): PlantRow {
  const data = parsePlant(body, false);
  const now = nowIso();
  const plant: PlantRow = {
    id: nextId(ctx.db, "plants"),
    is_demo: false,
    created_at: now,
    updated_at: now,
    ...(data as Omit<PlantRow, "id" | "is_demo" | "created_at" | "updated_at">),
    boundary: data.boundary ?? null,
  };
  ctx.db.plants.push(plant);
  const panels = generatePanels(ctx, plant);
  logActivity(ctx, "PLANT", plant.id, "created", { name: plant.name, twin_panels: panels });
  return plant;
}

export function updatePlant(ctx: Ctx, id: number, body: unknown): PlantRow {
  const plant = getPlant(ctx, id);
  const changes = parsePlant(body, true);
  const layoutChanged = (["layout_rows", "layout_panels_per_row", "sim_seed", "sim_defect_rate"] as const).some((k) => k in changes);
  if (layoutChanged && ctx.db.missions.some((m) => m.plant_id === plant.id))
    throw conflict("Схему цифрового двойника нельзя изменить после выполнения миссий на этой СЭС");
  Object.assign(plant, changes, { updated_at: nowIso() });
  if (layoutChanged) generatePanels(ctx, plant);
  logActivity(ctx, "PLANT", plant.id, "updated", { fields: Object.keys((body ?? {}) as Body).sort() });
  return plant;
}

export async function deletePlant(ctx: Ctx, id: number) {
  const plant = getPlant(ctx, id);
  logActivity(ctx, "PLANT", plant.id, "deleted", { name: plant.name });
  const db = ctx.db;
  const inspections = new Set(db.inspections.filter((i) => i.plant_id === id).map((i) => i.id));
  const missions = new Set(db.missions.filter((m) => m.plant_id === id).map((m) => m.id));
  const keys = [
    ...db.captures.filter((c) => missions.has(c.mission_id)).map((c) => c.file_key),
    ...db.images.filter((m) => inspections.has(m.inspection_id)).map((m) => m.file_key),
    ...db.reports.filter((r) => inspections.has(r.inspection_id)).map((r) => r.file_key),
  ];
  db.plants = db.plants.filter((p) => p.id !== id);
  db.panels = db.panels.filter((p) => p.plant_id !== id);
  db.drones = db.drones.filter((d) => d.plant_id !== id);
  db.missions = db.missions.filter((m) => m.plant_id !== id);
  db.waypoints = db.waypoints.filter((w) => !missions.has(w.mission_id));
  db.captures = db.captures.filter((c) => !missions.has(c.mission_id));
  db.inspections = db.inspections.filter((i) => i.plant_id !== id);
  db.images = db.images.filter((m) => !inspections.has(m.inspection_id));
  db.runs = db.runs.filter((r) => !inspections.has(r.inspection_id));
  db.reports = db.reports.filter((r) => !inspections.has(r.inspection_id));
  db.defects = db.defects.filter((d) => d.plant_id !== id);
  db.tasks = db.tasks.filter((t) => t.plant_id !== id);
  await Promise.all(keys.map((k) => ctx.files.remove(k)));
}

// --- Inspections ---------------------------------------------------------------------------------------

export function getInspection(ctx: Ctx, id: number): InspectionRow {
  const i = byId(ctx.db.inspections, id);
  if (!i) throw notFound("Inspection");
  return i;
}

const INSPECTION_TYPES = ["RGB", "THERMAL", "RGB_AND_THERMAL"];

export function listInspections(ctx: Ctx, params: Params) {
  const p = paging(params);
  const plantId = intParam(params, "plant_id");
  const status = strParam(params, "status");
  const type = strParam(params, "inspection_type");
  const from = strParam(params, "date_from");
  const to = strParam(params, "date_to");
  const search = strParam(params, "search");
  const rows = ctx.db.inspections.filter(
    (i) =>
      (!plantId || i.plant_id === plantId) &&
      (!status || i.status === status) &&
      (!type || i.inspection_type === type) &&
      (!from || i.inspection_date >= from) &&
      (!to || i.inspection_date <= to) &&
      contains(i.title, search),
  );
  return sortAndPage(
    rows,
    p,
    {
      inspection_date: (i) => i.inspection_date,
      created_at: (i) => i.created_at,
      title: (i) => i.title,
      total_defects: (i) => i.total_defects,
      status: (i) => i.status,
    },
    "-inspection_date",
  );
}

export function createInspection(ctx: Ctx, body: unknown): InspectionRow {
  const b = (body ?? {}) as Body;
  const plantId = req<number>(b, "plant_id", isInt(1, 1e9));
  getPlant(ctx, plantId);
  const now = nowIso();
  const inspection: InspectionRow = {
    id: nextId(ctx.db, "inspections"),
    plant_id: plantId,
    title: req<string>(b, "title", isStr(3, 200), "String should have at least 3 characters").trim(),
    description: req<string | null>(b, "description", optional(isStr(0, 4000))) ?? null,
    inspection_type: req(b, "inspection_type", oneOf(INSPECTION_TYPES)),
    inspection_date: req(b, "inspection_date", isDate),
    status: "PLANNED",
    total_images: 0,
    total_defects: 0,
    created_by: ctx.userId,
    completed_at: null,
    mission_id: null,
    created_at: now,
    updated_at: now,
  };
  ctx.db.inspections.push(inspection);
  logActivity(ctx, "INSPECTION", inspection.id, "created", { title: inspection.title });
  return inspection;
}

export function updateInspection(ctx: Ctx, id: number, body: unknown): InspectionRow {
  const inspection = getInspection(ctx, id);
  if (inspection.status === "PROCESSING" || inspection.status === "COMPLETED")
    throw conflict(`Инспекцию в статусе ${quoted(INSPECTION_STATUS, inspection.status)} нельзя редактировать`);
  const b = (body ?? {}) as Body;
  const changes: Partial<InspectionRow> = {};
  if (b.title !== undefined) changes.title = req<string>(b, "title", isStr(3, 200)).trim();
  if (b.description !== undefined) changes.description = req<string | null>(b, "description", optional(isStr(0, 4000)));
  if (b.inspection_type !== undefined) changes.inspection_type = req(b, "inspection_type", oneOf(INSPECTION_TYPES));
  if (b.inspection_date !== undefined) changes.inspection_date = req(b, "inspection_date", isDate);
  if (changes.inspection_type && changes.inspection_type !== inspection.inspection_type && inspection.total_images)
    throw conflict("Тип инспекции нельзя изменить после загрузки изображений");
  Object.assign(inspection, changes, { updated_at: nowIso() });
  logActivity(ctx, "INSPECTION", inspection.id, "updated", { fields: Object.keys(changes).sort() });
  return inspection;
}

export function transitionInspection(ctx: Ctx, id: number, action: "start" | "complete"): InspectionRow {
  const inspection = getInspection(ctx, id);
  const [allowed, target] = action === "start" ? [["PLANNED"], "IN_PROGRESS" as const] : [["IN_PROGRESS", "FAILED"], "COMPLETED" as const];
  if (!allowed.includes(inspection.status))
    throw conflict(`Нельзя перевести инспекцию из статуса ${quoted(INSPECTION_STATUS, inspection.status)} в ${quoted(INSPECTION_STATUS, target)}`);
  const previous = inspection.status;
  inspection.status = target;
  inspection.updated_at = nowIso();
  if (target === "COMPLETED") inspection.completed_at = nowIso();
  logActivity(ctx, "INSPECTION", inspection.id, action === "start" ? "started" : "completed", { from: previous, to: target });
  return inspection;
}

// --- Diagnostics (manual uploads) ------------------------------------------------------------------------

export function diagnosticsStatus(ctx: Ctx, id: number) {
  const inspection = getInspection(ctx, id);
  return {
    inspection_id: inspection.id,
    inspection_status: inspection.status,
    provider: UPLOAD_PROVIDER.name,
    provider_is_simulated: UPLOAD_PROVIDER.is_simulated,
    disclaimer: UPLOAD_PROVIDER.disclaimer,
    runs: ctx.db.runs
      .filter((r) => r.inspection_id === id)
      .sort((a, b) => b.id - a.id)
      .map(runRead),
  };
}

export async function runDiagnostics(ctx: Ctx, id: number) {
  const inspection = getInspection(ctx, id);
  const images = ctx.db.images.filter((m) => m.inspection_id === id).sort((a, b) => a.id - b.id);
  if (!images.length) throw invalid("Перед запуском диагностики загрузите хотя бы одно изображение");
  if (inspection.status === "PROCESSING") throw conflict("Диагностика этой инспекции уже выполняется");
  if (inspection.status === "COMPLETED") throw conflict("Диагностика этой инспекции уже завершена");
  if (inspection.status !== "IN_PROGRESS" && inspection.status !== "FAILED")
    throw conflict(`Диагностику нельзя запустить, пока инспекция в статусе ${quoted(INSPECTION_STATUS, inspection.status)}`);
  inspection.status = "PROCESSING";
  const run = {
    id: nextId(ctx.db, "runs"),
    inspection_id: id,
    provider: UPLOAD_PROVIDER.name,
    provider_version: UPLOAD_PROVIDER.version,
    is_simulated: UPLOAD_PROVIDER.is_simulated,
    status: "RUNNING" as const,
    images_processed: 0,
    defects_created: 0,
    error_message: null,
    triggered_by: ctx.userId,
    started_at: nowIso(),
    finished_at: null as string | null,
  };
  ctx.db.runs.push(run);
  let created = 0;
  for (const image of images) {
    const blob = image.image_type === "THERMAL" ? await ctx.files.get(image.file_key) : undefined;
    const hottest = blob ? await brightestRegion(blob) : null;
    for (const det of analyzeUpload(image, hottest)) {
      const now = nowIso();
      const hasCoords = image.latitude !== null && image.longitude !== null;
      ctx.db.defects.push({
        id: nextId(ctx.db, "defects"),
        inspection_id: id,
        plant_id: inspection.plant_id,
        image_id: image.id,
        defect_type: det.defect_type,
        title: det.title,
        description: det.description,
        severity: det.severity,
        confidence_score: null,
        // Location comes only from the image's GPS metadata; never invented.
        latitude: hasCoords ? image.latitude : null,
        longitude: hasCoords ? image.longitude : null,
        panel_identifier: null,
        bounding_box: det.bounding_box,
        recommendation: det.recommendation,
        detection_source: "DEMO",
        status: "OPEN",
        diagnostic_run_id: run.id,
        panel_id: null,
        captured_image_id: null,
        model_name: null,
        image_type: image.image_type,
        panel_u: null,
        panel_v: null,
        verification_mission_id: null,
        verification_capture_id: null,
        verification_result: null,
        verified_at: null,
        created_at: now,
        updated_at: now,
      });
      created += 1;
    }
  }
  const now = nowIso();
  inspection.total_defects = ctx.db.defects.filter((d) => d.inspection_id === id).length;
  inspection.status = "COMPLETED";
  inspection.completed_at = now;
  inspection.updated_at = now;
  Object.assign(run, { status: "SUCCEEDED", images_processed: images.length, defects_created: created, finished_at: now });
  logActivity(ctx, "INSPECTION", id, "diagnostics_completed", {
    run_id: run.id,
    provider: UPLOAD_PROVIDER.name,
    simulated: true,
    defects_created: created,
    images: images.length,
  });
  return runRead(run);
}


// --- Defects -----------------------------------------------------------------------------------------------

export function getDefect(ctx: Ctx, id: number): DefectRow {
  const d = byId(ctx.db.defects, id);
  if (!d) throw notFound("Defect");
  return d;
}

function filterDefects(ctx: Ctx, params: Params) {
  const plantId = intParam(params, "plant_id");
  const inspectionId = intParam(params, "inspection_id");
  const f = (k: string) => strParam(params, k);
  return ctx.db.defects.filter(
    (d) =>
      (!plantId || d.plant_id === plantId) &&
      (!inspectionId || d.inspection_id === inspectionId) &&
      (!f("severity") || d.severity === f("severity")) &&
      (!f("defect_type") || d.defect_type === f("defect_type")) &&
      (!f("status") || d.status === f("status")) &&
      (!f("detection_source") || d.detection_source === f("detection_source")) &&
      contains(d.title, f("search")),
  );
}

export function listDefects(ctx: Ctx, params: Params) {
  const page = sortAndPage(
    filterDefects(ctx, params),
    paging(params),
    {
      created_at: (d) => d.created_at,
      severity: (d) => rank(["LOW", "MEDIUM", "HIGH", "CRITICAL"])(d.severity),
      title: (d) => d.title,
      status: (d) => d.status,
      defect_type: (d) => d.defect_type,
      confidence_score: (d) => d.confidence_score,
    },
    "-created_at",
  );
  return { ...page, items: page.items.map((d) => defectRead(ctx, d)) };
}

export function defectDetail(ctx: Ctx, id: number): DefectDetail {
  const d = getDefect(ctx, id);
  const image = byId(ctx.db.images, d.image_id);
  const verification = byId(ctx.db.missions, d.verification_mission_id);
  const capUrl = (capId: number | null) => {
    const c = byId(ctx.db.captures, capId);
    return c ? fileUrl(c.file_key) : null;
  };
  return {
    ...defectRead(ctx, d),
    image: image ? imageRead(image) : null,
    tasks: ctx.db.tasks
      .filter((t) => t.defect_id === d.id)
      .sort((a, b) => a.id - b.id)
      .map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority })),
    modality: modalityOf(d),
    location_note: d.latitude === null ? "Location unavailable: the source image has no GPS metadata and no manual coordinates were recorded." : null,
    repair:
      d.panel_id === null
        ? null
        : {
            panel_id: d.panel_id,
            before_url: capUrl(d.captured_image_id),
            after_url: capUrl(d.verification_capture_id),
            result: d.verification_result,
            verified_at: d.verified_at,
            mission_id: verification?.id ?? null,
            mission_code: verification?.code ?? null,
            can_reinspect: d.status !== "RESOLVED" && d.status !== "FALSE_POSITIVE",
          },
  };
}

const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
const DEFECT_STATUSES = ["OPEN", "UNDER_REVIEW", "IN_REPAIR", "RESOLVED", "FALSE_POSITIVE"];

export function updateDefect(ctx: Ctx, id: number, body: unknown) {
  const d = getDefect(ctx, id);
  const b = (body ?? {}) as Body;
  const changes: Partial<DefectRow> = {};
  if (b.title !== undefined) changes.title = req<string>(b, "title", isStr(3, 200));
  if (b.description !== undefined) changes.description = req<string | null>(b, "description", optional(isStr(0, 4000)));
  if (b.severity !== undefined) changes.severity = req(b, "severity", oneOf(SEVERITIES));
  if (b.status !== undefined) changes.status = req(b, "status", oneOf(DEFECT_STATUSES));
  if (b.panel_identifier !== undefined) changes.panel_identifier = req<string | null>(b, "panel_identifier", optional(isStr(0, 64)));
  if (b.recommendation !== undefined) changes.recommendation = req<string | null>(b, "recommendation", optional(isStr(0, 4000)));
  const details: Record<string, unknown> = { fields: Object.keys(changes).sort() };
  if (changes.status && changes.status !== d.status) details.status = { from: d.status, to: changes.status };
  Object.assign(d, changes, { updated_at: nowIso() });
  if (changes.status || changes.severity) refreshPanel(ctx, d.panel_id);
  logActivity(ctx, "DEFECT", d.id, "updated", details);
  return d;
}

export function createManualDefect(ctx: Ctx, body: unknown): DefectRow {
  const b = (body ?? {}) as Body;
  const inspection = getInspection(ctx, req<number>(b, "inspection_id", isInt(1, 1e9)));
  if (inspection.status === "PROCESSING") throw invalid("Дождитесь завершения диагностики, прежде чем добавлять дефекты вручную");
  const type = req<DefectRow["defect_type"]>(b, "defect_type", oneOf(Object.keys(CATALOG)));
  let lat = (b.latitude as number | null | undefined) ?? null;
  let lon = (b.longitude as number | null | undefined) ?? null;
  if ((lat === null) !== (lon === null)) throw validationError([{ loc: ["body"], msg: "latitude and longitude must be provided together" }]);
  const imageId = (b.image_id as number | null | undefined) ?? null;
  if (imageId !== null) {
    const image = byId(ctx.db.images, imageId);
    if (!image) throw notFound("Image");
    if (image.inspection_id !== inspection.id) throw invalid("Изображение не относится к этой инспекции");
    const modality = CATALOG[type].modality;
    if (modality !== image.image_type)
      throw invalid(
        `Категория «${CATALOG[type].label}» относится к ${label(IMAGE_TYPE, modality)}-снимкам и не может быть привязана к ${label(IMAGE_TYPE, image.image_type)}-изображению`,
      );
    if (lat === null && image.latitude !== null) [lat, lon] = [image.latitude, image.longitude];
  }
  const now = nowIso();
  const defect: DefectRow = {
    id: nextId(ctx.db, "defects"),
    inspection_id: inspection.id,
    plant_id: inspection.plant_id,
    image_id: imageId,
    defect_type: type,
    title: req<string>(b, "title", isStr(3, 200)),
    description: (b.description as string | null) ?? null,
    severity: req(b, "severity", oneOf(SEVERITIES)),
    confidence_score: null,
    latitude: lat,
    longitude: lon,
    panel_identifier: (b.panel_identifier as string | null) ?? null,
    bounding_box: (b.bounding_box as DefectRow["bounding_box"]) ?? null,
    recommendation: (b.recommendation as string | null) ?? null,
    detection_source: "MANUAL",
    status: "OPEN",
    diagnostic_run_id: null,
    panel_id: null,
    captured_image_id: null,
    model_name: null,
    image_type: null,
    panel_u: null,
    panel_v: null,
    verification_mission_id: null,
    verification_capture_id: null,
    verification_result: null,
    verified_at: null,
    created_at: now,
    updated_at: now,
  };
  ctx.db.defects.push(defect);
  inspection.total_defects = ctx.db.defects.filter((d) => d.inspection_id === inspection.id).length;
  logActivity(ctx, "DEFECT", defect.id, "created", { source: "MANUAL", title: defect.title });
  return defect;
}

// --- Map ----------------------------------------------------------------------------------------------------

function mapFeature(ctx: Ctx, d: DefectRow) {
  const plant = byId(ctx.db.plants, d.plant_id)!;
  const inspection = byId(ctx.db.inspections, d.inspection_id)!;
  return {
    id: d.id,
    title: d.title,
    defect_type: d.defect_type,
    severity: d.severity,
    status: d.status,
    detection_source: d.detection_source,
    plant_id: d.plant_id,
    plant_name: plant.name,
    inspection_id: d.inspection_id,
    inspection_title: inspection.title,
    latitude: d.latitude,
    longitude: d.longitude,
  };
}

export function mapDefects(ctx: Ctx, params: Params) {
  return filterDefects(ctx, params)
    .sort((a, b) => b.id - a.id)
    .slice(0, 2000)
    .map((d) => mapFeature(ctx, d));
}

export function plantMap(ctx: Ctx, plantId: number, params: Params) {
  const plant = getPlant(ctx, plantId);
  const inspectionId = intParam(params, "inspection_id");
  const inspections = new Set(ctx.db.inspections.filter((i) => i.plant_id === plantId).map((i) => i.id));
  return {
    plant_id: plant.id,
    name: plant.name,
    latitude: plant.latitude,
    longitude: plant.longitude,
    boundary: plant.boundary ? structuredClone(plant.boundary) : null,
    defects: mapDefects(ctx, { ...params, plant_id: String(plantId), status: undefined, detection_source: undefined, search: undefined }),
    image_points: ctx.db.images
      .filter((m) => inspections.has(m.inspection_id) && m.latitude !== null && (!inspectionId || m.inspection_id === inspectionId))
      .map((m) => ({ id: m.id, inspection_id: m.inspection_id, image_type: m.image_type, latitude: m.latitude!, longitude: m.longitude! })),
  };
}

// --- Maintenance --------------------------------------------------------------------------------------------

const ALLOWED: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ["ASSIGNED", "IN_PROGRESS", "CANCELLED"],
  ASSIGNED: ["OPEN", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["ASSIGNED", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: ["OPEN"],
};
const PRIORITIES = ["URGENT", "HIGH", "MEDIUM", "LOW"];
const TASK_STATUSES = ["OPEN", "ASSIGNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

export function getTask(ctx: Ctx, id: number): TaskRow {
  const t = byId(ctx.db.tasks, id);
  if (!t) throw notFound("Maintenance task");
  return t;
}

function validateAssignee(ctx: Ctx, userId: number) {
  const user = byId(ctx.db.users, userId);
  if (!user || !user.is_active) throw invalid("Исполнитель не найден или неактивен");
  if (user.role !== "OM_SPECIALIST") throw invalid("Задачи можно назначать только специалистам O&M");
}

export function listTasks(ctx: Ctx, params: Params) {
  const plantId = intParam(params, "plant_id");
  const defectId = intParam(params, "defect_id");
  const assigned = intParam(params, "assigned_to");
  const status = strParam(params, "status");
  const priority = strParam(params, "priority");
  const search = strParam(params, "search");
  const rows = ctx.db.tasks.filter(
    (t) =>
      (!plantId || t.plant_id === plantId) &&
      (!defectId || t.defect_id === defectId) &&
      (!assigned || t.assigned_to === assigned) &&
      (!status || t.status === status) &&
      (!priority || t.priority === priority) &&
      contains(t.title, search),
  );
  const page = sortAndPage(
    rows,
    paging(params),
    {
      created_at: (t) => t.created_at,
      due_date: (t) => t.due_date,
      priority: (t) => rank(["LOW", "MEDIUM", "HIGH", "URGENT"])(t.priority),
      status: (t) => t.status,
      title: (t) => t.title,
    },
    "-created_at",
  );
  return { ...page, items: page.items.map((t) => taskRead(ctx, t)) };
}

export function createTask(ctx: Ctx, body: unknown): TaskRow {
  const b = (body ?? {}) as Body;
  const title = req<string>(b, "title", isStr(3, 200), "String should have at least 3 characters");
  const defectId = (b.defect_id as number | null | undefined) ?? null;
  let plantId = (b.plant_id as number | null | undefined) ?? null;
  const defect = defectId !== null ? byId(ctx.db.defects, defectId) : undefined;
  if (defectId !== null) {
    if (!defect) throw notFound("Defect");
    if (plantId !== null && plantId !== defect.plant_id) throw invalid("Дефект не относится к выбранной СЭС");
    plantId = defect.plant_id;
  } else if (plantId === null) throw invalid("Укажите plant_id или defect_id");
  getPlant(ctx, plantId!);
  const assigned = (b.assigned_to as number | null | undefined) ?? null;
  if (assigned !== null) validateAssignee(ctx, assigned);
  if (b.priority != null && !PRIORITIES.includes(b.priority as string)) throw validationError([{ loc: ["body", "priority"], msg: "Invalid value" }]);
  if (b.due_date != null && !isDate(b.due_date)) throw validationError([{ loc: ["body", "due_date"], msg: "Input should be a valid date" }]);
  const priority = (b.priority as TaskRow["priority"] | null) ?? (defect ? PRIORITY_FROM_SEVERITY[defect.severity] : "MEDIUM");
  const now = nowIso();
  const task: TaskRow = {
    id: nextId(ctx.db, "tasks"),
    plant_id: plantId!,
    defect_id: defectId,
    title,
    description: (b.description as string | null) ?? null,
    priority,
    status: assigned ? "ASSIGNED" : "OPEN",
    assigned_to: assigned,
    due_date: (b.due_date as string | null) ?? null,
    completed_at: null,
    resolution_notes: null,
    crew: null,
    created_by: ctx.userId,
    created_at: now,
    updated_at: now,
  };
  ctx.db.tasks.push(task);
  logActivity(ctx, "MAINTENANCE_TASK", task.id, "created", { title, defect_id: defectId, assigned_to: assigned, priority });
  return task;
}

function syncDefectStatus(ctx: Ctx, task: TaskRow) {
  const defect = byId(ctx.db.defects, task.defect_id);
  if (!defect || defect.status === "FALSE_POSITIVE") return;
  if (task.status === "IN_PROGRESS") defect.status = "IN_REPAIR";
  else if (task.status === "COMPLETED") onTaskCompleted(ctx, task);
  else if (defect.status === "IN_REPAIR") {
    const others = ctx.db.tasks.some((t) => t.defect_id === defect.id && t.id !== task.id && t.status === "IN_PROGRESS");
    if (!others) defect.status = "OPEN";
  }
  defect.updated_at = nowIso();
  refreshPanel(ctx, defect.panel_id);
}

export function updateTask(ctx: Ctx, id: number, body: unknown): TaskRow {
  const task = getTask(ctx, id);
  const user = ctx.requireUser();
  const b = { ...((body ?? {}) as Body) };
  for (const k of Object.keys(b)) if (b[k] === undefined) delete b[k];
  if (!Object.keys(b).length) return task;
  if (!can(user.role, "task:manage")) {
    if (!can(user.role, "task:work") || task.assigned_to !== user.id)
      throw forbidden("Изменять эту задачу может только назначенный специалист или менеджер");
    const disallowed = Object.keys(b).filter((k) => k !== "status" && k !== "resolution_notes");
    if (disallowed.length) throw forbidden(`Вы не можете изменять поля: ${disallowed.sort().join(", ")}`);
  }
  if (task.status === "COMPLETED") throw conflict("Выполненные задачи доступны только для чтения");
  if (b.status !== undefined && !TASK_STATUSES.includes(b.status as string)) throw validationError([{ loc: ["body", "status"], msg: "Invalid value" }]);
  if (b.priority !== undefined && !PRIORITIES.includes(b.priority as string)) throw validationError([{ loc: ["body", "priority"], msg: "Invalid value" }]);
  if (b.title !== undefined && !isStr(3, 200)(b.title)) throw validationError([{ loc: ["body", "title"], msg: "String should have at least 3 characters" }]);
  const details: Record<string, unknown> = {};
  let newStatus = (b.status as TaskStatus | undefined) ?? null;
  delete b.status;
  if ("assigned_to" in b) {
    const assignee = (b.assigned_to as number | null) ?? null;
    delete b.assigned_to;
    if (assignee !== null) validateAssignee(ctx, assignee);
    if (assignee !== task.assigned_to) {
      details.assigned_to = { from: task.assigned_to, to: assignee };
      task.assigned_to = assignee;
      if (newStatus === null) {
        if (assignee && task.status === "OPEN") newStatus = "ASSIGNED";
        else if (assignee === null && task.status === "ASSIGNED") newStatus = "OPEN";
      }
    }
  }
  const fields = ["title", "description", "priority", "due_date", "resolution_notes"].filter((k) => k in b);
  for (const k of fields) (task as unknown as Record<string, unknown>)[k] = b[k];
  if (fields.length) details.fields = fields.sort();
  if (newStatus !== null && newStatus !== task.status) {
    if (!ALLOWED[task.status].includes(newStatus))
      throw conflict(`Нельзя сменить статус задачи с ${quoted(TASK_STATUS, task.status)} на ${quoted(TASK_STATUS, newStatus)}`);
    if ((newStatus === "ASSIGNED" || newStatus === "IN_PROGRESS") && task.assigned_to === null)
      throw invalid("Назначьте специалиста, прежде чем начинать задачу");
    if (newStatus === "COMPLETED" && !(task.resolution_notes ?? "").trim()) throw invalid("Чтобы выполнить задачу, заполните описание выполненных работ");
    details.status = { from: task.status, to: newStatus };
    task.status = newStatus;
    task.completed_at = newStatus === "COMPLETED" ? nowIso() : null;
    syncDefectStatus(ctx, task);
  }
  task.updated_at = nowIso();
  logActivity(ctx, "MAINTENANCE_TASK", task.id, "status" in details ? "status_changed" : "updated", details);
  return task;
}

// --- Reports ----------------------------------------------------------------------------------------------------

const MAX_REPORT_IMAGES = 12;

export function listReports(ctx: Ctx, params: Params) {
  const plantId = intParam(params, "plant_id");
  const inspectionId = intParam(params, "inspection_id");
  const search = strParam(params, "search");
  const rows = ctx.db.reports.filter((r) => {
    const i = byId(ctx.db.inspections, r.inspection_id);
    const plant = i && byId(ctx.db.plants, i.plant_id);
    return (
      !!i &&
      (!plantId || i.plant_id === plantId) &&
      (!inspectionId || r.inspection_id === inspectionId) &&
      (contains(r.report_number, search) || contains(i.title, search) || contains(plant?.name, search))
    );
  });
  const page = sortAndPage(rows, paging(params), { generated_at: (r) => r.generated_at, report_number: (r) => r.report_number }, "-generated_at");
  return { ...page, items: page.items.map((r) => reportRead(ctx, r)) };
}

export function getReport(ctx: Ctx, id: number): ReportRow {
  const r = byId(ctx.db.reports, id);
  if (!r) throw notFound("Report");
  return r;
}

export async function generateReport(ctx: Ctx, inspectionId: number): Promise<ReportRow> {
  const inspection = getInspection(ctx, inspectionId);
  if (inspection.status === "PROCESSING") throw conflict("Дождитесь завершения диагностики, прежде чем формировать отчёт");
  const user = ctx.requireUser();
  const plant = getPlant(ctx, inspection.plant_id);
  const now = new Date();
  const sequence = ctx.db.reports.filter((r) => r.inspection_id === inspectionId).length + 1;
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, "");
  const reportNumber = `SIP-${stamp}-${String(inspectionId).padStart(5, "0")}-${String(sequence).padStart(2, "0")}`;
  const defects = ctx.db.defects.filter((d) => d.inspection_id === inspectionId).sort((a, b) => a.id - b.id);
  const defectIds = new Set(defects.map((d) => d.id));
  const tasks = ctx.db.tasks.filter((t) => t.defect_id !== null && defectIds.has(t.defect_id)).sort((a, b) => a.id - b.id);
  const mission = byId(ctx.db.missions, inspection.mission_id);
  let simulated = defects.some((d) => d.detection_source === "DEMO");
  const images: ReportImage[] = [];
  let missionInfo: Record<string, unknown> | null = null;
  if (mission) {
    const captures = ctx.db.captures.filter((c) => c.inspection_id === inspectionId).sort((a, b) => a.id - b.id);
    const withDefects = new Set(defects.map((d) => d.captured_image_id).filter(Boolean));
    const panelCodes = new Map(defects.map((d) => [d.captured_image_id, d.panel_identifier]));
    for (const c of captures.filter((c) => withDefects.has(c.id)).slice(0, MAX_REPORT_IMAGES)) {
      const blob = await ctx.files.get(c.file_key);
      if (blob) images.push({ id: c.id, name: `${panelCodes.get(c.id) ?? "панель"} · снимок точки маршрута`, image_type: c.image_type, mime: c.mime_type, data: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height });
    }
    simulated = true;
    const drone = byId(ctx.db.drones, mission.drone_id)!;
    missionInfo = {
      code: mission.code,
      drone_name: drone.name,
      drone_model: drone.model,
      drone_serial: drone.serial_number,
      rows: mission.rows.join(", "),
      scanned: mission.scanned_panels,
      total: mission.total_panels,
      status: mission.status,
      started_at: mission.started_at,
      completed_at: mission.completed_at,
      altitude: mission.altitude,
      speed: mission.speed,
      models: [...new Set(captures.map((c) => c.model_name).filter(Boolean))].sort().join(", "),
    };
  } else {
    const all = ctx.db.images.filter((m) => m.inspection_id === inspectionId).sort((a, b) => a.id - b.id);
    const withDefects = new Set(defects.map((d) => d.image_id));
    const ordered = [...all].sort((a, b) => Number(!withDefects.has(a.id)) - Number(!withDefects.has(b.id)) || a.id - b.id).slice(0, MAX_REPORT_IMAGES);
    for (const m of ordered) {
      const blob = await ctx.files.get(m.file_key);
      if (blob) images.push({ id: m.id, name: m.original_file_name, image_type: m.image_type, mime: m.mime_type, data: new Uint8Array(await blob.arrayBuffer()), width: m.width, height: m.height });
    }
  }
  const demoScenario = !!mission && defects.some((d) => d.detection_source === "DEMO");
  const disclaimer = demoScenario
    ? "Демо-сценарий: полёт дрона смоделирован, дефекты взяты из симулированной разметки цифрового двойника (источник ДЕМО), модель ИИ не применялась, значений уверенности нет."
    : mission
      ? "Полёт дрона и все снимки смоделированы (синтетические рендеры 3D-цифрового двойника). Обнаружения получены симулированным детектором браузерной версии по смоделированной разметке панелей; значения уверенности смоделированы и не являются оценкой качества распознавания; температуры на ИК-снимках смоделированы."
      : simulated
        ? defects.some((d) => d.diagnostic_run_id !== null)
          ? UPLOAD_PROVIDER.disclaimer
          : "Записи ДЕМО: история инспекций сгенерирована services/mock (seed 42), модель ИИ не применялась, значений уверенности нет."
        : null;
  const pdf = await renderReport(
    {
      platform_name: "SMART SOLAR INSPECTION & MONITORING",
      report_number: reportNumber,
      generated_at: now.toISOString(),
      generated_by: user.full_name,
      plant,
      inspection,
      defects,
      images,
      tasks: tasks.map((t) => ({ ...t, assignee: byId(ctx.db.users, t.assigned_to)?.full_name ?? null })),
      simulated,
      disclaimer,
      mission: missionInfo,
      by_image: (d) => (mission ? d.captured_image_id : d.image_id),
    },
    await ctx.fonts(),
  );
  const key = `reports/${inspectionId}/${reportNumber}.pdf`;
  await ctx.files.put(key, pdf);
  const report: ReportRow = {
    id: nextId(ctx.db, "reports"),
    inspection_id: inspectionId,
    report_number: reportNumber,
    file_key: key,
    file_size: pdf.size,
    defect_count: defects.length,
    contains_simulated_results: simulated,
    generated_at: now.toISOString(),
    generated_by: user.id,
  };
  ctx.db.reports.push(report);
  logActivity(ctx, "REPORT", report.id, "generated", { inspection_id: inspectionId, report_number: reportNumber });
  return report;
}

// --- Dashboard, activity, users ---------------------------------------------------------------------------------

export function overview(ctx: Ctx) {
  const db = ctx.db;
  return {
    total_plants: db.plants.length,
    total_capacity_mw: db.plants.reduce((s, p) => s + p.installed_capacity_mw, 0),
    total_inspections: db.inspections.length,
    total_defects: db.defects.length,
    critical_defects: db.defects.filter((d) => d.severity === "CRITICAL" && OPEN_DEFECT_STATUSES.includes(d.status)).length,
    open_tasks: db.tasks.filter((t) => OPEN_TASKS.includes(t.status)).length,
    total_panels: db.panels.length,
    inspected_panels: db.panels.filter((p) => p.inspection_status === "INSPECTED").length,
    active_missions: db.missions.filter((m) => ["RUNNING", "PAUSED", "RETURNING"].includes(m.status)).length,
    total_missions: db.missions.length,
    contains_demo_data: db.plants.some((p) => p.is_demo) || db.defects.some((d) => d.detection_source === "DEMO"),
    plants_by_status: countBy(db.plants, (p) => p.status),
  };
}

function monthStart(d: Date, back: number): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1));
  return x.toISOString().slice(0, 7);
}

export function inspectionTrends(ctx: Ctx, params: Params) {
  const months = intParam(params, "months") ?? 12;
  if (months < 1 || months > 36) throw validationError([{ loc: ["query", "months"], msg: "Input should be between 1 and 36" }]);
  const today = new Date();
  const start = monthStart(today, months - 1);
  const inspections = ctx.db.inspections.filter((i) => i.inspection_date.slice(0, 7) >= start);
  const byMonth = countBy(inspections, (i) => i.inspection_date.slice(0, 7));
  const monthOf = new Map(ctx.db.inspections.map((i) => [i.id, i.inspection_date.slice(0, 7)]));
  const defects = countBy(
    ctx.db.defects.filter((d) => (monthOf.get(d.inspection_id) ?? "") >= start),
    (d) => monthOf.get(d.inspection_id)!,
  );
  return Array.from({ length: months }, (_, k) => {
    const key = monthStart(today, months - 1 - k);
    return { period: key, inspections: byMonth[key] ?? 0, defects: defects[key] ?? 0 };
  });
}

export function defectStatistics(ctx: Ctx, params: Params) {
  const plantId = intParam(params, "plant_id");
  const defects = ctx.db.defects.filter((d) => !plantId || d.plant_id === plantId);
  return {
    by_severity: countBy(defects, (d) => d.severity),
    by_category: countBy(defects, (d) => d.defect_type),
    by_status: countBy(defects, (d) => d.status),
    by_source: countBy(defects, (d) => d.detection_source),
    tasks_by_status: countBy(
      ctx.db.tasks.filter((t) => !plantId || t.plant_id === plantId),
      (t) => t.status,
    ),
  };
}

export function listActivity(ctx: Ctx, params: Params) {
  const type = strParam(params, "entity_type");
  const entityId = intParam(params, "entity_id");
  const limit = intParam(params, "limit") ?? 20;
  if (limit < 1 || limit > 200) throw validationError([{ loc: ["query", "limit"], msg: "Input should be between 1 and 200" }]);
  return ctx.db.activity
    .filter((a) => (!type || a.entity_type === type) && (!entityId || a.entity_id === entityId))
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .slice(0, limit)
    .map((a) => activityRead(ctx, a));
}

export function imagesOf(ctx: Ctx, inspectionId: number) {
  getInspection(ctx, inspectionId);
  return ctx.db.images
    .filter((m) => m.inspection_id === inspectionId)
    .sort((a, b) => a.id - b.id)
    .map(imageRead);
}


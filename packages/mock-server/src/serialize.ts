// Row -> API payload conversion (the Pydantic *Read schemas of the former API).
import type {
  Activity,
  Defect,
  DiagnosticRun,
  Inspection,
  InspectionDetail,
  InspectionImage,
  MaintenanceTask,
  Plant,
  Report,
  User,
  UserRef,
} from "@si/contracts/api";
import type { CapturedImage, Drone, Mission, MissionDetail, Panel, PanelDefect, Waypoint } from "@si/contracts/twin";
import { CATALOG, OPEN_DEFECT_STATUSES } from "./catalog";
import { fileUrl, type Ctx } from "./context";
import type {
  ActivityRow,
  CaptureRow,
  DefectRow,
  DroneRow,
  ImageRow,
  InspectionRow,
  MissionRow,
  PanelRow,
  PlantRow,
  ReportRow,
  RunRow,
  TaskRow,
  UserRow,
  WaypointRow,
} from "./types";
import { byId, countBy, notFound } from "./util";

export const userRef = (u: UserRow | undefined | null): UserRef | null => (u ? { id: u.id, full_name: u.full_name, role: u.role } : null);

export const userRead = (u: UserRow): User => ({
  id: u.id,
  full_name: u.full_name,
  email: u.email,
  role: u.role,
  is_active: u.is_active,
  created_at: u.created_at,
});

// --- Plants ---------------------------------------------------------------------------------------

export function plantListItem(ctx: Ctx, p: PlantRow): Plant {
  const inspections = ctx.db.inspections.filter((i) => i.plant_id === p.id);
  const dates = inspections.filter((i) => i.status !== "PLANNED").map((i) => i.inspection_date).sort();
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    location_name: p.location_name,
    latitude: p.latitude,
    longitude: p.longitude,
    installed_capacity_mw: p.installed_capacity_mw,
    panel_count: p.panel_count,
    panel_manufacturer: p.panel_manufacturer,
    commissioning_date: p.commissioning_date,
    status: p.status,
    is_demo: p.is_demo,
    has_boundary: p.boundary !== null,
    layout_rows: p.layout_rows,
    layout_panels_per_row: p.layout_panels_per_row,
    sim_seed: p.sim_seed,
    sim_defect_rate: p.sim_defect_rate,
    created_at: p.created_at,
    updated_at: p.updated_at,
    latest_inspection_date: dates.at(-1) ?? null,
    inspection_count: inspections.length,
    open_defects: ctx.db.defects.filter((d) => d.plant_id === p.id && OPEN_DEFECT_STATUSES.includes(d.status)).length,
  };
}

export function getPlant(ctx: Ctx, id: number): PlantRow {
  const p = byId(ctx.db.plants, id);
  if (!p) throw notFound("Solar plant");
  return p;
}

// --- Twin ---------------------------------------------------------------------------------------

export function openDefectCount(ctx: Ctx, panelId: number): number {
  return ctx.db.defects.filter((d) => d.panel_id === panelId && OPEN_DEFECT_STATUSES.includes(d.status)).length;
}

export function panelRead(ctx: Ctx, p: PanelRow, openDefects?: number): Panel {
  return {
    id: p.id,
    code: p.code,
    row_label: p.row_label,
    row_index: p.row_index,
    col_index: p.col_index,
    position: [...p.position],
    inspection_status: p.inspection_status,
    condition: p.condition,
    last_inspected_at: p.last_inspected_at,
    open_defects: openDefects ?? openDefectCount(ctx, p.id),
    sim_condition: structuredClone(p.sim_condition),
  };
}

export const droneRead = (d: DroneRow): Drone => ({
  id: d.id,
  name: d.name,
  model: d.model,
  serial_number: d.serial_number,
  is_simulated: d.is_simulated,
  status: d.status,
});

export function panelDefectRead(ctx: Ctx, d: DefectRow): PanelDefect {
  const inspection = byId(ctx.db.inspections, d.inspection_id);
  return {
    id: d.id,
    defect_type: d.defect_type,
    title: d.title,
    severity: d.severity,
    status: d.status,
    confidence_score: d.confidence_score,
    detection_source: d.detection_source,
    image_type: d.image_type,
    panel_u: d.panel_u,
    panel_v: d.panel_v,
    inspection_id: d.inspection_id,
    mission_id: inspection?.mission_id ?? null,
    created_at: d.created_at,
  };
}

// --- Missions -------------------------------------------------------------------------------------

export function missionRead(ctx: Ctx, m: MissionRow): Mission {
  const plant = byId(ctx.db.plants, m.plant_id);
  const drone = byId(ctx.db.drones, m.drone_id)!;
  const inspection = ctx.db.inspections.find((i) => i.mission_id === m.id);
  return {
    id: m.id,
    code: m.code,
    plant_id: m.plant_id,
    plant_name: plant?.name ?? "",
    drone: droneRead(drone),
    inspection_id: inspection?.id ?? null,
    status: m.status,
    rows: [...m.rows],
    altitude: m.altitude,
    speed: m.speed,
    total_panels: m.total_panels,
    scanned_panels: m.scanned_panels,
    defects_found: m.defects_found,
    current_waypoint_seq: m.current_waypoint_seq,
    telemetry: m.telemetry ? structuredClone(m.telemetry) : null,
    is_simulated: drone.is_simulated,
    flown_by_server: m.flown_by_server,
    purpose: m.purpose,
    target_defect_ids: m.target_defect_ids ? [...m.target_defect_ids] : null,
    started_at: m.started_at,
    completed_at: m.completed_at,
    created_by: userRef(byId(ctx.db.users, m.created_by)),
    created_at: m.created_at,
  };
}

export function waypointRead(ctx: Ctx, w: WaypointRow): Waypoint {
  return {
    id: w.id,
    seq: w.seq,
    kind: w.kind,
    position: [...w.position],
    look_at: w.look_at ? [...w.look_at] : null,
    panel_id: w.panel_id,
    panel_code: byId(ctx.db.panels, w.panel_id)?.code ?? null,
    status: w.status,
  };
}

export function missionDetail(ctx: Ctx, m: MissionRow): MissionDetail {
  const waypoints = ctx.db.waypoints.filter((w) => w.mission_id === m.id).sort((a, b) => a.seq - b.seq);
  return { ...missionRead(ctx, m), waypoints: waypoints.map((w) => waypointRead(ctx, w)) };
}

// --- Inspections ------------------------------------------------------------------------------------

export function inspectionRead(ctx: Ctx, i: InspectionRow): Inspection {
  const plant = byId(ctx.db.plants, i.plant_id)!;
  return {
    id: i.id,
    plant_id: i.plant_id,
    plant: { id: plant.id, name: plant.name, location_name: plant.location_name, is_demo: plant.is_demo },
    title: i.title,
    description: i.description,
    inspection_type: i.inspection_type,
    inspection_date: i.inspection_date,
    status: i.status,
    total_images: i.total_images,
    total_defects: i.total_defects,
    creator: userRef(byId(ctx.db.users, i.created_by)),
    completed_at: i.completed_at,
    created_at: i.created_at,
    updated_at: i.updated_at,
  };
}

export const runRead = (r: RunRow): DiagnosticRun => ({
  id: r.id,
  inspection_id: r.inspection_id,
  provider: r.provider,
  provider_version: r.provider_version,
  is_simulated: r.is_simulated,
  status: r.status,
  images_processed: r.images_processed,
  defects_created: r.defects_created,
  error_message: r.error_message,
  started_at: r.started_at,
  finished_at: r.finished_at,
});

export function latestRun(ctx: Ctx, inspectionId: number): RunRow | undefined {
  return ctx.db.runs.filter((r) => r.inspection_id === inspectionId).sort((a, b) => b.started_at.localeCompare(a.started_at) || b.id - a.id)[0];
}

export function inspectionDetail(ctx: Ctx, i: InspectionRow): InspectionDetail {
  const defects = ctx.db.defects.filter((d) => d.inspection_id === i.id);
  const run = latestRun(ctx, i.id);
  return {
    ...inspectionRead(ctx, i),
    defects_by_severity: countBy(defects, (d) => d.severity),
    images_by_type: countBy(ctx.db.images.filter((m) => m.inspection_id === i.id), (m) => m.image_type),
    has_simulated_results: defects.some((d) => d.detection_source === "DEMO"),
    latest_run: run ? runRead(run) : null,
  };
}

export const imageRead = (m: ImageRow): InspectionImage => ({
  id: m.id,
  inspection_id: m.inspection_id,
  original_file_name: m.original_file_name,
  image_type: m.image_type,
  mime_type: m.mime_type,
  file_size: m.file_size,
  width: m.width,
  height: m.height,
  latitude: m.latitude,
  longitude: m.longitude,
  captured_at: m.captured_at,
  uploaded_at: m.uploaded_at,
  url: fileUrl(m.file_key),
});

// --- Defects, tasks, reports, activity ---------------------------------------------------------------

export function defectRead(ctx: Ctx, d: DefectRow): Defect {
  const plant = byId(ctx.db.plants, d.plant_id)!;
  const inspection = byId(ctx.db.inspections, d.inspection_id)!;
  return {
    id: d.id,
    inspection_id: d.inspection_id,
    plant_id: d.plant_id,
    image_id: d.image_id,
    plant: { id: plant.id, name: plant.name },
    inspection: { id: inspection.id, title: inspection.title, inspection_date: inspection.inspection_date },
    defect_type: d.defect_type,
    title: d.title,
    description: d.description,
    severity: d.severity,
    confidence_score: d.confidence_score,
    latitude: d.latitude,
    longitude: d.longitude,
    panel_identifier: d.panel_identifier,
    bounding_box: d.bounding_box ? { ...d.bounding_box } : null,
    recommendation: d.recommendation,
    detection_source: d.detection_source,
    status: d.status,
    created_at: d.created_at,
    updated_at: d.updated_at,
  };
}

export const modalityOf = (d: DefectRow) => CATALOG[d.defect_type].modality;

export function taskRead(ctx: Ctx, t: TaskRow): MaintenanceTask {
  const plant = byId(ctx.db.plants, t.plant_id)!;
  const defect = byId(ctx.db.defects, t.defect_id);
  return {
    id: t.id,
    plant_id: t.plant_id,
    plant: { id: plant.id, name: plant.name },
    defect_id: t.defect_id,
    defect: defect ? { id: defect.id, title: defect.title, severity: defect.severity, status: defect.status } : null,
    title: t.title,
    description: t.description,
    priority: t.priority,
    status: t.status,
    assignee: userRef(byId(ctx.db.users, t.assigned_to)),
    creator: userRef(byId(ctx.db.users, t.created_by)),
    due_date: t.due_date,
    completed_at: t.completed_at,
    resolution_notes: t.resolution_notes,
    crew: t.crew,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}

export function reportRead(ctx: Ctx, r: ReportRow): Report {
  const inspection = byId(ctx.db.inspections, r.inspection_id)!;
  const plant = byId(ctx.db.plants, inspection.plant_id)!;
  return {
    id: r.id,
    inspection_id: r.inspection_id,
    inspection: { id: inspection.id, title: inspection.title, inspection_date: inspection.inspection_date, plant_id: inspection.plant_id },
    plant_name: plant.name,
    report_number: r.report_number,
    file_size: r.file_size,
    defect_count: r.defect_count,
    contains_simulated_results: r.contains_simulated_results,
    generated_at: r.generated_at,
    generator: userRef(byId(ctx.db.users, r.generated_by)),
  };
}

export const activityRead = (ctx: Ctx, a: ActivityRow): Activity => ({
  id: a.id,
  user: userRef(byId(ctx.db.users, a.user_id)),
  entity_type: a.entity_type as Activity["entity_type"],
  entity_id: a.entity_id,
  action: a.action,
  details: a.details ? structuredClone(a.details) : null,
  created_at: a.created_at,
});

export function captureRead(ctx: Ctx, c: CaptureRow): CapturedImage {
  return {
    id: c.id,
    mission_id: c.mission_id,
    inspection_id: c.inspection_id,
    panel_id: c.panel_id,
    panel_code: byId(ctx.db.panels, c.panel_id)?.code ?? "",
    waypoint_seq: byId(ctx.db.waypoints, c.waypoint_id)?.seq ?? 0,
    image_type: c.image_type,
    status: c.status,
    url: fileUrl(c.file_key),
    width: c.width,
    height: c.height,
    panel_bbox: c.panel_bbox ? [...c.panel_bbox] : null,
    detections: c.detections.map((d) => ({ ...d, bbox: [...d.bbox] as [number, number, number, number] })),
    model_name: c.model_name,
    inference_ms: c.inference_ms,
    error_message: c.error_message,
    created_at: c.created_at,
  };
}

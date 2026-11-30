// Drone capture pipeline: images -> simulated detector -> defects -> panel status -> events
// (app/services/captures.py) and repair control (app/services/repair.py).
// Idempotent per waypoint: re-uploading a processed waypoint returns the stored result, and defects
// are unique per (inspection, panel, defect type), so retries never create duplicates.
import type { CaptureDetection, CaptureResult } from "@si/contracts/twin";
import type { ImageType } from "@si/contracts/api";
import { CATALOG, CLASS_MAP, classify, describeRule, GT_KINDS, IMAGE_TYPE, label, MISSION_STATUS, PRIORITY_FROM_SEVERITY, quoted, THERMAL_TYPES } from "../catalog";
import { fileUrl, type Ctx } from "../context";
import { detectCapture, type Modality } from "../detector";
import { offsetToLatLon } from "../geometry";
import { captureRead, getPlant, panelRead } from "../serialize";
import type { CaptureRow, DefectRow, MissionRow, PanelRow, TaskRow, WaypointRow } from "../types";
import { byId, conflict, invalid, nextId, notFound, nowIso, paging, sortAndPage, type Params } from "../util";
import { probeImage } from "./images";
import { createMission, getMission, statusEvent, type MissionCreate } from "./missions";
import { activeMission, recomputeCondition } from "./twin";

const ACCEPTING = ["RUNNING", "PAUSED", "RETURNING"];
const MODALITIES: [ImageType, Modality][] = [
  ["RGB", "rgb"],
  ["THERMAL", "thermal"],
];
const MAX_CAPTURE_BYTES = 8 * 1024 * 1024;
const PANEL_CENTRE_MARGIN = 0;

export function parseBbox(raw: string, width: number, height: number): [number, number, number, number] {
  const parts = raw.split(",").map(Number);
  if (parts.length !== 4 || parts.some((v) => !Number.isFinite(v))) throw invalid("panel_bbox должен иметь вид 'x0,y0,x1,y1'");
  const [x0, y0, x1, y1] = [Math.max(0, parts[0]), Math.max(0, parts[1]), Math.min(width, parts[2]), Math.min(height, parts[3])];
  if (x1 - x0 < 8 || y1 - y0 < 8) throw invalid("panel_bbox пуст или выходит за пределы изображения");
  return [x0, y0, x1, y1];
}

function inspectWaypoint(ctx: Ctx, m: MissionRow, waypointId: number): [WaypointRow, PanelRow] {
  const wp = byId(ctx.db.waypoints, waypointId);
  if (!wp || wp.mission_id !== m.id) throw notFound("Waypoint");
  const panel = byId(ctx.db.panels, wp.panel_id);
  if (wp.kind !== "INSPECT" || !panel) throw invalid("Снимки принимаются только в точках маршрута INSPECT");
  return [wp, panel];
}

function captureResult(ctx: Ctx, wp: WaypointRow, panel: PanelRow, caps: Record<ImageType, CaptureRow>, error?: string): CaptureResult {
  const detections: CaptureDetection[] = [];
  for (const [itype] of MODALITIES) {
    for (const det of caps[itype].detections) {
      const d = byId(ctx.db.defects, det.defect_id);
      if (!det.kept || !d) continue;
      detections.push({
        defect_id: d.id,
        defect_type: d.defect_type,
        severity: d.severity,
        confidence: det.confidence,
        image_type: itype,
        bbox: [...det.bbox],
        panel_u: det.panel_u,
        panel_v: det.panel_v,
      });
    }
  }
  const failed = caps.RGB.status === "FAILED" || caps.THERMAL.status === "FAILED";
  return {
    capture_id: caps.RGB.id,
    waypoint_id: wp.id,
    panel_id: panel.id,
    panel_code: panel.code,
    status: failed ? "FAILED" : "PROCESSED",
    rgb_url: fileUrl(caps.RGB.file_key),
    thermal_url: fileUrl(caps.THERMAL.file_key),
    detections,
    panel: panelRead(ctx, panel),
    error: error ?? caps.RGB.error_message ?? caps.THERMAL.error_message ?? null,
  };
}

export interface CaptureUpload {
  waypoint_id: number;
  panel_bbox: string;
  rgb: Blob;
  thermal: Blob;
  meta: Record<string, unknown> | null;
}

export async function processCapture(ctx: Ctx, missionId: number, up: CaptureUpload): Promise<CaptureResult> {
  const mission = getMission(ctx, missionId);
  const [wp, panel] = inspectWaypoint(ctx, mission, up.waypoint_id);
  const existing = ctx.db.captures.filter((c) => c.waypoint_id === wp.id);
  if (existing.length === 2 && existing.every((c) => c.status === "PROCESSED")) {
    const caps = Object.fromEntries(existing.map((c) => [c.image_type, c])) as Record<ImageType, CaptureRow>;
    return captureResult(ctx, wp, panel, caps); // idempotent replay
  }
  if (!ACCEPTING.includes(mission.status)) throw conflict(`Миссия в статусе ${quoted(MISSION_STATUS, mission.status)}; снимки не принимаются`);
  const inspection = ctx.db.inspections.find((i) => i.mission_id === mission.id);
  if (!inspection) throw conflict("У миссии нет инспекции (миссия была запущена?)");

  // Validate both files before anything is stored.
  const probes: Partial<Record<ImageType, Awaited<ReturnType<typeof probeImage>>>> = {};
  for (const [itype] of MODALITIES) {
    const blob = itype === "RGB" ? up.rgb : up.thermal;
    if (blob.size > MAX_CAPTURE_BYTES) throw invalid("Снимок превышает 8 МБ");
    probes[itype] = await probeImage(blob);
  }
  const bbox = parseBbox(up.panel_bbox, probes.RGB!.width ?? 640, probes.RGB!.height ?? 640);

  const caps = {} as Record<ImageType, CaptureRow>;
  for (const [itype] of MODALITIES) {
    const blob = itype === "RGB" ? up.rgb : up.thermal;
    const probe = probes[itype]!;
    const key = `captures/${mission.id}/${String(wp.seq).padStart(4, "0")}_${itype.toLowerCase()}_${crypto.randomUUID().slice(0, 8)}.${probe.ext}`;
    await ctx.files.put(key, blob);
    let cap = existing.find((c) => c.image_type === itype);
    if (cap) {
      await ctx.files.remove(cap.file_key);
    } else {
      cap = {
        id: nextId(ctx.db, "captures"),
        mission_id: mission.id,
        inspection_id: inspection.id,
        waypoint_id: wp.id,
        panel_id: panel.id,
        image_type: itype,
        file_key: key,
        mime_type: probe.mime,
        file_size: blob.size,
        width: probe.width ?? 640,
        height: probe.height ?? 640,
        panel_bbox: bbox,
        status: "PENDING",
        detections: [],
        model_name: null,
        inference_ms: null,
        error_message: null,
        meta: up.meta,
        created_at: nowIso(),
      };
      ctx.db.captures.push(cap);
    }
    Object.assign(cap, { file_key: key, mime_type: probe.mime, file_size: blob.size, width: probe.width ?? 640, height: probe.height ?? 640 });
    Object.assign(cap, { status: "PENDING", detections: [], error_message: null, meta: up.meta, panel_bbox: bbox });
    caps[itype] = cap;
  }

  const newDefects = applyDetections(ctx, mission, inspection.id, panel, caps, bbox);
  const remaining = verifyCapture(ctx, mission, panel, caps, newDefects);

  const now = nowIso();
  panel.inspection_status = "INSPECTED";
  panel.last_inspected_at = now;
  recomputeCondition(ctx, panel);
  wp.status = "CAPTURED";
  mission.scanned_panels = new Set(ctx.db.captures.filter((c) => c.mission_id === mission.id && c.status === "PROCESSED").map((c) => c.panel_id)).size;
  mission.defects_found = ctx.db.defects.filter((d) => d.inspection_id === inspection.id).length;

  const result = captureResult(ctx, wp, panel, caps);
  ctx.emit("capture.processed", result, { plant_id: mission.plant_id, mission_id: mission.id });
  for (const d of remaining) emitDefectCreated(ctx, d, panel, mission);
  for (const task of autoTasks(ctx, mission, panel, remaining)) emitTaskCreated(ctx, task, panel, mission);
  ctx.emit("panel.updated", result.panel, { plant_id: mission.plant_id });
  statusEvent(ctx, mission); // scanned / defect counters of the dashboard mission panel
  return result;
}

export function emitDefectCreated(ctx: Ctx, d: DefectRow, panel: PanelRow, mission: MissionRow) {
  ctx.emit(
    "defect.created",
    {
      id: d.id,
      panel_id: panel.id,
      panel_code: panel.code,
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
      mission_id: mission.id,
      created_at: d.created_at,
    },
    { plant_id: mission.plant_id },
  );
}

export function emitTaskCreated(ctx: Ctx, t: TaskRow, panel: PanelRow, mission: MissionRow) {
  ctx.emit(
    "task.created",
    { id: t.id, title: t.title, priority: t.priority, status: t.status, defect_id: t.defect_id, panel_code: panel.code, mission_id: mission.id, created_at: t.created_at },
    { plant_id: mission.plant_id },
  );
}

/** O&M work order for every CRITICAL/HIGH defect found by the drone (defect -> task -> crew). */
export function autoTasks(ctx: Ctx, mission: MissionRow, panel: PanelRow, defects: DefectRow[]): TaskRow[] {
  const out: TaskRow[] = [];
  for (const d of defects) {
    if (d.severity !== "CRITICAL" && d.severity !== "HIGH") continue;
    const now = nowIso();
    const task: TaskRow = {
      id: nextId(ctx.db, "tasks"),
      plant_id: mission.plant_id,
      defect_id: d.id,
      title: `${panel.code}: ${d.title}`,
      description: `Создана автоматически по результатам миссии дрона ${mission.code}.`,
      priority: PRIORITY_FROM_SEVERITY[d.severity],
      status: "OPEN",
      assigned_to: null,
      due_date: null,
      completed_at: null,
      resolution_notes: null,
      crew: null,
      created_by: ctx.userId,
      created_at: now,
      updated_at: now,
    };
    ctx.db.tasks.push(task);
    out.push(task);
  }
  return out;
}

function applyDetections(ctx: Ctx, mission: MissionRow, inspectionId: number, panel: PanelRow, caps: Record<ImageType, CaptureRow>, bbox: [number, number, number, number]): DefectRow[] {
  const [px0, py0, px1, py1] = bbox;
  const panelArea = Math.max(1, (px1 - px0) * (py1 - py0));
  const plant = getPlant(ctx, mission.plant_id);
  const [lat, lon] = offsetToLatLon(plant.latitude, plant.longitude, panel.position[0], panel.position[2]);
  const created: DefectRow[] = [];
  for (const [itype, modality] of MODALITIES) {
    const cap = caps[itype];
    const response = detectCapture(panel, modality, bbox, [cap.width, cap.height]);
    cap.model_name = `${response.model.name} v${response.model.version}`;
    cap.inference_ms = response.inference_ms;
    const best = new Map<string, CaptureRow["detections"][number]>();
    const raw: CaptureRow["detections"] = [];
    for (const det of response.detections) {
      const [x0, y0, x1, y1] = det.bbox;
      const u = ((x0 + x1) / 2 - px0) / (px1 - px0);
      const v = ((y0 + y1) / 2 - py0) / (py1 - py0);
      const type = CLASS_MAP[modality][det.class_name];
      const m = PANEL_CENTRE_MARGIN;
      const kept = !!type && -m <= u && u <= 1 + m && -m <= v && v <= 1 + m;
      const entry = { ...det, kept, panel_u: round4(Math.min(1, Math.max(0, u))), panel_v: round4(Math.min(1, Math.max(0, v))), defect_id: null as number | null };
      raw.push(entry);
      if (kept && (!best.has(type) || det.confidence > best.get(type)!.confidence)) best.set(type, entry);
    }
    for (const [type, det] of best) {
      const defectType = type as DefectRow["defect_type"];
      const [x0, y0, x1, y1] = det.bbox;
      const meas = det.measurements;
      const sev = classify(
        defectType,
        {
          panel_area_fraction: ((x1 - x0) * (y1 - y0)) / panelArea,
          delta_t_c: meas.max_temp_c !== null ? meas.max_temp_c - (meas.median_temp_c ?? 0) : 0,
        },
        det.confidence,
      );
      let defect = ctx.db.defects.find((d) => d.inspection_id === inspectionId && d.panel_id === panel.id && d.defect_type === defectType);
      const isNew = !defect;
      if (!defect) {
        const now = nowIso();
        defect = {
          id: nextId(ctx.db, "defects"),
          inspection_id: inspectionId,
          plant_id: mission.plant_id,
          image_id: null,
          defect_type: defectType,
          title: `${CATALOG[defectType].label} · ${panel.code}`,
          description: null,
          severity: sev.severity,
          confidence_score: null,
          latitude: Math.round(lat * 1e7) / 1e7,
          longitude: Math.round(lon * 1e7) / 1e7,
          panel_identifier: panel.code,
          bounding_box: null,
          recommendation: CATALOG[defectType].recommendation,
          detection_source: "AI_MODEL",
          status: sev.status,
          diagnostic_run_id: null,
          panel_id: panel.id,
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
      } else if (det.confidence <= (defect.confidence_score ?? 0)) {
        det.defect_id = defect.id;
        continue;
      }
      defect.severity = sev.severity;
      defect.confidence_score = round4(det.confidence);
      defect.bounding_box = { x: Math.trunc(x0), y: Math.trunc(y0), width: Math.max(1, Math.trunc(x1 - x0)), height: Math.max(1, Math.trunc(y1 - y0)) };
      defect.image_type = itype;
      defect.panel_u = det.panel_u;
      defect.panel_v = det.panel_v;
      defect.model_name = cap.model_name;
      defect.description =
        `Обнаружено симулированным детектором ${cap.model_name} на ${label(IMAGE_TYPE, itype)}-снимке смоделированного цифрового двойника ` +
        `(браузерная версия: результат выводится из смоделированной разметки панели, модель YOLO не запускается). ${describeRule(sev)}.`;
      defect.captured_image_id = cap.id;
      defect.updated_at = nowIso();
      det.defect_id = defect.id;
      if (isNew) created.push(defect);
    }
    cap.detections = raw;
    cap.status = "PROCESSED";
  }
  return created;
}

const round4 = (v: number) => Math.round(v * 10_000) / 10_000;

export function listCaptures(ctx: Ctx, params: Params) {
  const p = paging(params);
  let rows = ctx.db.captures;
  for (const key of ["mission_id", "inspection_id", "panel_id"] as const) {
    if (params[key]) rows = rows.filter((c) => c[key] === Number(params[key]));
  }
  if (params.image_type) rows = rows.filter((c) => c.image_type === params.image_type);
  if (params.status) rows = rows.filter((c) => c.status === params.status);
  if (params.with_detections === "true") rows = rows.filter((c) => c.detections.length > 0);
  const page = sortAndPage(rows, p, { created_at: (c) => c.created_at }, "-created_at");
  return { ...page, items: page.items.map((c) => captureRead(ctx, c)) };
}

// --- Repair control (storyboard scenario 3) ----------------------------------------------------------

/** The crew fixed it in the simulation: drop the matching simulated defect from the panel. */
function applySimulatedRepair(ctx: Ctx, defect: DefectRow) {
  const panel = byId(ctx.db.panels, defect.panel_id);
  if (!panel) return;
  const kinds = GT_KINDS[defect.defect_type] ?? [];
  const current = panel.sim_condition.defects ?? [];
  const kept = current.filter((d) => !kinds.includes(d.type));
  if (kept.length !== current.length)
    panel.sim_condition = { ...panel.sim_condition, defects: kept, repaired: [...(panel.sim_condition.repaired ?? []), defect.defect_type] };
}

/** Work order done: twin defects wait for the drone re-inspection ("проверка"), others are resolved. */
export function onTaskCompleted(ctx: Ctx, task: TaskRow) {
  const defect = byId(ctx.db.defects, task.defect_id);
  if (!defect || defect.status === "FALSE_POSITIVE") return;
  if (defect.panel_id === null) {
    defect.status = "RESOLVED";
    return;
  }
  defect.status = "UNDER_REVIEW";
  defect.verification_result = null;
  applySimulatedRepair(ctx, defect);
}

export function reinspect(ctx: Ctx, defectId: number): MissionRow {
  const defect = byId(ctx.db.defects, defectId);
  if (!defect) throw notFound("Defect");
  if (defect.panel_id === null) throw invalid("Повторная проверка дроном доступна только для дефектов панелей цифрового двойника");
  if (defect.status === "RESOLVED" || defect.status === "FALSE_POSITIVE") throw conflict("Дефект уже закрыт");
  // One drone, one mission at a time (a planned one is about to be flown).
  const busy = activeMission(ctx, defect.plant_id) ?? ctx.db.missions.find((m) => m.plant_id === defect.plant_id && m.status === "PLANNED");
  if (busy) throw conflict(`Миссия ${busy.code} уже выполняется на этой СЭС`);
  const data: MissionCreate = { plant_id: defect.plant_id, panel_ids: [defect.panel_id] };
  return createMission(ctx, data, { purpose: "REINSPECTION", targetDefectIds: [defect.id] });
}

/** Decide the targeted defects of a re-inspection. Returns the new defects that remain genuinely new. */
function verifyCapture(ctx: Ctx, mission: MissionRow, panel: PanelRow, caps: Record<ImageType, CaptureRow>, newDefects: DefectRow[]): DefectRow[] {
  if (mission.purpose !== "REINSPECTION" || !mission.target_defect_ids?.length) return newDefects;
  const targets = ctx.db.defects.filter((d) => mission.target_defect_ids!.includes(d.id) && d.panel_id === panel.id);
  if (!targets.length) return newDefects;
  const found = new Set(newDefects.map((d) => d.defect_type));
  const remaining: DefectRow[] = [];
  for (const d of newDefects) {
    if (targets.some((t) => t.defect_type === d.defect_type)) {
      // The same finding again: it is the verification result, not a new defect.
      ctx.db.defects = ctx.db.defects.filter((x) => x.id !== d.id);
      for (const c of Object.values(caps)) for (const det of c.detections) if (det.defect_id === d.id) det.defect_id = null;
    } else remaining.push(d);
  }
  const now = nowIso();
  for (const t of targets) {
    const cap = caps[THERMAL_TYPES.has(t.defect_type) ? "THERMAL" : "RGB"];
    t.verification_mission_id = mission.id;
    t.verification_capture_id = cap && cap.status === "PROCESSED" ? cap.id : null;
    t.verified_at = now;
    t.updated_at = now;
    if (found.has(t.defect_type)) {
      t.verification_result = "PERSISTS";
      t.status = "IN_REPAIR";
      const task: TaskRow = {
        id: nextId(ctx.db, "tasks"),
        plant_id: t.plant_id,
        defect_id: t.id,
        title: `${panel.code}: доработка после повторной проверки`,
        description: `Повторная съёмка ${mission.code} показала, что признак сохраняется.`,
        priority: PRIORITY_FROM_SEVERITY[t.severity],
        status: "OPEN",
        assigned_to: null,
        due_date: null,
        completed_at: null,
        resolution_notes: null,
        crew: null,
        created_by: ctx.userId,
        created_at: now,
        updated_at: now,
      };
      ctx.db.tasks.push(task);
      emitTaskCreated(ctx, task, panel, mission);
    } else {
      t.verification_result = "CLEARED";
      t.status = "RESOLVED";
    }
    ctx.emit(
      "defect.verified",
      { id: t.id, panel_id: panel.id, panel_code: panel.code, defect_type: t.defect_type, result: t.verification_result, status: t.status, mission_id: mission.id, mission_code: mission.code },
      { plant_id: t.plant_id },
    );
  }
  return remaining;
}


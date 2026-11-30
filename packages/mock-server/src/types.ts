// Row types of the in-browser backend. They mirror the former SQLAlchemy models
// (legacy/services/api/app/models) closely, so serialisers produce the same API payloads.
import type {
  BoundingBox,
  DefectStatus,
  DefectType,
  DetectionSource,
  EntityType,
  GeoPolygon,
  ImageType,
  InspectionStatus,
  InspectionType,
  PlantStatus,
  RunStatus,
  Severity,
  TaskPriority,
  TaskStatus,
  UserRole,
} from "@si/contracts/api";
import type {
  MissionStatus,
  PanelCondition,
  PanelInspectionStatus,
  SimDefect,
  Telemetry,
  Vec3,
  WaypointKind,
  WaypointStatus,
} from "@si/contracts/twin";

export interface UserRow {
  id: number;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  /** Demo-only: plain password (the mock never leaves the browser). */
  password: string;
  created_at: string;
}

export interface PlantRow {
  id: number;
  name: string;
  description: string | null;
  location_name: string;
  latitude: number;
  longitude: number;
  boundary: GeoPolygon | null;
  installed_capacity_mw: number;
  panel_count: number;
  panel_manufacturer: string | null;
  commissioning_date: string | null;
  status: PlantStatus;
  is_demo: boolean;
  layout_rows: number;
  layout_panels_per_row: number;
  sim_seed: number;
  sim_defect_rate: number;
  created_at: string;
  updated_at: string;
}

export interface SimCondition {
  defects: SimDefect[];
  repaired?: string[];
}

export interface PanelRow {
  id: number;
  plant_id: number;
  code: string;
  row_label: string;
  row_index: number;
  col_index: number;
  position: Vec3;
  inspection_status: PanelInspectionStatus;
  condition: PanelCondition;
  last_inspected_at: string | null;
  /** Simulated ground truth that drives the 3D scene and the simulated detector. */
  sim_condition: SimCondition;
  /** Ground truth at generation time (the demo scenario reads it, repairs do not change it). */
  sim_original: SimCondition;
}

export interface DroneRow {
  id: number;
  plant_id: number;
  name: string;
  model: string;
  serial_number: string;
  is_simulated: boolean;
  status: "IDLE" | "FLYING" | "OFFLINE";
}

export interface MissionRow {
  id: number;
  code: string;
  plant_id: number;
  drone_id: number;
  status: MissionStatus;
  rows: string[];
  altitude: number;
  speed: number;
  total_panels: number;
  scanned_panels: number;
  defects_found: number;
  current_waypoint_seq: number;
  telemetry: (Telemetry & { updated_at: string }) | null;
  purpose: "INSPECTION" | "REINSPECTION";
  target_defect_ids: number[] | null;
  /** Flown by the demo scenario in the worker; the drone simulator only watches it. */
  flown_by_server: boolean;
  started_at: string | null;
  completed_at: string | null;
  created_by: number | null;
  created_at: string;
}

export interface WaypointRow {
  id: number;
  mission_id: number;
  seq: number;
  kind: WaypointKind;
  position: Vec3;
  look_at: Vec3 | null;
  panel_id: number | null;
  status: WaypointStatus;
}

export interface InspectionRow {
  id: number;
  plant_id: number;
  title: string;
  description: string | null;
  inspection_type: InspectionType;
  inspection_date: string;
  status: InspectionStatus;
  total_images: number;
  total_defects: number;
  created_by: number | null;
  completed_at: string | null;
  mission_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ImageRow {
  id: number;
  inspection_id: number;
  file_key: string;
  original_file_name: string;
  image_type: ImageType;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  sha256: string;
  latitude: number | null;
  longitude: number | null;
  captured_at: string | null;
  uploaded_by: number | null;
  uploaded_at: string;
}

export interface RunRow {
  id: number;
  inspection_id: number;
  provider: string;
  provider_version: string;
  is_simulated: boolean;
  status: RunStatus;
  images_processed: number;
  defects_created: number;
  error_message: string | null;
  triggered_by: number | null;
  started_at: string;
  finished_at: string | null;
}

export interface DefectRow {
  id: number;
  inspection_id: number;
  plant_id: number;
  image_id: number | null;
  defect_type: DefectType;
  title: string;
  description: string | null;
  severity: Severity;
  confidence_score: number | null;
  latitude: number | null;
  longitude: number | null;
  panel_identifier: string | null;
  bounding_box: BoundingBox | null;
  recommendation: string | null;
  detection_source: DetectionSource;
  status: DefectStatus;
  diagnostic_run_id: number | null;
  panel_id: number | null;
  captured_image_id: number | null;
  model_name: string | null;
  image_type: ImageType | null;
  panel_u: number | null;
  panel_v: number | null;
  verification_mission_id: number | null;
  verification_capture_id: number | null;
  verification_result: "CLEARED" | "PERSISTS" | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: number;
  plant_id: number;
  defect_id: number | null;
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  assigned_to: number | null;
  due_date: string | null;
  completed_at: string | null;
  resolution_notes: string | null;
  crew: string | null;
  created_by: number | null;
  created_at: string;
  updated_at: string;
}

export interface CaptureDetectionRaw {
  class_name: string;
  class_id: number;
  confidence: number;
  bbox: [number, number, number, number];
  measurements: { area_px: number; max_temp_c: number | null; median_temp_c: number | null };
  kept: boolean;
  panel_u: number;
  panel_v: number;
  defect_id: number | null;
}

export interface CaptureRow {
  id: number;
  mission_id: number;
  inspection_id: number;
  waypoint_id: number;
  panel_id: number;
  image_type: ImageType;
  file_key: string;
  mime_type: string;
  file_size: number;
  width: number;
  height: number;
  panel_bbox: [number, number, number, number] | null;
  status: "PENDING" | "PROCESSED" | "FAILED";
  detections: CaptureDetectionRaw[];
  model_name: string | null;
  inference_ms: number | null;
  error_message: string | null;
  meta: Record<string, unknown> | null;
  created_at: string;
}

export interface ReportRow {
  id: number;
  inspection_id: number;
  report_number: string;
  file_key: string;
  file_size: number;
  defect_count: number;
  contains_simulated_results: boolean;
  generated_at: string;
  generated_by: number | null;
}

export interface ActivityRow {
  id: number;
  user_id: number | null;
  entity_type: EntityType | "MISSION";
  entity_id: number;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface SessionRow {
  token: string;
  user_id: number;
  created_at: string;
}

/** The whole backend state: one JSON document, persisted to IndexedDB by the worker host. */
export interface State {
  version: number;
  seq: Record<string, number>;
  users: UserRow[];
  sessions: SessionRow[];
  plants: PlantRow[];
  panels: PanelRow[];
  drones: DroneRow[];
  missions: MissionRow[];
  waypoints: WaypointRow[];
  inspections: InspectionRow[];
  images: ImageRow[];
  runs: RunRow[];
  defects: DefectRow[];
  tasks: TaskRow[];
  captures: CaptureRow[];
  reports: ReportRow[];
  activity: ActivityRow[];
}

export const STATE_VERSION = 1;

export type Table = Exclude<keyof State, "version" | "seq">;

export function emptyState(): State {
  return {
    version: STATE_VERSION,
    seq: {},
    users: [],
    sessions: [],
    plants: [],
    panels: [],
    drones: [],
    missions: [],
    waypoints: [],
    inspections: [],
    images: [],
    runs: [],
    defects: [],
    tasks: [],
    captures: [],
    reports: [],
    activity: [],
  };
}

// Digital twin, drone mission and AI types. Mirrors backend app/schemas/twin.py.
// Geometry and appearance rules: docs/SIMULATION_SPEC.md.
import type { DefectStatus, DefectType, ImageType, Severity, UserRef } from "./api";

export type Vec3 = [number, number, number];

export type PanelCondition = "NOT_INSPECTED" | "NORMAL" | Severity;
export type PanelInspectionStatus = "NOT_INSPECTED" | "INSPECTED";
export type SimDefectType = "SOILING" | "PARTIAL_SHADING" | "SURFACE_DAMAGE" | "HOTSPOT";

export interface SimDefect {
  type: SimDefectType;
  u: number;
  v: number;
  size: number;
  intensity?: number;
  variant?: string;
  seed: number;
}

export interface Panel {
  id: number;
  code: string;
  row_label: string;
  row_index: number;
  col_index: number;
  position: Vec3;
  inspection_status: PanelInspectionStatus;
  condition: PanelCondition;
  last_inspected_at: string | null;
  open_defects: number;
  /** Simulated ground truth (drives texture drawing). Never sent to the AI model. */
  sim_condition: { defects: SimDefect[] };
}

export interface PanelDefect {
  id: number;
  defect_type: DefectType;
  title: string;
  severity: Severity;
  status: DefectStatus;
  confidence_score: number | null;
  detection_source: "DEMO" | "AI_MODEL" | "MANUAL";
  image_type: ImageType | null;
  panel_u: number | null;
  panel_v: number | null;
  inspection_id: number;
  mission_id: number | null;
  created_at: string;
}

export interface PanelDetail extends Panel {
  plant_id: number;
  defects: PanelDefect[];
  history: { inspection_id: number; mission_id: number | null; inspected_at: string; condition: PanelCondition }[];
}

export interface TwinLayout {
  rows: number;
  panels_per_row: number;
  row_labels: string[];
  constants: {
    module_width: number;
    module_length: number;
    module_thickness: number;
    tilt_deg: number;
    module_height: number;
    column_pitch: number;
    row_pitch: number;
    capture_distance: number;
    capture_fov_deg: number;
    capture_size_px: number;
  };
}

export interface Drone {
  id: number;
  name: string;
  model: string;
  serial_number: string;
  is_simulated: boolean;
  status: string;
}

export type MissionStatus = "PLANNED" | "RUNNING" | "PAUSED" | "RETURNING" | "COMPLETED" | "ABORTED" | "FAILED";
export type WaypointKind = "HOME" | "TAKEOFF" | "TRANSIT" | "INSPECT" | "RETURN" | "LAND";
export type WaypointStatus = "PENDING" | "REACHED" | "CAPTURED" | "FAILED" | "SKIPPED";

export interface Waypoint {
  id: number;
  seq: number;
  kind: WaypointKind;
  position: Vec3;
  look_at: Vec3 | null;
  panel_id: number | null;
  panel_code: string | null;
  status: WaypointStatus;
}

export interface Telemetry {
  waypoint_seq: number;
  position: Vec3;
  heading_deg: number;
  altitude: number;
  speed: number;
  battery_pct: number;
  scanned_panels: number;
  updated_at?: string;
}

export interface Mission {
  id: number;
  code: string;
  plant_id: number;
  plant_name: string;
  drone: Drone;
  inspection_id: number | null;
  status: MissionStatus;
  rows: string[];
  altitude: number;
  speed: number;
  total_panels: number;
  scanned_panels: number;
  defects_found: number;
  current_waypoint_seq: number;
  telemetry: Telemetry | null;
  is_simulated: boolean;
  started_at: string | null;
  completed_at: string | null;
  created_by: UserRef | null;
  created_at: string;
}

export interface MissionDetail extends Mission {
  waypoints: Waypoint[];
}

export interface TwinData {
  plant: { id: number; name: string; location_name: string; is_demo: boolean; sim_seed: number };
  layout: TwinLayout;
  home: Vec3;
  panels: Panel[];
  drone: Drone;
  active_mission: MissionDetail | null;
  /** Open defects with a panel position (for 3D markers). Optional: added by the twin frontend contract. */
  defects?: (PanelDefect & { panel_id: number })[];
}

export interface CaptureDetection {
  defect_id: number;
  defect_type: DefectType;
  severity: Severity;
  confidence: number;
  image_type: ImageType;
  bbox: [number, number, number, number];
  panel_u: number;
  panel_v: number;
}

export interface CaptureResult {
  capture_id: number;
  waypoint_id: number;
  panel_id: number;
  panel_code: string;
  status: "PROCESSED" | "FAILED";
  rgb_url: string;
  thermal_url: string;
  detections: CaptureDetection[];
  panel: Panel;
  error?: string | null;
}

export interface CapturedImage {
  id: number;
  mission_id: number;
  inspection_id: number;
  panel_id: number;
  panel_code: string;
  waypoint_seq: number;
  image_type: ImageType;
  status: "PENDING" | "PROCESSED" | "FAILED";
  url: string;
  width: number;
  height: number;
  panel_bbox: [number, number, number, number] | null;
  detections: { class_name: string; confidence: number; bbox: [number, number, number, number]; kept: boolean; defect_id: number | null }[];
  model_name: string | null;
  inference_ms: number | null;
  created_at: string;
}

export interface AIModelInfo {
  name: string;
  modality: "rgb" | "thermal";
  version: string;
  classes: string[];
  imgsz: number;
  trained_at: string | null;
  dataset: Record<string, unknown> | null;
  synthetic: boolean;
  loaded: boolean;
}

export interface ClassMetric {
  class_name: string;
  precision: number;
  recall: number;
  map50: number;
  map50_95: number;
  instances?: number;
}

export interface ModalityMetrics {
  modality: "rgb" | "thermal";
  model: string;
  evaluated_at: string;
  dataset_split: string;
  images: number;
  precision: number;
  recall: number;
  map50: number;
  map50_95: number;
  per_class: ClassMetric[];
  confusion_matrix: { labels: string[]; matrix: number[][] };
  synthetic_only: boolean;
}

export type TwinEvent =
  | { type: "mission.status"; ts: string; data: Mission }
  | { type: "mission.telemetry"; ts: string; data: Telemetry & { mission_id: number } }
  | { type: "capture.processed"; ts: string; data: CaptureResult }
  | { type: "capture.failed"; ts: string; data: { mission_id: number; waypoint_id: number; panel_code: string; error: string } }
  | { type: "defect.created"; ts: string; data: PanelDefect & { panel_id: number; panel_code: string } }
  | { type: "panel.updated"; ts: string; data: Panel };

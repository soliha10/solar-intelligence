// Types mirroring the backend Pydantic schemas (app/schemas/*).

export type UserRole = "ADMIN" | "PLANT_MANAGER" | "DRONE_OPERATOR" | "DIAGNOSTIC_ENGINEER" | "OM_SPECIALIST";
export type PlantStatus = "OPERATIONAL" | "UNDER_MAINTENANCE" | "UNDER_CONSTRUCTION" | "OFFLINE" | "DECOMMISSIONED";
export type InspectionType = "RGB" | "THERMAL" | "RGB_AND_THERMAL";
export type InspectionStatus = "PLANNED" | "IN_PROGRESS" | "PROCESSING" | "COMPLETED" | "FAILED";
export type ImageType = "RGB" | "THERMAL";
export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
export type DefectStatus = "OPEN" | "UNDER_REVIEW" | "IN_REPAIR" | "RESOLVED" | "FALSE_POSITIVE";
export type DetectionSource = "DEMO" | "AI_MODEL" | "MANUAL";
export type DefectType =
  | "HOTSPOT"
  | "UNEVEN_HEATING"
  | "ABNORMAL_THERMAL_ZONE"
  | "VISIBLE_MECHANICAL_DAMAGE"
  | "SURFACE_CRACK"
  | "SOILING"
  | "DUST_OR_SAND"
  | "PARTIAL_SHADING"
  | "FRAME_OR_MOUNT_DAMAGE"
  | "VISUAL_ANOMALY";
export type TaskPriority = "URGENT" | "HIGH" | "MEDIUM" | "LOW";
export type TaskStatus = "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type RunStatus = "RUNNING" | "SUCCEEDED" | "FAILED";
export type EntityType = "USER" | "PLANT" | "INSPECTION" | "IMAGE" | "DEFECT" | "MAINTENANCE_TASK" | "REPORT";

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface UserRef {
  id: number;
  full_name: string;
  role: UserRole;
}

export interface User extends UserRef {
  email: string;
  is_active: boolean;
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
}

export interface GeoPolygon {
  type: "Polygon";
  coordinates: number[][][];
}

export interface Plant {
  id: number;
  name: string;
  description: string | null;
  location_name: string;
  latitude: number;
  longitude: number;
  installed_capacity_mw: number;
  panel_count: number;
  panel_manufacturer: string | null;
  commissioning_date: string | null;
  status: PlantStatus;
  is_demo: boolean;
  has_boundary: boolean;
  layout_rows: number;
  layout_panels_per_row: number;
  sim_seed: number;
  sim_defect_rate: number;
  created_at: string;
  updated_at: string;
  latest_inspection_date: string | null;
  inspection_count: number;
  open_defects: number;
}

export interface PlantStats {
  inspection_count: number;
  defects_by_severity: Partial<Record<Severity, number>>;
  defects_by_status: Partial<Record<DefectStatus, number>>;
  open_defects: number;
  tasks_by_status: Partial<Record<TaskStatus, number>>;
  open_tasks: number;
}

export interface PlantDetail extends Plant {
  boundary: GeoPolygon | null;
  stats: PlantStats;
}

export interface PlantInput {
  name: string;
  description?: string | null;
  location_name: string;
  latitude: number;
  longitude: number;
  installed_capacity_mw: number;
  panel_count: number;
  panel_manufacturer?: string | null;
  commissioning_date?: string | null;
  status: PlantStatus;
  boundary?: GeoPolygon | null;
  layout_rows?: number;
  layout_panels_per_row?: number;
  sim_seed?: number;
  sim_defect_rate?: number;
}

export interface PlantRef {
  id: number;
  name: string;
  location_name: string;
  is_demo: boolean;
}

export interface Inspection {
  id: number;
  plant_id: number;
  plant: PlantRef;
  title: string;
  description: string | null;
  inspection_type: InspectionType;
  inspection_date: string;
  status: InspectionStatus;
  total_images: number;
  total_defects: number;
  creator: UserRef | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DiagnosticRun {
  id: number;
  inspection_id: number;
  provider: string;
  provider_version: string;
  is_simulated: boolean;
  status: RunStatus;
  images_processed: number;
  defects_created: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface InspectionDetail extends Inspection {
  defects_by_severity: Partial<Record<Severity, number>>;
  images_by_type: Partial<Record<ImageType, number>>;
  has_simulated_results: boolean;
  latest_run: DiagnosticRun | null;
}

export interface InspectionInput {
  plant_id: number;
  title: string;
  description?: string | null;
  inspection_type: InspectionType;
  inspection_date: string;
}

export interface DiagnosticsStatus {
  inspection_id: number;
  inspection_status: InspectionStatus;
  provider: string;
  provider_is_simulated: boolean;
  disclaimer: string | null;
  runs: DiagnosticRun[];
}

export interface InspectionImage {
  id: number;
  inspection_id: number;
  original_file_name: string;
  image_type: ImageType;
  mime_type: string;
  file_size: number;
  width: number | null;
  height: number | null;
  latitude: number | null;
  longitude: number | null;
  captured_at: string | null;
  uploaded_at: string;
  url: string;
}

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TaskMini {
  id: number;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
}

export interface Defect {
  id: number;
  inspection_id: number;
  plant_id: number;
  image_id: number | null;
  plant: { id: number; name: string };
  inspection: { id: number; title: string; inspection_date: string };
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
  created_at: string;
  updated_at: string;
}

/** Repair control: drone re-inspection after the work order (storyboard scenario 3). */
export interface RepairControl {
  panel_id: number | null;
  before_url: string | null;
  after_url: string | null;
  result: "CLEARED" | "PERSISTS" | null;
  verified_at: string | null;
  mission_id: number | null;
  mission_code: string | null;
  can_reinspect: boolean;
}

export interface DefectDetail extends Defect {
  image: InspectionImage | null;
  tasks: TaskMini[];
  modality: ImageType;
  location_note: string | null;
  repair?: RepairControl | null;
}

export interface DefectUpdateInput {
  title?: string;
  description?: string | null;
  severity?: Severity;
  status?: DefectStatus;
  panel_identifier?: string | null;
  recommendation?: string | null;
}

export interface MaintenanceTask {
  id: number;
  plant_id: number;
  plant: { id: number; name: string };
  defect_id: number | null;
  defect: { id: number; title: string; severity: Severity; status: DefectStatus } | null;
  title: string;
  description: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  assignee: UserRef | null;
  creator: UserRef | null;
  due_date: string | null;
  completed_at: string | null;
  resolution_notes: string | null;
  /** O&M crew code from the demo crew catalog, e.g. "OM-1" (DEMO DATA). */
  crew?: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskCreateInput {
  plant_id?: number | null;
  defect_id?: number | null;
  title: string;
  description?: string | null;
  priority?: TaskPriority | null;
  assigned_to?: number | null;
  due_date?: string | null;
}

export interface TaskUpdateInput {
  title?: string;
  description?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  assigned_to?: number | null;
  due_date?: string | null;
  resolution_notes?: string | null;
}

export interface Report {
  id: number;
  inspection_id: number;
  inspection: { id: number; title: string; inspection_date: string; plant_id: number };
  plant_name: string;
  report_number: string;
  file_size: number;
  defect_count: number;
  contains_simulated_results: boolean;
  generated_at: string;
  generator: UserRef | null;
}

export interface Activity {
  id: number;
  user: UserRef | null;
  entity_type: EntityType;
  entity_id: number;
  action: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface DashboardOverview {
  total_plants: number;
  total_capacity_mw: number;
  total_inspections: number;
  total_defects: number;
  critical_defects: number;
  open_tasks: number;
  total_panels: number;
  inspected_panels: number;
  active_missions: number;
  total_missions: number;
  contains_demo_data: boolean;
  plants_by_status: Partial<Record<PlantStatus, number>>;
}

export interface TrendPoint {
  period: string;
  inspections: number;
  defects: number;
}

export interface DefectStatistics {
  by_severity: Partial<Record<Severity, number>>;
  by_category: Partial<Record<DefectType, number>>;
  by_status: Partial<Record<DefectStatus, number>>;
  by_source: Partial<Record<DetectionSource, number>>;
  tasks_by_status: Partial<Record<TaskStatus, number>>;
}

export interface MapDefect {
  id: number;
  title: string;
  defect_type: DefectType;
  severity: Severity;
  status: DefectStatus;
  detection_source: DetectionSource;
  plant_id: number;
  plant_name: string;
  inspection_id: number;
  inspection_title: string;
  latitude: number | null;
  longitude: number | null;
}

export interface PlantMap {
  plant_id: number;
  name: string;
  latitude: number;
  longitude: number;
  boundary: GeoPolygon | null;
  defects: MapDefect[];
  image_points: { id: number; inspection_id: number; image_type: ImageType; latitude: number; longitude: number }[];
}

export interface Meta {
  defect_categories: { value: DefectType; label: string; modality: ImageType }[];
  diagnostics_provider: { name: string; version: string; is_simulated: boolean; disclaimer: string | null };
  permissions: Record<string, UserRole[]>;
}

export type Query = Record<string, string | number | boolean | null | undefined>;

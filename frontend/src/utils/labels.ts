import type {
  DefectStatus,
  DefectType,
  DetectionSource,
  ImageType,
  InspectionStatus,
  InspectionType,
  PlantStatus,
  Severity,
  TaskPriority,
  TaskStatus,
  UserRole,
} from "@/types/api";

export const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
export const SEVERITY_COLOR: Record<Severity, string> = {
  CRITICAL: "#ef4444",
  HIGH: "#f97316",
  MEDIUM: "#eab308",
  LOW: "#22c55e",
};

export const DEFECT_TYPE_LABEL: Record<DefectType, string> = {
  HOTSPOT: "Hotspot",
  UNEVEN_HEATING: "Uneven heating",
  ABNORMAL_THERMAL_ZONE: "Abnormal thermal zone",
  VISIBLE_MECHANICAL_DAMAGE: "Visible mechanical damage",
  SURFACE_CRACK: "Surface crack",
  SOILING: "Soiling",
  DUST_OR_SAND: "Dust / sand",
  PARTIAL_SHADING: "Partial shading",
  FRAME_OR_MOUNT_DAMAGE: "Frame / mount damage",
  VISUAL_ANOMALY: "Visual anomaly",
};
export const DEFECT_TYPES = Object.keys(DEFECT_TYPE_LABEL) as DefectType[];

export const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  IN_REPAIR: "In repair",
  RESOLVED: "Resolved",
  FALSE_POSITIVE: "False positive",
};
export const DEFECT_STATUSES = Object.keys(DEFECT_STATUS_LABEL) as DefectStatus[];

export const SOURCE_LABEL: Record<DetectionSource, string> = {
  DEMO: "Demo (simulated)",
  AI_MODEL: "AI model",
  MANUAL: "Manual",
};
export const SOURCES = Object.keys(SOURCE_LABEL) as DetectionSource[];

export const INSPECTION_TYPE_LABEL: Record<InspectionType, string> = {
  RGB: "RGB",
  THERMAL: "Thermal",
  RGB_AND_THERMAL: "RGB + Thermal",
};
export const INSPECTION_TYPES = Object.keys(INSPECTION_TYPE_LABEL) as InspectionType[];

export const INSPECTION_STATUS_LABEL: Record<InspectionStatus, string> = {
  PLANNED: "Planned",
  IN_PROGRESS: "In progress",
  PROCESSING: "Processing",
  COMPLETED: "Completed",
  FAILED: "Failed",
};
export const INSPECTION_STATUSES = Object.keys(INSPECTION_STATUS_LABEL) as InspectionStatus[];

export const IMAGE_TYPE_LABEL: Record<ImageType, string> = { RGB: "RGB", THERMAL: "Thermal" };

export const PLANT_STATUS_LABEL: Record<PlantStatus, string> = {
  OPERATIONAL: "Operational",
  UNDER_MAINTENANCE: "Under maintenance",
  UNDER_CONSTRUCTION: "Under construction",
  OFFLINE: "Offline",
  DECOMMISSIONED: "Decommissioned",
};
export const PLANT_STATUSES = Object.keys(PLANT_STATUS_LABEL) as PlantStatus[];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  OPEN: "Open",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};
export const TASK_STATUSES = Object.keys(TASK_STATUS_LABEL) as TaskStatus[];

export const PRIORITY_LABEL: Record<TaskPriority, string> = {
  URGENT: "Urgent",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};
export const PRIORITIES = Object.keys(PRIORITY_LABEL) as TaskPriority[];

/** Mirrors backend ALLOWED_TRANSITIONS in app/services/maintenance.py. */
export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ["ASSIGNED", "IN_PROGRESS", "CANCELLED"],
  ASSIGNED: ["OPEN", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["ASSIGNED", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: ["OPEN"],
};

export const ROLE_LABEL: Record<UserRole, string> = {
  ADMIN: "Administrator",
  PLANT_MANAGER: "Plant manager",
  DRONE_OPERATOR: "Drone operator",
  DIAGNOSTIC_ENGINEER: "Diagnostic engineer",
  OM_SPECIALIST: "O&M specialist",
};

export const THERMAL_TYPES: DefectType[] = ["HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"];

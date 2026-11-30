// Plant geometry helpers - must match docs/SIMULATION_SPEC.md §1 and the backend layout code.
import type { PanelCondition, Vec3 } from "@si/contracts/twin";
import { localized } from "@si/twin-core/i18n";

export const MODULE = {
  width: 1.0,
  length: 1.7,
  thickness: 0.04,
  tiltDeg: 25,
  height: 1.2,
  columnPitch: 1.1,
  rowPitch: 4.0,
  captureDistance: 3.0,
  captureFovDeg: 40,
  captureSizePx: 640,
} as const;

const TILT = (MODULE.tiltDeg * Math.PI) / 180;

/** Surface normal n = (0, cos θ, sin θ). */
export const PANEL_NORMAL: Vec3 = [0, Math.cos(TILT), Math.sin(TILT)];
/** Up-slope unit vector s = (0, sin θ, −cos θ). */
export const PANEL_UPSLOPE: Vec3 = [0, Math.sin(TILT), -Math.cos(TILT)];
/** Rotation about X that maps a PlaneGeometry (+Y up, +Z normal) onto the tilted module. */
export const PANEL_ROTATION_X = TILT - Math.PI / 2;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));

/** Panel centre for row r / column c in an R×N layout (spec §1). */
export function panelCentre(r: number, c: number, rows: number, perRow: number): Vec3 {
  return [(c - (perRow - 1) / 2) * MODULE.columnPitch, MODULE.height, (r - (rows - 1) / 2) * MODULE.rowPitch];
}

/** Home pad position (spec §1). */
export function homePad(rows: number, perRow: number): Vec3 {
  return [-(((perRow - 1) / 2) * MODULE.columnPitch + 6), 0, ((rows - 1) / 2) * MODULE.rowPitch + 6];
}

/** World point of panel-local UV (u: left→right, v: top/up-slope → bottom). */
export function uvToWorld(centre: Vec3, u: number, v: number): Vec3 {
  return add(add(centre, [(u - 0.5) * MODULE.width, 0, 0]), scale(PANEL_UPSLOPE, (0.5 - v) * MODULE.length));
}

/** Four panel corners in UV order (0,0) (1,0) (1,1) (0,1). */
export function panelCorners(centre: Vec3): Vec3[] {
  return [uvToWorld(centre, 0, 0), uvToWorld(centre, 1, 0), uvToWorld(centre, 1, 1), uvToWorld(centre, 0, 1)];
}

/** Capture camera position for a panel (centre + n·D). */
export function capturePosition(centre: Vec3, d: number = MODULE.captureDistance): Vec3 {
  return add(centre, scale(PANEL_NORMAL, d));
}

/** Axis-aligned image bbox [x0,y0,x1,y1] from projected NDC points (x,y ∈ [−1,1]). */
export function ndcToPixelBbox(points: [number, number][], size: number): [number, number, number, number] {
  const xs = points.map(([x]) => ((x + 1) / 2) * size);
  const ys = points.map(([, y]) => ((1 - y) / 2) * size);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export const CONDITION_COLOR: Record<PanelCondition, string> = {
  NOT_INSPECTED: "#6B7280",
  NORMAL: "#22C55E",
  LOW: "#FDE047",
  MEDIUM: "#EAB308",
  HIGH: "#F97316",
  CRITICAL: "#EF4444",
};

export const CONDITION_LABEL: Record<PanelCondition, string> = localized<PanelCondition>({
  NOT_INSPECTED: { ru: "Не проверена", uz: "Tekshirilmagan", en: "Not inspected" },
  NORMAL: { ru: "Норма", uz: "Me'yorda", en: "Normal" },
  LOW: { ru: "Низкий", uz: "Past", en: "Low" },
  MEDIUM: { ru: "Средний", uz: "O'rta", en: "Medium" },
  HIGH: { ru: "Высокий", uz: "Yuqori", en: "High" },
  CRITICAL: { ru: "Критический", uz: "Kritik", en: "Critical" },
});

export const CONDITIONS: PanelCondition[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "NORMAL", "NOT_INSPECTED"];

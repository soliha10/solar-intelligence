// Deterministic sample description for the YOLO dataset (pure, unit-tested).
// Same drone camera, materials and procedural defects as the simulator captures (no domain gap).
import type { Panel, SimDefect, SimDefectType, Vec3 } from "@si/contracts/twin";
import { panelCentre, PANEL_NORMAL } from "@si/twin-core/three/geometry";
import { mulberry32, range } from "@si/twin-core/three/random";

export const ROWS = 3;
export const COLS = 5;
export const TARGET = { row: 1, col: 2 };

export const RGB_CLASSES = ["soiling", "bird_droppings", "partial_shading", "glass_crack"] as const;
export const THERMAL_CLASSES = ["hotspot", "uneven_heating"] as const;
export const CLASS_OF: Record<SimDefectType, { modality: "rgb" | "thermal"; index: number }> = {
  SOILING: { modality: "rgb", index: 0 },
  BIRD_DROPPINGS: { modality: "rgb", index: 1 },
  PARTIAL_SHADING: { modality: "rgb", index: 2 },
  SURFACE_DAMAGE: { modality: "rgb", index: 3 },
  HOTSPOT: { modality: "thermal", index: 0 },
  UNEVEN_HEATING: { modality: "thermal", index: 1 },
};
const TYPES: SimDefectType[] = ["SOILING", "BIRD_DROPPINGS", "PARTIAL_SHADING", "SURFACE_DAMAGE", "HOTSPOT", "UNEVEN_HEATING"];

export function randomDefect(rng: () => number, type: SimDefectType): SimDefect {
  const seed = Math.floor(rng() * 2 ** 31);
  switch (type) {
    case "SOILING": {
      const variant = rng() < 0.67 ? "patch" : "band";
      return { type, seed, variant, u: range(rng, 0.3, 0.7), v: variant === "band" ? range(rng, 0.75, 0.9) : range(rng, 0.3, 0.7), size: range(rng, 0.15, 0.35), intensity: range(rng, 0.35, 0.75) };
    }
    case "BIRD_DROPPINGS":
      return { type, seed, u: range(rng, 0.15, 0.85), v: range(rng, 0.1, 0.9), size: range(rng, 0.06, 0.14) };
    case "PARTIAL_SHADING":
      return { type, seed, variant: ["left", "right", "top", "bottom"][Math.floor(rng() * 4)], u: 0.5, v: 0.5, size: range(rng, 0.2, 0.5), intensity: 0.35 };
    case "SURFACE_DAMAGE":
      return { type, seed, variant: "impact", u: range(rng, 0.25, 0.75), v: range(rng, 0.2, 0.8), size: range(rng, 0.1, 0.35), intensity: 1 };
    case "HOTSPOT":
      return { type, seed, variant: "cell", u: range(rng, 0.2, 0.8), v: range(rng, 0.15, 0.85), size: range(rng, 0.03, 0.08), intensity: range(rng, 8, 38) };
    case "UNEVEN_HEATING":
      return { type, seed, u: rng(), v: rng(), size: 0.2, intensity: range(rng, 4, 10) };
  }
}

export interface Sample {
  index: number;
  panels: Panel[];
  camera: { position: Vec3; lookAt: Vec3 };
  light: { intensity: number; position: Vec3; hemi: number };
}

/** Sample i: 15 panels (3 x 5), target in the middle; defect mix, drone pose and sun jittered. */
export function makeSample(seed: number, index: number): Sample {
  const rng = mulberry32((seed * 100_003 + index * 7919) >>> 0);
  const panels: Panel[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const target = r === TARGET.row && c === TARGET.col;
      const defects: SimDefect[] = [];
      const p = target ? 0.85 : 0.25;
      if (rng() < p) defects.push(randomDefect(rng, TYPES[Math.floor(rng() * TYPES.length)]));
      if (target && defects.length && rng() < 0.15) {
        const other = TYPES[Math.floor(rng() * TYPES.length)];
        if (other !== defects[0].type) defects.push(randomDefect(rng, other));
      }
      panels.push({
        id: r * COLS + c + 1,
        code: `PANEL-${"ABC"[r]}${String(c + 1).padStart(2, "0")}`,
        row_label: "ABC"[r],
        row_index: r,
        col_index: c,
        position: panelCentre(r, c, ROWS, COLS),
        inspection_status: "NOT_INSPECTED",
        condition: "NOT_INSPECTED",
        last_inspected_at: null,
        open_defects: 0,
        sim_condition: { defects },
      });
    }
  }
  const centre = panelCentre(TARGET.row, TARGET.col, ROWS, COLS);
  const far = rng() < 0.2;
  const d = far ? range(rng, 4.5, 6.5) : range(rng, 2.4, 4.2);
  const side = range(rng, -0.35, 0.35);
  const position: Vec3 = [centre[0] + side, centre[1] + PANEL_NORMAL[1] * d, centre[2] + PANEL_NORMAL[2] * d];
  const lookAt: Vec3 = [centre[0] + range(rng, -0.12, 0.12), centre[1] + range(rng, -0.08, 0.08), centre[2] + range(rng, -0.1, 0.1)];
  const light = { intensity: range(rng, 1.3, 2.2), position: [range(rng, -30, 30), range(rng, 25, 50), range(rng, 5, 35)] as Vec3, hemi: range(rng, 0.7, 1.1) };
  return { index, panels, camera: { position, lookAt }, light };
}

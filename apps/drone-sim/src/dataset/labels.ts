// Auto labels: project each defect's ground-truth UV box through the capture camera (pure maths).
import * as THREE from "three";
import type { Panel } from "@si/contracts/twin";
import { add, MODULE, PANEL_NORMAL, scale, uvToWorld } from "@si/twin-core/three/geometry";
import { defectBoundsUV } from "@si/twin-core/three/panelTextures";
import { CLASS_OF } from "./sampler";

const SURFACE = MODULE.thickness / 2 + 0.002;
export const MIN_VISIBLE = 0.4; // keep a box only if at least 40 % of it is inside the frame
export const MIN_PX = 5;

export type YoloBox = [number, number, number, number, number]; // class cx cy w h (normalised)

export function labelsFor(panels: Panel[], camera: THREE.Camera, size: number): { rgb: YoloBox[]; thermal: YoloBox[] } {
  const out = { rgb: [] as YoloBox[], thermal: [] as YoloBox[] };
  const v = new THREE.Vector3();
  for (const p of panels) {
    for (const d of p.sim_condition.defects) {
      const [u0, v0, u1, v1] = defectBoundsUV(d);
      const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, vv]) => {
        const w = add(uvToWorld(p.position, u, vv), scale(PANEL_NORMAL, SURFACE));
        v.set(...w).project(camera);
        return [((v.x + 1) / 2) * size, ((1 - v.y) / 2) * size, v.z] as const;
      });
      if (pts.some((q) => q[2] > 1 || q[2] < -1)) continue; // behind the camera / clipped
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const cx0 = Math.max(0, x0), cy0 = Math.max(0, y0), cx1 = Math.min(size, x1), cy1 = Math.min(size, y1);
      if (cx1 - cx0 < MIN_PX || cy1 - cy0 < MIN_PX) continue;
      const visible = ((cx1 - cx0) * (cy1 - cy0)) / ((x1 - x0) * (y1 - y0));
      if (visible < MIN_VISIBLE) continue;
      const cls = CLASS_OF[d.type];
      out[cls.modality].push([cls.index, (cx0 + cx1) / 2 / size, (cy0 + cy1) / 2 / size, (cx1 - cx0) / size, (cy1 - cy0) / size]);
    }
  }
  return out;
}

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { MODULE, PANEL_UPSLOPE } from "@si/twin-core/three/geometry";
import { labelsFor } from "./labels";
import { CLASS_OF, COLS, makeSample, ROWS, TARGET } from "./sampler";

function cameraFor(seed: number, i: number) {
  const s = makeSample(seed, i);
  const cam = new THREE.PerspectiveCamera(MODULE.captureFovDeg, 1, 0.05, 300);
  cam.position.set(...s.camera.position);
  cam.up.set(...PANEL_UPSLOPE);
  cam.lookAt(new THREE.Vector3(...s.camera.lookAt));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return { s, cam };
}

describe("dataset sampler and auto labels", () => {
  it("is deterministic and keeps the target panel in the middle", () => {
    expect(makeSample(42, 7)).toEqual(makeSample(42, 7));
    expect(makeSample(42, 7)).not.toEqual(makeSample(42, 8));
    expect(makeSample(42, 0).panels).toHaveLength(ROWS * COLS);
    expect(TARGET.row * COLS + TARGET.col).toBe(7);
  });

  it("labels a target-panel defect near the image centre with the right class", () => {
    let checked = 0;
    for (let i = 0; i < 3000 && checked < 20; i++) {
      const { s, cam } = cameraFor(42, i);
      const target = s.panels[TARGET.row * COLS + TARGET.col];
      if (target.sim_condition.defects.length !== 1 || s.panels.some((p) => p !== target && p.sim_condition.defects.length)) continue;
      const d = target.sim_condition.defects[0];
      const boxes = labelsFor(s.panels, cam, 640)[CLASS_OF[d.type].modality];
      expect(boxes).toHaveLength(1);
      const [cls, cx, cy, w, h] = boxes[0];
      expect(cls).toBe(CLASS_OF[d.type].index);
      expect(Math.abs(cx - 0.5)).toBeLessThan(0.4);
      expect(Math.abs(cy - 0.5)).toBeLessThan(0.4);
      expect(w).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });
});

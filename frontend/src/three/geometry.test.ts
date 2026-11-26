import { describe, expect, it } from "vitest";
import {
  capturePosition,
  homePad,
  ndcToPixelBbox,
  PANEL_NORMAL,
  PANEL_UPSLOPE,
  panelCentre,
  panelCorners,
  uvToWorld,
} from "./geometry";
import { damageCracks, defectBoundsUV, panelBrightness, shadingPolygon, soilingBlobs, thermalField, TEMP } from "./panelTextures";
import { mulberry32 } from "./random";
import { thermalRgb } from "./inferno";
import { encodePixels, linearToSrgbByte } from "./captureImage";

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]));

describe("plant geometry (spec §1)", () => {
  it("places panels on the specified grid", () => {
    expect(panelCentre(0, 0, 6, 12)).toEqual([-(11 / 2) * 1.1, 1.2, -(5 / 2) * 4]);
    expect(panelCentre(5, 11, 6, 12)[0]).toBeCloseTo(6.05);
    expect(panelCentre(5, 11, 6, 12)[2]).toBeCloseTo(10);
    expect(homePad(6, 12)).toEqual([-((11 / 2) * 1.1 + 6), 0, (5 / 2) * 4 + 6]);
  });

  it("uses unit, orthogonal normal and up-slope vectors", () => {
    const dot = PANEL_NORMAL.reduce((s, v, i) => s + v * PANEL_UPSLOPE[i], 0);
    expect(dot).toBeCloseTo(0);
    expect(Math.hypot(...PANEL_NORMAL)).toBeCloseTo(1);
    expect(PANEL_UPSLOPE[1]).toBeGreaterThan(0); // raised toward −Z
    expect(PANEL_UPSLOPE[2]).toBeLessThan(0);
  });

  it("maps UV to world: centre at (0.5,0.5), top edge raised", () => {
    const c: [number, number, number] = [0, 1.2, 0];
    close(uvToWorld(c, 0.5, 0.5), c);
    const top = uvToWorld(c, 0.5, 0);
    const bottom = uvToWorld(c, 0.5, 1);
    expect(top[1]).toBeGreaterThan(bottom[1]);
    expect(top[1] - bottom[1]).toBeCloseTo(1.7 * Math.sin((25 * Math.PI) / 180));
    expect(uvToWorld(c, 1, 0.5)[0]).toBeCloseTo(0.5);
    expect(panelCorners(c)).toHaveLength(4);
  });

  it("puts the capture camera 3 m along the normal", () => {
    const p = capturePosition([0, 1.2, 0]);
    expect(Math.hypot(p[0], p[1] - 1.2, p[2])).toBeCloseTo(3);
  });

  it("converts NDC points to a pixel bbox (y down)", () => {
    expect(ndcToPixelBbox([[-0.5, 0.5], [0.5, -0.5]], 640)).toEqual([160, 160, 480, 480]);
  });
});

describe("procedural textures (spec §4–§6)", () => {
  const seed = 918273;
  it("mulberry32 is deterministic", () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("soiling patches have 3–7 blobs around the centre", () => {
    const { ellipses } = soilingBlobs({ type: "SOILING", u: 0.5, v: 0.5, size: 0.25, seed });
    expect(ellipses.length).toBeGreaterThanOrEqual(3);
    expect(ellipses.length).toBeLessThanOrEqual(7);
    ellipses.forEach((e) => {
      expect(e.alpha).toBeGreaterThanOrEqual(0.35);
      expect(e.alpha).toBeLessThanOrEqual(0.75);
    });
  });

  it("shading polygons stay inside the panel and touch an edge", () => {
    for (let s = 1; s < 30; s++) {
      const poly = shadingPolygon({ type: "PARTIAL_SHADING", u: 0.5, v: 0.5, size: 0.3, seed: s });
      poly.forEach(([u, v]) => {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      });
      expect(poly.some(([u, v]) => u === 0 || u === 1 || v === 0 || v === 1)).toBe(true);
    }
  });

  it("damage has 6–12 cracks starting at the impact point", () => {
    const { cracks } = damageCracks({ type: "SURFACE_DAMAGE", u: 0.3, v: 0.6, size: 0.1, seed });
    expect(cracks.length).toBeGreaterThanOrEqual(6);
    expect(cracks.length).toBeLessThanOrEqual(12);
    cracks.forEach((c) => expect(c.points[0]).toEqual([0.3, 0.6]));
  });

  it("ground-truth UV boxes contain the defect origin", () => {
    for (const type of ["SOILING", "PARTIAL_SHADING", "SURFACE_DAMAGE", "HOTSPOT"] as const) {
      const d = { type, u: 0.4, v: 0.5, size: 0.2, seed };
      const [u0, v0, u1, v1] = defectBoundsUV(d);
      expect(u0).toBeLessThan(u1);
      expect(v0).toBeLessThan(v1);
      if (type !== "PARTIAL_SHADING") {
        expect(u0).toBeLessThanOrEqual(0.4);
        expect(u1).toBeGreaterThanOrEqual(0.4);
      }
    }
  });

  it("brightness jitter is within ±6 %", () => {
    for (let s = 0; s < 50; s++) {
      const b = panelBrightness(s);
      expect(b).toBeGreaterThanOrEqual(0.94);
      expect(b).toBeLessThanOrEqual(1.06);
    }
  });

  it("thermal field: frame 34 °C, base ≈ 38 °C, hotspot peak ≈ base + A", () => {
    const w = 64;
    const h = 109;
    const plain = thermalField(1, [], w, h);
    expect(plain[0]).toBe(TEMP.frame);
    const centre = plain[Math.floor(h / 2) * w + Math.floor(w / 2)];
    expect(centre).toBeGreaterThan(36);
    expect(centre).toBeLessThan(40);
    const hot = thermalField(1, [{ type: "HOTSPOT", u: 0.5, v: 0.5, size: 0.06, intensity: 25, seed: 3 }], w, h);
    const peak = Math.max(...hot);
    expect(peak - centre).toBeGreaterThan(20);
    const shaded = thermalField(1, [{ type: "PARTIAL_SHADING", u: 0.5, v: 0.5, size: 0.35, seed: 4 }], w, h);
    expect(Math.min(...shaded.filter((t) => t !== TEMP.frame))).toBeLessThan(centre - 2);
  });

  it("thermal colormap is clamped to the fixed range", () => {
    expect(thermalRgb(-10)).toEqual(thermalRgb(25));
    expect(thermalRgb(200)).toEqual(thermalRgb(75));
    expect(thermalRgb(25)).toEqual([0, 0, 4]);
  });
});

describe("capture pixel encoding", () => {
  it("applies the sRGB transfer function", () => {
    expect(linearToSrgbByte(0)).toBe(0);
    expect(linearToSrgbByte(1)).toBe(255);
    expect(linearToSrgbByte(0.5)).toBe(188); // 0.7354 × 255
    expect(linearToSrgbByte(0.001)).toBe(3); // linear segment: 12.92 × 0.001 × 255
  });

  it("flips rows (render targets are bottom-up)", () => {
    const src = new Float32Array([1, 1, 1, 1, 0, 0, 0, 1]); // 1×2: bottom white, top black
    const out = encodePixels(src, 1, 2);
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 255]);
    expect(Array.from(out.slice(4, 8))).toEqual([255, 255, 255, 255]);
  });
});

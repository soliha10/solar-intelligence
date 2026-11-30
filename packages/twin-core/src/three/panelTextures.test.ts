import { describe, expect, it } from "vitest";
import type { SimDefect } from "@si/contracts/twin";
import { defectBoundsUV, droppingSplats, heatingRect, TEX_H, TEX_W, thermalField } from "./panelTextures";

const heating: SimDefect = { type: "UNEVEN_HEATING", u: 0.4, v: 0.5, size: 0.2, intensity: 8, seed: 11 };
const drops: SimDefect = { type: "BIRD_DROPPINGS", u: 0.5, v: 0.3, size: 0.1, seed: 5 };

describe("new simulated defect types", () => {
  it("uneven heating warms whole cells inside its box and nothing far outside", () => {
    const [u0, v0, u1, v1] = heatingRect(heating);
    expect(u0).toBeGreaterThanOrEqual(0);
    expect(v1).toBeLessThanOrEqual(1);
    const plain = thermalField(1, []);
    const hot = thermalField(1, [heating]);
    const at = (u: number, v: number) => Math.floor(v * TEX_H) * TEX_W + Math.floor(u * TEX_W);
    expect(hot[at((u0 + u1) / 2, (v0 + v1) / 2)] - plain[at((u0 + u1) / 2, (v0 + v1) / 2)]).toBeGreaterThan(7);
    const far = u0 > 0.5 ? 0.1 : 0.9;
    expect(Math.abs(hot[at(far, 0.5)] - plain[at(far, 0.5)])).toBeLessThan(0.01);
  });

  it("label boxes enclose the drawn shapes", () => {
    for (const d of [heating, drops]) {
      const [u0, v0, u1, v1] = defectBoundsUV(d);
      expect(u1).toBeGreaterThan(u0);
      expect(v1).toBeGreaterThan(v0);
    }
    const [u0, , u1] = defectBoundsUV(drops);
    for (const e of droppingSplats(drops)) {
      expect(e.u - e.ru).toBeGreaterThanOrEqual(u0 - 1e-9);
      expect(e.u + e.ru).toBeLessThanOrEqual(u1 + 1e-9);
    }
  });

  it("is deterministic for a seed", () => {
    expect(droppingSplats(drops)).toEqual(droppingSplats({ ...drops }));
    expect(heatingRect(heating)).toEqual(heatingRect({ ...heating }));
  });
});

// Procedural panel textures - RGB (spec §4) and simulated thermal (spec §5).
// Shape generators are pure and shared by both passes so a defect sits at the same UV in RGB and thermal.
import type { SimDefect } from "@si/contracts/twin";
import { thermalRgb } from "./inferno";
import { mulberry32, range } from "./random";

export const TEX_W = 256;
export const TEX_H = 435; // 1 : 1.7

export const RGB = {
  frame: "#C8CDD5",
  cell: "#1B2A4A",
  gap: "#2E4270",
  busbar: "#3B5078",
  dust: "#A08660",
  crack: "#DCE3EE",
  shatter: "#7F93B5",
  ground: "#B9A27A",
  structure: "#7A808A",
} as const;

export const TEMP = { panelBase: 38, frame: 34, ground: 30, structure: 32 } as const;

const FRAME = 0.03;
const CELL_COLS = 6;
const CELL_ROWS = 10;

// ---------------------------------------------------------------------------------------------
// Pure shape generators (UV space; distances in units of panel *width*, as in the spec)
// ---------------------------------------------------------------------------------------------

export interface Ellipse {
  u: number;
  v: number;
  ru: number; // radius along u (fraction of width)
  rv: number; // radius along v (fraction of width)
  alpha: number;
}

/** Aspect: one unit of v equals 1.7 widths, so a width-relative radius r spans r / 1.7 in v. */
const ASPECT = TEX_H / TEX_W;

export function soilingBlobs(d: SimDefect): { variant: "patch" | "band"; ellipses: Ellipse[]; bandTop: number } {
  const rng = mulberry32(d.seed);
  if (d.variant === "band") {
    const bandTop = Math.max(0.55, 1 - d.size * 1.2);
    const ellipses: Ellipse[] = Array.from({ length: 5 }, (_, i) => ({
      u: 0.1 + i * 0.2 + range(rng, -0.05, 0.05),
      v: Math.min(0.98, bandTop + range(rng, 0.05, 0.2)),
      ru: range(rng, 0.12, 0.22),
      rv: range(rng, 0.05, 0.1),
      alpha: range(rng, 0.35, 0.6),
    }));
    return { variant: "band", ellipses, bandTop };
  }
  const n = 3 + Math.floor(rng() * 5); // 3-7
  const ellipses: Ellipse[] = Array.from({ length: n }, () => {
    const ang = rng() * Math.PI * 2;
    const dist = rng() * d.size * 0.8;
    return {
      u: clamp01(d.u + Math.cos(ang) * dist),
      v: clamp01(d.v + (Math.sin(ang) * dist) / ASPECT),
      ru: range(rng, 0.25, 0.55) * d.size,
      rv: range(rng, 0.2, 0.5) * d.size,
      alpha: range(rng, 0.35, 0.75),
    };
  });
  return { variant: "patch", ellipses, bandTop: 1 };
}

/** Shadow polygon attached to one panel edge, covering 20-50 % of the panel (UV points). */
export function shadingPolygon(d: SimDefect): [number, number][] {
  const rng = mulberry32(d.seed);
  const cover = 0.2 + Math.min(1, Math.max(0, (d.size - 0.15) / 0.2)) * 0.3; // size 0.15-0.35 → 20-50 %
  const edge = Math.floor(rng() * 4);
  const triangle = rng() < 0.4;
  const k = triangle ? Math.min(1, Math.sqrt(2 * cover)) : cover; // triangle of legs k covers k²/2
  const j = range(rng, -0.08, 0.08);
  let pts: [number, number][];
  switch (edge) {
    case 0: // left
      pts = triangle ? [[0, 0], [k, 0], [0, k]] : [[0, 0], [k + j, 0], [k - j, 1], [0, 1]];
      break;
    case 1: // right
      pts = triangle ? [[1, 1], [1 - k, 1], [1, 1 - k]] : [[1, 0], [1 - k - j, 0], [1 - k + j, 1], [1, 1]];
      break;
    case 2: // top
      pts = triangle ? [[1, 0], [1 - k, 0], [1, k]] : [[0, 0], [1, 0], [1, k + j], [0, k - j]];
      break;
    default: // bottom
      pts = triangle ? [[0, 1], [k, 1], [0, 1 - k]] : [[0, 1], [1, 1], [1, 1 - k - j], [0, 1 - k + j]];
  }
  return pts.map(([u, v]) => [clamp01(u), clamp01(v)]);
}

export interface Crack {
  points: [number, number][];
  width: number; // px at TEX_W
}

/** Radiating crack polylines from the impact point (6-12 cracks, length 0.10-0.35 of width). */
export function damageCracks(d: SimDefect): { cracks: Crack[]; shatterRadius: number } {
  const rng = mulberry32(d.seed);
  const n = 6 + Math.floor(rng() * 7);
  const cracks: Crack[] = [];
  for (let i = 0; i < n; i++) {
    let ang = (i / n) * Math.PI * 2 + range(rng, -0.3, 0.3);
    const len = range(rng, 0.1, 0.35);
    const segs = 3 + Math.floor(rng() * 3);
    let u = d.u;
    let v = d.v;
    const points: [number, number][] = [[u, v]];
    for (let s = 0; s < segs; s++) {
      ang += range(rng, -0.35, 0.35);
      u += (Math.cos(ang) * len) / segs;
      v += (Math.sin(ang) * len) / segs / ASPECT;
      points.push([clamp01(u), clamp01(v)]);
    }
    cracks.push({ points, width: rng() < 0.5 ? 1 : 2 });
  }
  return { cracks, shatterRadius: 0.03 };
}

/** Bird droppings: 2-5 small white splats clustered around (u, v). */
export function droppingSplats(d: SimDefect): Ellipse[] {
  const rng = mulberry32(d.seed);
  const n = 2 + Math.floor(rng() * 4);
  return Array.from({ length: n }, () => {
    const ang = rng() * Math.PI * 2;
    const dist = rng() * d.size * 0.9;
    const r = range(rng, 0.25, 0.5) * d.size;
    return { u: clamp01(d.u + Math.cos(ang) * dist), v: clamp01(d.v + (Math.sin(ang) * dist) / ASPECT), ru: r, rv: r * range(rng, 0.7, 1.1), alpha: range(rng, 0.8, 1) };
  });
}

/** Uneven heating: a warmer rectangle of whole cells (a sub-string), [u0, v0, u1, v1]. */
export function heatingRect(d: SimDefect): [number, number, number, number] {
  const rng = mulberry32(d.seed);
  const cols = 1 + Math.floor(rng() * 2);
  const rows = 3 + Math.floor(rng() * 5);
  const c0 = Math.min(CELL_COLS - cols, Math.floor(d.u * CELL_COLS));
  const r0 = Math.min(CELL_ROWS - rows, Math.floor(d.v * CELL_ROWS));
  const span = 1 - 2 * FRAME;
  const u0 = FRAME + (c0 / CELL_COLS) * span;
  const v0 = FRAME + (r0 / CELL_ROWS) * span;
  return [u0, v0, u0 + (cols / CELL_COLS) * span, v0 + (rows / CELL_ROWS) * span];
}

/** Ground-truth UV bounding box of a simulated defect (+2 % padding); also the YOLO label source. */
export function defectBoundsUV(d: SimDefect): [number, number, number, number] {
  let pts: [number, number][] = [];
  if (d.type === "SOILING") {
    pts = soilingBlobs(d).ellipses.flatMap((e) => [
      [e.u - e.ru, e.v - e.rv / ASPECT],
      [e.u + e.ru, e.v + e.rv / ASPECT],
    ] as [number, number][]);
  } else if (d.type === "PARTIAL_SHADING") {
    pts = shadingPolygon(d);
  } else if (d.type === "SURFACE_DAMAGE") {
    pts = damageCracks(d).cracks.flatMap((c) => c.points);
  } else if (d.type === "BIRD_DROPPINGS") {
    pts = droppingSplats(d).flatMap((e) => [
      [e.u - e.ru, e.v - e.rv / ASPECT],
      [e.u + e.ru, e.v + e.rv / ASPECT],
    ] as [number, number][]);
  } else if (d.type === "UNEVEN_HEATING") {
    const [u0, v0, u1, v1] = heatingRect(d);
    pts = [[u0, v0], [u1, v1]];
  } else {
    const r = 2 * d.size;
    pts = [[d.u - r, d.v - r / ASPECT], [d.u + r, d.v + r / ASPECT]];
  }
  const us = pts.map((p) => p[0]);
  const vs = pts.map((p) => p[1]);
  return [
    clamp01(Math.min(...us) - 0.02),
    clamp01(Math.min(...vs) - 0.02),
    clamp01(Math.max(...us) + 0.02),
    clamp01(Math.max(...vs) + 0.02),
  ];
}

/** Per-panel brightness factor 0.94-1.06 (spec §4). */
export function panelBrightness(panelSeed: number): number {
  return 0.94 + mulberry32(panelSeed)() * 0.12;
}

/** Per-panel thermal base offset ±1.0 °C (spec §5). */
export function panelTempOffset(panelSeed: number): number {
  const rng = mulberry32(panelSeed ^ 0x9e3779b9);
  return rng() * 2 - 1;
}

// ---------------------------------------------------------------------------------------------
// Thermal temperature field (pure)
// ---------------------------------------------------------------------------------------------

function smoothNoise(seed: number, w: number, h: number, cells: number, amplitude: number): Float32Array {
  const rng = mulberry32(seed);
  const gw = cells + 1;
  const gh = Math.round(cells * (h / w)) + 1;
  const grid = Array.from({ length: gw * gh }, () => (rng() * 2 - 1) * amplitude);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const gy = (y / (h - 1)) * (gh - 1);
    const y0 = Math.min(gh - 2, Math.floor(gy));
    const ty = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = (x / (w - 1)) * (gw - 1);
      const x0 = Math.min(gw - 2, Math.floor(gx));
      const tx = gx - x0;
      const a = grid[y0 * gw + x0];
      const b = grid[y0 * gw + x0 + 1];
      const c = grid[(y0 + 1) * gw + x0];
      const d = grid[(y0 + 1) * gw + x0 + 1];
      out[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

function pointInPolygon(u: number, v: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ui, vi] = poly[i];
    const [uj, vj] = poly[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) inside = !inside;
  }
  return inside;
}

/** Box-blur a 0/1 mask in place (soft edges). */
function blurMask(mask: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += mask[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / (2 * r + 1);
      acc += mask[y * w + Math.min(w - 1, x + r + 1)] - mask[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * Simulated temperature field (°C) of one panel at w×h (spec §5).
 * Frame 34 °C; cells 38 ± 1 + smooth noise; hotspot gaussians; shading −4 °C; soiling +1.5 °C.
 */
export function thermalField(panelSeed: number, defects: SimDefect[], w = TEX_W, h = TEX_H): Float32Array {
  const field = smoothNoise(panelSeed ^ 0x51ed27, w, h, 8, 0.4 * 1.7);
  const base = TEMP.panelBase + panelTempOffset(panelSeed);
  const fx = Math.round(FRAME * w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const onFrame = x < fx || x >= w - fx || y < fx || y >= h - fx;
      field[i] = onFrame ? TEMP.frame : base + field[i];
    }
  }
  for (const d of defects) {
    if (d.type === "HOTSPOT") {
      const a = d.intensity ?? 25;
      const sigma = d.size * w;
      const cx = d.u * w;
      const cy = d.v * h;
      const r = Math.ceil(sigma * 4);
      for (let y = Math.max(0, Math.floor(cy - r)); y < Math.min(h, cy + r); y++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x < Math.min(w, cx + r); x++) {
          const d2 = (x - cx) ** 2 + (y - cy) ** 2;
          field[y * w + x] += a * Math.exp(-d2 / (2 * sigma * sigma));
        }
      }
    } else if (d.type === "PARTIAL_SHADING" || d.type === "SOILING") {
      const mask = new Float32Array(w * h);
      if (d.type === "PARTIAL_SHADING") {
        const poly = shadingPolygon(d);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = pointInPolygon(x / w, y / h, poly) ? 1 : 0;
      } else {
        for (const e of soilingBlobs(d).ellipses) {
          const cx = e.u * w;
          const cy = e.v * h;
          const ru = e.ru * w;
          const rv = e.rv * w;
          for (let y = Math.max(0, Math.floor(cy - rv)); y < Math.min(h, cy + rv); y++)
            for (let x = Math.max(0, Math.floor(cx - ru)); x < Math.min(w, cx + ru); x++)
              if (((x - cx) / ru) ** 2 + ((y - cy) / rv) ** 2 <= 1) mask[y * w + x] = Math.max(mask[y * w + x], e.alpha);
        }
      }
      const soft = blurMask(mask, w, h, Math.max(2, Math.round(w * 0.02)));
      const delta = d.type === "PARTIAL_SHADING" ? -4 : 1.5;
      for (let i = 0; i < soft.length; i++) field[i] += delta * soft[i];
    } else if (d.type === "UNEVEN_HEATING") {
      const [u0, v0, u1, v1] = heatingRect(d);
      const mask = new Float32Array(w * h);
      for (let y = Math.floor(v0 * h); y < Math.ceil(v1 * h); y++) for (let x = Math.floor(u0 * w); x < Math.ceil(u1 * w); x++) mask[y * w + x] = 1;
      const soft = blurMask(mask, w, h, Math.max(2, Math.round(w * 0.015)));
      const delta = d.intensity ?? 7;
      for (let i = 0; i < soft.length; i++) field[i] += delta * soft[i];
    }
    // SURFACE_DAMAGE and BIRD_DROPPINGS: no thermal signature in this simulation (spec §5).
  }
  return field;
}

// ---------------------------------------------------------------------------------------------
// Canvas drawing (guarded: returns false when no 2D context, e.g. jsdom)
// ---------------------------------------------------------------------------------------------

function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.round(Math.min(255, ((n >> s) & 255) * k));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

function drawBase(ctx: CanvasRenderingContext2D, w: number, h: number, k: number) {
  ctx.fillStyle = shade(RGB.frame, k);
  ctx.fillRect(0, 0, w, h);
  const f = Math.round(FRAME * w);
  ctx.fillStyle = shade(RGB.gap, k);
  ctx.fillRect(f, f, w - 2 * f, h - 2 * f);
  const gap = Math.max(1, Math.round(0.01 * w));
  const cw = (w - 2 * f - gap) / CELL_COLS;
  const ch = (h - 2 * f - gap) / CELL_ROWS;
  for (let r = 0; r < CELL_ROWS; r++) {
    for (let c = 0; c < CELL_COLS; c++) {
      const x = f + gap + c * cw;
      const y = f + gap + r * ch;
      ctx.fillStyle = shade(RGB.cell, k);
      ctx.fillRect(x, y, cw - gap, ch - gap);
      ctx.fillStyle = shade(RGB.busbar, k);
      for (const t of [1 / 3, 2 / 3]) ctx.fillRect(x + (cw - gap) * t, y, Math.max(1, w / 256), ch - gap);
    }
  }
}

function drawSoiling(ctx: CanvasRenderingContext2D, w: number, h: number, d: SimDefect) {
  const { variant, ellipses, bandTop } = soilingBlobs(d);
  ctx.save();
  ctx.filter = `blur(${Math.round(w * 0.015)}px)`;
  if (variant === "band") {
    const g = ctx.createLinearGradient(0, bandTop * h, 0, h);
    g.addColorStop(0, "rgba(160,134,96,0)");
    g.addColorStop(0.4, "rgba(160,134,96,0.45)");
    g.addColorStop(1, "rgba(160,134,96,0.7)");
    ctx.fillStyle = g;
    ctx.fillRect(0, bandTop * h, w, h - bandTop * h);
  }
  for (const e of ellipses) {
    ctx.globalAlpha = e.alpha;
    ctx.fillStyle = RGB.dust;
    ctx.beginPath();
    ctx.ellipse(e.u * w, e.v * h, e.ru * w, e.rv * w, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawShading(ctx: CanvasRenderingContext2D, w: number, h: number, d: SimDefect) {
  const poly = shadingPolygon(d);
  ctx.save();
  ctx.filter = `blur(${Math.round(w * 0.02)}px)`;
  ctx.globalCompositeOperation = "multiply";
  ctx.fillStyle = "rgb(89,89,89)"; // ×0.35
  ctx.beginPath();
  poly.forEach(([u, v], i) => (i ? ctx.lineTo(u * w, v * h) : ctx.moveTo(u * w, v * h)));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawDroppings(ctx: CanvasRenderingContext2D, w: number, d: SimDefect) {
  ctx.save();
  for (const e of droppingSplats(d)) {
    ctx.globalAlpha = e.alpha;
    ctx.fillStyle = "#e9e6dc";
    ctx.beginPath();
    ctx.ellipse(e.u * w, e.v * TEX_H, e.ru * w, e.rv * w, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#8f8a7c";
    ctx.beginPath();
    ctx.ellipse(e.u * w, e.v * TEX_H, e.ru * w * 0.35, e.rv * w * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawDamage(ctx: CanvasRenderingContext2D, w: number, h: number, d: SimDefect) {
  const { cracks, shatterRadius } = damageCracks(d);
  ctx.save();
  ctx.fillStyle = RGB.shatter;
  ctx.beginPath();
  ctx.arc(d.u * w, d.v * h, shatterRadius * w, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = RGB.crack;
  ctx.lineCap = "round";
  for (const c of cracks) {
    ctx.lineWidth = (c.width * w) / 256;
    ctx.beginPath();
    c.points.forEach(([u, v], i) => (i ? ctx.lineTo(u * w, v * h) : ctx.moveTo(u * w, v * h)));
    ctx.stroke();
  }
  ctx.restore();
}

/** Draw the RGB texture of a panel. Returns false if the canvas has no 2D context. */
export function drawRgbPanel(canvas: HTMLCanvasElement, panelSeed: number, defects: SimDefect[]): boolean {
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  drawBase(ctx, TEX_W, TEX_H, panelBrightness(panelSeed));
  for (const d of defects) {
    if (d.type === "SOILING") drawSoiling(ctx, TEX_W, TEX_H, d);
    else if (d.type === "PARTIAL_SHADING") drawShading(ctx, TEX_W, TEX_H, d);
    else if (d.type === "SURFACE_DAMAGE") drawDamage(ctx, TEX_W, TEX_H, d);
    else if (d.type === "BIRD_DROPPINGS") drawDroppings(ctx, TEX_W, d);
    // HOTSPOT, UNEVEN_HEATING: invisible in RGB (thermal-only signature).
  }
  return true;
}

/** Draw the simulated thermal texture of a panel through the fixed inferno colormap. */
export function drawThermalPanel(canvas: HTMLCanvasElement, panelSeed: number, defects: SimDefect[]): boolean {
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const field = thermalField(panelSeed, defects);
  const img = ctx.createImageData(TEX_W, TEX_H);
  for (let i = 0; i < field.length; i++) {
    const [r, g, b] = thermalRgb(field[i]);
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

/** Sand ground texture (RGB) with low-frequency noise ±10 %. */
export function drawGround(canvas: HTMLCanvasElement, mode: "rgb" | "thermal", size = 512, seed = 7): boolean {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const noise = smoothNoise(seed, size, size, 12, 1);
  const fine = smoothNoise(seed + 1, size, size, 64, 0.35);
  const img = ctx.createImageData(size, size);
  const base = parseInt(RGB.ground.slice(1), 16);
  for (let i = 0; i < size * size; i++) {
    const n = noise[i] + fine[i];
    let r: number, g: number, b: number;
    if (mode === "rgb") {
      const k = 1 + 0.1 * n;
      r = ((base >> 16) & 255) * k;
      g = ((base >> 8) & 255) * k;
      b = (base & 255) * k;
    } else {
      [r, g, b] = thermalRgb(TEMP.ground + n);
    }
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return true;
}

export function thermalHex(tempC: number): string {
  const [r, g, b] = thermalRgb(tempC);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

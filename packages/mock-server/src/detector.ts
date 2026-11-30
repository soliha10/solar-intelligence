// Simulated detector of the browser version. It replaces the YOLO26 inference service: detections
// are derived from each panel's simulated ground truth (the same sim_condition the drone simulator
// renders), returned in the shape of the former /detect response. Nothing here looks at pixels,
// so the results are deterministic. The trained models stay documented in docs/AI_MODEL.md.
import type { DefectType, ImageType, Severity } from "@si/contracts/api";
import type { SimDefectType } from "@si/contracts/twin";
import { defectBoundsUV, TEMP } from "@si/twin-core/three/panelTextures";
import { CATALOG } from "./catalog";
import type { PanelRow } from "./types";
import { unit } from "./util";

export type Modality = "rgb" | "thermal";

export const SIM_MODELS: Record<Modality, { name: string; version: string; classes: string[] }> = {
  rgb: { name: "sim-detector-rgb", version: "browser-1", classes: ["soiling", "bird_droppings", "partial_shading", "glass_crack"] },
  thermal: { name: "sim-detector-thermal", version: "browser-1", classes: ["hotspot", "uneven_heating"] },
};

const CLASS_OF: Record<SimDefectType, { modality: Modality; name: string }> = {
  SOILING: { modality: "rgb", name: "soiling" },
  BIRD_DROPPINGS: { modality: "rgb", name: "bird_droppings" },
  PARTIAL_SHADING: { modality: "rgb", name: "partial_shading" },
  SURFACE_DAMAGE: { modality: "rgb", name: "glass_crack" },
  HOTSPOT: { modality: "thermal", name: "hotspot" },
  UNEVEN_HEATING: { modality: "thermal", name: "uneven_heating" },
};

export interface RawDetection {
  class_name: string;
  class_id: number;
  confidence: number;
  bbox: [number, number, number, number];
  measurements: { area_px: number; max_temp_c: number | null; median_temp_c: number | null };
}

export interface DetectResponse {
  model: { name: string; version: string };
  modality: Modality;
  image_size: [number, number];
  inference_ms: number;
  detections: RawDetection[];
  synthetic_model: true;
  simulated: true;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Detections for one capture of `panel`. The capture camera looks straight down the panel normal,
 * so panel UV maps linearly onto the panel's pixel box reported by the drone simulator.
 */
export function detectCapture(panel: PanelRow, modality: Modality, panelBbox: [number, number, number, number], size: [number, number]): DetectResponse {
  const started = performance.now();
  const [px0, py0, px1, py1] = panelBbox;
  const detections: RawDetection[] = [];
  for (const d of panel.sim_condition.defects ?? []) {
    const cls = CLASS_OF[d.type];
    if (!cls || cls.modality !== modality) continue;
    const [u0, v0, u1, v1] = defectBoundsUV(d);
    const bbox: [number, number, number, number] = [
      r1(px0 + u0 * (px1 - px0)),
      r1(py0 + v0 * (py1 - py0)),
      r1(px0 + u1 * (px1 - px0)),
      r1(py0 + v1 * (py1 - py0)),
    ];
    // Simulated model output: a deterministic score per panel and defect, not a measured accuracy.
    const confidence = Math.round((0.62 + 0.35 * unit(`${panel.code}:${d.seed}:${modality}`)) * 10_000) / 10_000;
    const median = TEMP.panelBase;
    const delta = d.type === "HOTSPOT" ? d.intensity ?? 25 : d.type === "UNEVEN_HEATING" ? d.intensity ?? 7 : 0;
    detections.push({
      class_name: cls.name,
      class_id: SIM_MODELS[modality].classes.indexOf(cls.name),
      confidence,
      bbox,
      measurements: {
        area_px: Math.round((bbox[2] - bbox[0]) * (bbox[3] - bbox[1])),
        max_temp_c: modality === "thermal" ? Math.round((median + delta) * 100) / 100 : null,
        median_temp_c: modality === "thermal" ? median : null,
      },
    });
  }
  return {
    model: { name: SIM_MODELS[modality].name, version: SIM_MODELS[modality].version },
    modality,
    image_size: size,
    inference_ms: r1(performance.now() - started),
    detections,
    synthetic_model: true,
    simulated: true,
  };
}

// --- Manual uploads (inspection images) --------------------------------------------------------------
// No ground truth exists for an uploaded photo, so the browser version keeps the former DEMO provider
// rules (app/diagnostics/demo.py): the SHA-256 of the file picks the scenario, results are labelled
// DEMO and carry no confidence.

export const UPLOAD_PROVIDER = {
  name: "browser_demo",
  version: "1.0.0",
  is_simulated: true,
  disclaimer:
    "Браузерная версия: диагностика загруженных снимков смоделирована (результат выбирается по хешу файла). Это не прогноз модели ИИ и не проверенный результат.",
};

interface Scenario {
  defect_type: DefectType;
  severity: Severity;
  title: string;
  description: string;
}

const SCENARIOS: Record<ImageType, Scenario[]> = {
  THERMAL: [
    { defect_type: "HOTSPOT", severity: "HIGH", title: "Смоделированный перегрев (горячая точка)", description: "Демо-сценарий: локальная область высокой интенсивности на ИК-снимке, как выглядела бы горячая точка на модуле." },
    { defect_type: "UNEVEN_HEATING", severity: "MEDIUM", title: "Смоделированный неравномерный нагрев", description: "Демо-сценарий: неравномерное распределение температуры по модулю или стрингу." },
    { defect_type: "ABNORMAL_THERMAL_ZONE", severity: "LOW", title: "Смоделированная аномальная тепловая зона", description: "Демо-сценарий: область, тепловая картина которой отличается от соседних модулей." },
  ],
  RGB: [
    { defect_type: "DUST_OR_SAND", severity: "MEDIUM", title: "Смоделированное скопление пыли / песка", description: "Демо-сценарий: видимый слой пыли или песка на поверхности модуля." },
    { defect_type: "PARTIAL_SHADING", severity: "LOW", title: "Смоделированное частичное затенение", description: "Демо-сценарий: часть массива выглядит затенённой на RGB-снимке." },
    { defect_type: "VISIBLE_MECHANICAL_DAMAGE", severity: "CRITICAL", title: "Смоделированное механическое повреждение", description: "Демо-сценарий: видимое повреждение стекла или рамы модуля." },
    { defect_type: "SOILING", severity: "LOW", title: "Смоделированное загрязнение", description: "Демо-сценарий: птичий помёт или пятна грязи на поверхности модуля." },
  ],
};

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UploadDetection {
  defect_type: DefectType;
  severity: Severity;
  title: string;
  description: string;
  recommendation: string;
  confidence: null;
  bounding_box: Box;
}

function gridCell(width: number, height: number, index: number, rows = 3, cols = 4): Box {
  const i = ((index % (rows * cols)) + rows * cols) % (rows * cols);
  const r = Math.floor(i / cols);
  const c = i % cols;
  const cw = Math.floor(width / cols);
  const ch = Math.floor(height / rows);
  return { x: c * cw, y: r * ch, width: Math.max(1, cw), height: Math.max(1, ch) };
}

export function analyzeUpload(
  image: { sha256: string; image_type: ImageType; width: number | null; height: number | null },
  hottest?: Box | null,
): UploadDetection[] {
  const seed = parseInt(image.sha256.slice(0, 12), 16);
  const count = seed % 4 === 0 ? 0 : seed % 4 === 3 ? 2 : 1;
  const scenarios = SCENARIOS[image.image_type];
  const width = image.width ?? 640;
  const height = image.height ?? 480;
  const out: UploadDetection[] = [];
  for (let i = 0; i < count; i++) {
    const s = scenarios[(Math.floor(seed / 4) + i) % scenarios.length];
    const box = image.image_type === "THERMAL" && i === 0 && hottest ? hottest : gridCell(width, height, Math.floor(seed / 256) + i * 5);
    out.push({
      defect_type: s.defect_type,
      severity: s.severity,
      title: s.title,
      description: `${s.description} [СИМУЛЯЦИЯ - не проверенный результат ИИ]`,
      recommendation: CATALOG[s.defect_type].recommendation,
      confidence: null,
      bounding_box: box,
    });
  }
  return out;
}

/**
 * Box around the brightest region of a thermal image (99th percentile, the region holding the peak),
 * a simple heuristic to place the demo box, not a temperature measurement. Needs OffscreenCanvas.
 */
export async function brightestRegion(blob: Blob): Promise<Box | null> {
  if (typeof OffscreenCanvas === "undefined" || typeof createImageBitmap === "undefined") return null;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext("2d");
    if (!g) return null;
    g.drawImage(bmp, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    let peak = 0;
    for (let i = 0; i < w * h; i++) {
      gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      if (gray[i] > gray[peak]) peak = i;
    }
    const sorted = Float32Array.from(gray).sort();
    const threshold = sorted[Math.floor(sorted.length * 0.99)];
    if (threshold <= sorted[0]) return null;
    // Flood fill from the peak over pixels above the threshold.
    const seen = new Uint8Array(w * h);
    const stack = [peak];
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    while (stack.length) {
      const i = stack.pop()!;
      if (seen[i] || gray[i] < threshold) continue;
      seen[i] = 1;
      const x = i % w;
      const y = Math.floor(i / w);
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
      if (x > 0) stack.push(i - 1);
      if (x < w - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - w);
      if (y < h - 1) stack.push(i + w);
    }
    const pad = Math.max(4 * scale, 0.15 * Math.max(x1 - x0 + 1, y1 - y0 + 1));
    const bx0 = Math.max(0, (x0 - pad) / scale);
    const by0 = Math.max(0, (y0 - pad) / scale);
    const bx1 = Math.min(bmp.width, (x1 + 1 + pad) / scale);
    const by1 = Math.min(bmp.height, (y1 + 1 + pad) / scale);
    return { x: Math.round(bx0), y: Math.round(by0), width: Math.max(1, Math.round(bx1 - bx0)), height: Math.max(1, Math.round(by1 - by0)) };
  } catch {
    return null;
  }
}

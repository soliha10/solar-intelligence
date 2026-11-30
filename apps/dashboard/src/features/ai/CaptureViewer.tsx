import { useState } from "react";
import type { CapturedImage } from "@si/contracts/twin";
import { useT } from "@/i18n";
import { cn } from "@/utils/cn";
import { localized } from "@si/twin-core/i18n";

const CLASS_COLOR: Record<string, string> = {
  soiling: "#eab308",
  partial_shading: "#38bdf8",
  surface_damage: "#ef4444",
  hotspot: "#f97316",
};

/** Display names for the model's class keys (the keys themselves are API values). */
export const AI_CLASS_LABEL: Record<string, string> = localized({
  soiling: { ru: "Загрязнение", uz: "Ifloslanish", en: "Soiling" },
  partial_shading: { ru: "Затенение", uz: "Soyalanish", en: "Partial shading" },
  bird_droppings: { ru: "Птичий помёт", uz: "Qush axlati", en: "Bird droppings" },
  glass_crack: { ru: "Трещина стекла", uz: "Shisha yorig'i", en: "Glass crack" },
  surface_damage: { ru: "Повреждение поверхности", uz: "Sirt shikastlanishi", en: "Surface damage" },
  hotspot: { ru: "Перегрев", uz: "Qizib ketish", en: "Hotspot" },
  uneven_heating: { ru: "Неравномерный нагрев", uz: "Notekis qizish", en: "Uneven heating" },
  background: { ru: "Фон", uz: "Fon", en: "Background" },
});
export const aiClassLabel = (name: string) => AI_CLASS_LABEL[name] ?? name;

/**
 * A drone capture with the projected target-panel rectangle (dashed) and the raw model detections.
 * Detections outside the target panel are shown faded: they belong to neighbouring panels and were
 * not attributed to this panel.
 */
export function CaptureViewer({ capture, className, showLabels = true }: { capture: CapturedImage; className?: string; showLabels?: boolean }) {
  const t = useT();
  const [loaded, setLoaded] = useState(false);
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;
  const W = capture.width || 640;
  const H = capture.height || 640;
  return (
    <div className={cn("relative overflow-hidden rounded-md border border-border bg-surface-2", className)}>
      <img
        src={capture.url}
        alt={t("ai.capture.alt", { type: capture.image_type === "THERMAL" ? t("ai.capture.ir") : capture.image_type, panel: capture.panel_code })}
        className={cn("block h-auto w-full", !loaded && "opacity-0")}
        onLoad={() => setLoaded(true)}
        loading="lazy"
      />
      {capture.panel_bbox && (
        <div
          className="pointer-events-none absolute border border-dashed border-white/70"
          style={{
            left: pct(capture.panel_bbox[0], W),
            top: pct(capture.panel_bbox[1], H),
            width: pct(capture.panel_bbox[2] - capture.panel_bbox[0], W),
            height: pct(capture.panel_bbox[3] - capture.panel_bbox[1], H),
          }}
          aria-hidden
        />
      )}
      {capture.detections.map((d, i) => {
        const [x0, y0, x1, y1] = d.bbox;
        const color = CLASS_COLOR[d.class_name] ?? "#e6ebf2";
        return (
          <div
            key={i}
            className={cn("pointer-events-none absolute border-2", !d.kept && "opacity-35")}
            style={{ left: pct(x0, W), top: pct(y0, H), width: pct(x1 - x0, W), height: pct(y1 - y0, H), borderColor: color }}
          >
            {showLabels && (
              <span className="absolute -top-4 left-0 whitespace-nowrap rounded-sm px-1 text-[10px] font-medium text-black" style={{ background: color }}>
                {aiClassLabel(d.class_name)} {Math.round(d.confidence * 100)}%
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

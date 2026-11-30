import { useT } from "@/i18n";
import { CONDITION_COLOR, CONDITION_LABEL, CONDITIONS } from "@si/twin-core/three/geometry";
import { THERMAL_MAX_C, THERMAL_MIN_C, thermalRgb } from "@si/twin-core/three/inferno";

export function Legend() {
  const t = useT();
  const stops = Array.from({ length: 11 }, (_, i) => {
    const [r, g, b] = thermalRgb(THERMAL_MIN_C + ((THERMAL_MAX_C - THERMAL_MIN_C) * i) / 10);
    return `rgb(${r},${g},${b}) ${i * 10}%`;
  });
  return (
    <div className="space-y-5 text-sm">
      <section>
        <h4 className="mb-2 font-semibold">{t("twin.legend.inspectionTitle")}</h4>
        <ul className="space-y-1.5">
          {CONDITIONS.map((c) => (
            <li key={c} className="flex items-center gap-2">
              <span className="h-3 w-5 rounded-sm" style={{ background: CONDITION_COLOR[c] }} aria-hidden />
              {CONDITION_LABEL[c]}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">{t("twin.legend.inspectionNote")}</p>
      </section>
      <section>
        <h4 className="mb-2 font-semibold">{t("twin.legend.irTitle")}</h4>
        <div className="h-3 rounded-sm" style={{ background: `linear-gradient(90deg, ${stops.join(", ")})` }} aria-hidden />
        <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
          <span>{THERMAL_MIN_C} °C</span>
          <span>{THERMAL_MAX_C} °C</span>
        </div>
        <p className="mt-2 text-xs text-muted">
          {t("twin.legend.irNote")}
        </p>
      </section>
      <section>
        <h4 className="mb-2 font-semibold">{t("twin.legend.markersTitle")}</h4>
        <p className="text-xs text-muted">
          {t("twin.legend.markersNote")}
        </p>
      </section>
    </div>
  );
}

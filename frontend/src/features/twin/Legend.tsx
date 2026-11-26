import { CONDITION_COLOR, CONDITION_LABEL, CONDITIONS } from "@/three/geometry";
import { THERMAL_MAX_C, THERMAL_MIN_C, thermalRgb } from "@/three/inferno";

export function Legend() {
  const stops = Array.from({ length: 11 }, (_, i) => {
    const [r, g, b] = thermalRgb(THERMAL_MIN_C + ((THERMAL_MAX_C - THERMAL_MIN_C) * i) / 10);
    return `rgb(${r},${g},${b}) ${i * 10}%`;
  });
  return (
    <div className="space-y-5 text-sm">
      <section>
        <h4 className="mb-2 font-semibold">Inspection view — panel condition</h4>
        <ul className="space-y-1.5">
          {CONDITIONS.map((c) => (
            <li key={c} className="flex items-center gap-2">
              <span className="h-3 w-5 rounded-sm" style={{ background: CONDITION_COLOR[c] }} aria-hidden />
              {CONDITION_LABEL[c]}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted">Condition = highest severity of the panel&apos;s open defects from the latest inspection.</p>
      </section>
      <section>
        <h4 className="mb-2 font-semibold">Thermal view (simulated)</h4>
        <div className="h-3 rounded-sm" style={{ background: `linear-gradient(90deg, ${stops.join(", ")})` }} aria-hidden />
        <div className="mt-1 flex justify-between font-mono text-[11px] text-muted">
          <span>{THERMAL_MIN_C} °C</span>
          <span>{THERMAL_MAX_C} °C</span>
        </div>
        <p className="mt-2 text-xs text-muted">
          Synthetic temperature field mapped with a fixed inferno colormap. Not a radiometric measurement.
        </p>
      </section>
      <section>
        <h4 className="mb-2 font-semibold">Markers</h4>
        <p className="text-xs text-muted">
          Pins mark backend defect records at the detected position on the panel (box centre mapped to panel coordinates). Route: dashed =
          planned, green = flown; dots = inspection waypoints.
        </p>
      </section>
    </div>
  );
}

import { Plane, Rocket } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { useAuth } from "@/features/auth/AuthContext";
import { missionsApi } from "@/services/twinApi";
import { apiErrorMessage } from "@/services/http";
import { useTwinStore } from "@/store/twinStore";
import type { MissionDetail } from "@/types/twin";
import { cn } from "@/utils/cn";
import { MissionControls } from "./MissionControls";
import { TelemetryHud } from "./TelemetryHud";

const TERMINAL = ["COMPLETED", "ABORTED", "FAILED"];

function MissionForm({ plantId, rowLabels, onCreated }: { plantId: number; rowLabels: string[]; onCreated: (m: MissionDetail) => void }) {
  const [rows, setRows] = useState<string[]>(rowLabels);
  const [altitude, setAltitude] = useState("8");
  const [speed, setSpeed] = useState("4");
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(rowLabels), [rowLabels]);

  const alt = Number(altitude);
  const spd = Number(speed);
  const valid = rows.length > 0 && alt >= 4 && alt <= 30 && spd >= 1 && spd <= 10;

  const start = async (selected: string[]) => {
    setBusy(true);
    try {
      const created = await missionsApi.create({ plant_id: plantId, rows: selected, altitude: alt, speed: spd });
      const started = await missionsApi.action(created.id, "start");
      onCreated(started);
      toast.success(`Mission ${started.code} started (simulated drone)`);
    } catch (e) {
      toast.error(apiErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Button className="w-full" size="lg" loading={busy} disabled={!valid} onClick={() => start(rowLabels)}>
        {!busy && <Rocket />} Start inspection — all rows
      </Button>
      <div className="rounded-lg border border-border p-3">
        <p className="mb-2 text-xs font-medium text-muted">Custom mission</p>
        <p className="mb-1.5 text-[11px] text-subtle">Inspection area (rows)</p>
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Rows to inspect">
          {rowLabels.map((r) => {
            const on = rows.includes(r);
            return (
              <button
                key={r}
                type="button"
                aria-pressed={on}
                onClick={() => setRows(on ? rows.filter((x) => x !== r) : [...rows, r].sort())}
                className={cn(
                  "h-7 w-8 rounded-md border font-mono text-xs cursor-pointer",
                  on ? "border-primary bg-primary-soft text-foreground" : "border-border-strong text-subtle hover:text-foreground",
                )}
              >
                {r}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Altitude (m)" error={alt < 4 || alt > 30 ? "4–30 m" : undefined}>
            {(p) => <Input {...p} type="number" min={4} max={30} step={0.5} value={altitude} onChange={(e) => setAltitude(e.target.value)} />}
          </Field>
          <Field label="Speed (m/s)" error={spd < 1 || spd > 10 ? "1–10 m/s" : undefined}>
            {(p) => <Input {...p} type="number" min={1} max={10} step={0.5} value={speed} onChange={(e) => setSpeed(e.target.value)} />}
          </Field>
        </div>
        <Button className="mt-3 w-full" variant="secondary" loading={busy} disabled={!valid} onClick={() => start(rows)}>
          {!busy && <Plane />} Start mission ({rows.length} row{rows.length === 1 ? "" : "s"})
        </Button>
      </div>
    </div>
  );
}

export function MissionPanel() {
  const { can } = useAuth();
  const twin = useTwinStore((s) => s.twin);
  const mission = useTwinStore((s) => s.mission);
  const setMission = useTwinStore((s) => s.setMission);
  const canControl = can("mission:run");
  if (!twin) return null;

  const showForm = canControl && (!mission || TERMINAL.includes(mission.status));
  return (
    <div className="space-y-5">
      {mission && (
        <section className="space-y-3">
          <TelemetryHud mission={mission} />
          <MissionControls mission={mission} canControl={canControl} onMission={setMission} />
        </section>
      )}
      {showForm && (
        <section>
          <h4 className="mb-2 text-sm font-semibold">{mission ? "New mission" : "Plan an inspection mission"}</h4>
          <MissionForm plantId={twin.plant.id} rowLabels={twin.layout.row_labels} onCreated={setMission} />
        </section>
      )}
      {!canControl && !mission && <p className="text-sm text-muted">Your role cannot start drone missions.</p>}
      <p className="text-[11px] leading-relaxed text-subtle">
        Drone, flight and cameras are <span className="text-amber-300">simulated</span> in the browser — no aircraft is
        controlled. Captured frames are rendered from this 3D scene and analysed by the AI service.
      </p>
    </div>
  );
}

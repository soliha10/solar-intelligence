import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Select } from "@/components/ui/select";
import { usePlants } from "@/hooks/queries";
import { useCreateMission } from "@/hooks/missionQueries";
import { cn } from "@/utils/cn";

const LABELS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/** Plan a simulated inspection mission: choose plant, inspection area (rows) and flight parameters. */
export function MissionCreateModal({ open, onOpenChange, defaultPlantId }: { open: boolean; onOpenChange: (o: boolean) => void; defaultPlantId?: number }) {
  const navigate = useNavigate();
  const plants = usePlants({ page_size: 100, sort: "name" });
  const create = useCreateMission();
  const [plantId, setPlantId] = useState(defaultPlantId ? String(defaultPlantId) : "");
  const [rows, setRows] = useState<string[]>([]);
  const [altitude, setAltitude] = useState("8");
  const [speed, setSpeed] = useState("4");
  const plant = plants.data?.items.find((p) => String(p.id) === plantId);
  const available = plant ? LABELS.slice(0, plant.layout_rows) : [];

  useEffect(() => {
    if (open) {
      setPlantId(defaultPlantId ? String(defaultPlantId) : "");
      setRows([]);
    }
  }, [open, defaultPlantId]);
  useEffect(() => setRows(available), [plantId]); // eslint-disable-line react-hooks/exhaustive-deps

  const alt = Number(altitude);
  const spd = Number(speed);
  const valid = plant && rows.length > 0 && alt >= 4 && alt <= 60 && spd >= 0.5 && spd <= 15;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Plan inspection mission"
      description="The simulated drone flies a serpentine route over the selected rows and captures RGB + thermal images of every panel."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!valid}
            loading={create.isPending}
            onClick={() =>
              create.mutate(
                { plant_id: Number(plantId), rows, altitude: alt, speed: spd },
                {
                  onSuccess: (m) => {
                    onOpenChange(false);
                    navigate(`/plants/${m.plant_id}/twin?mission=${m.id}`);
                  },
                },
              )
            }
          >
            Plan mission
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Solar plant" required>
          {(p) => (
            <Select
              {...p}
              value={plantId}
              onValueChange={setPlantId}
              disabled={!!defaultPlantId}
              placeholder="Select a plant"
              options={(plants.data?.items ?? []).map((pl) => ({ value: String(pl.id), label: pl.name }))}
            />
          )}
        </Field>
        {plant && (
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-muted">Inspection area — rows</span>
              <div className="flex gap-2 text-xs">
                <button type="button" className="text-primary hover:underline cursor-pointer" onClick={() => setRows(available)}>
                  All
                </button>
                <button type="button" className="text-muted hover:underline cursor-pointer" onClick={() => setRows([])}>
                  None
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Rows">
              {available.map((r) => {
                const on = rows.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setRows((cur) => (on ? cur.filter((x) => x !== r) : [...cur, r].sort()))}
                    className={cn(
                      "h-8 w-9 rounded-md border text-sm font-medium transition-colors cursor-pointer",
                      on ? "border-primary bg-primary-soft text-foreground" : "border-border-strong text-muted hover:bg-surface-2",
                    )}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-subtle">
              {rows.length * plant.layout_panels_per_row} panels · {rows.length} of {available.length} rows
            </p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Cruise altitude (m)" hint="4–60 m">
            {(p) => <Input {...p} type="number" min={4} max={60} step={1} value={altitude} onChange={(e) => setAltitude(e.target.value)} />}
          </Field>
          <Field label="Speed (m/s)" hint="0.5–15 m/s">
            {(p) => <Input {...p} type="number" min={0.5} max={15} step={0.5} value={speed} onChange={(e) => setSpeed(e.target.value)} />}
          </Field>
        </div>
      </div>
    </Modal>
  );
}

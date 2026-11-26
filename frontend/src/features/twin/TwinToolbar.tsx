import { Crosshair, FlaskConical, RefreshCcw, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";
import { DemoBadge } from "@/components/common/badges";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Tooltip } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { ALL_CONDITIONS, useTwinStore, type ViewMode } from "@/store/twinStore";
import { CONDITION_COLOR, CONDITION_LABEL } from "@/three/geometry";
import { cn } from "@/utils/cn";

const MODES: { value: ViewMode; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "inspection", label: "Inspection" },
  { value: "thermal", label: "Thermal (sim.)" },
];

interface Props {
  plants: { id: number; name: string }[];
  plantId: number;
  onPlant: (id: number) => void;
  onResetDemo: () => Promise<void>;
}

export function TwinToolbar({ plants, plantId, onPlant, onResetDemo }: Props) {
  const { can } = useAuth();
  const viewMode = useTwinStore((s) => s.viewMode);
  const setViewMode = useTwinStore((s) => s.setViewMode);
  const visible = useTwinStore((s) => s.visibleConditions);
  const toggle = useTwinStore((s) => s.toggleCondition);
  const follow = useTwinStore((s) => s.followDrone);
  const setFollow = useTwinStore((s) => s.setFollowDrone);
  const connection = useTwinStore((s) => s.connection);
  const isDemo = useTwinStore((s) => s.twin?.plant.is_demo);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        className="w-56"
        aria-label="Solar plant"
        value={String(plantId)}
        onValueChange={(v) => onPlant(Number(v))}
        options={plants.map((p) => ({ value: String(p.id), label: p.name }))}
      />
      <div className="flex rounded-md border border-border-strong p-0.5" role="radiogroup" aria-label="View mode">
        {MODES.map((m) => (
          <button
            key={m.value}
            role="radio"
            aria-checked={viewMode === m.value}
            onClick={() => setViewMode(m.value)}
            className={cn(
              "rounded px-2.5 py-1 text-xs cursor-pointer",
              viewMode === m.value ? "bg-surface-3 text-foreground" : "text-muted hover:text-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1" role="group" aria-label="Severity filter">
        {ALL_CONDITIONS.map((c) => (
          <Tooltip key={c} content={`${visible.includes(c) ? "Hide" : "Show"} ${CONDITION_LABEL[c].toLowerCase()}`}>
            <button
              aria-pressed={visible.includes(c)}
              aria-label={`Filter ${CONDITION_LABEL[c]}`}
              onClick={() => toggle(c)}
              className={cn(
                "h-6 w-6 rounded-full border-2 cursor-pointer transition-opacity",
                visible.includes(c) ? "opacity-100" : "opacity-25",
              )}
              style={{ background: CONDITION_COLOR[c], borderColor: "var(--color-surface)" }}
            />
          </Tooltip>
        ))}
      </div>
      <Button variant={follow ? "secondary" : "outline"} size="sm" onClick={() => setFollow(!follow)} aria-pressed={follow}>
        <Crosshair /> Follow drone
      </Button>
      <div className="ml-auto flex items-center gap-2">
        <span
          className={cn("flex items-center gap-1 text-xs", connection === "open" ? "text-green-400" : "text-amber-400")}
          title="Live updates via WebSocket"
        >
          {connection === "open" ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {connection === "open" ? "Live" : connection === "connecting" ? "Connecting…" : "Offline"}
        </span>
        <DemoBadge label="SIMULATED" tooltip="Drone, flight, cameras and thermal data are simulated. Detections come from a model trained on synthetic data." />
        {isDemo && <DemoBadge />}
        {can("user:manage") && (
          <Button variant="outline" size="sm" onClick={() => setConfirmReset(true)}>
            <RefreshCcw /> Reset demo
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset demo?"
        tone="danger"
        confirmLabel="Reset demo"
        loading={resetting}
        description={
          <span className="flex gap-2">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            Deletes all missions, captures, defects, tasks and reports and recreates the deterministic demo plant.
          </span>
        }
        onConfirm={async () => {
          setResetting(true);
          try {
            await onResetDemo();
          } finally {
            setResetting(false);
            setConfirmReset(false);
          }
        }}
      />
    </div>
  );
}

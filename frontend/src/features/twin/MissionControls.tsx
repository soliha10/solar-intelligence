import { CornerDownLeft, Pause, Play, RotateCcw, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { missionsApi, type MissionAction } from "@/services/twinApi";
import { apiErrorMessage } from "@/services/http";
import type { MissionDetail, MissionStatus } from "@/types/twin";

/** Which actions the backend state machine allows for each status. */
export const ACTIONS_BY_STATUS: Record<MissionStatus, MissionAction[]> = {
  PLANNED: ["start"],
  RUNNING: ["pause", "return-home", "stop"],
  PAUSED: ["resume", "return-home", "stop"],
  RETURNING: ["stop"],
  COMPLETED: ["restart"],
  ABORTED: ["restart"],
  FAILED: ["restart"],
};

const META: Record<MissionAction, { label: string; icon: typeof Play; variant: "primary" | "secondary" | "outline" | "danger" }> = {
  start: { label: "Start", icon: Play, variant: "primary" },
  pause: { label: "Pause", icon: Pause, variant: "secondary" },
  resume: { label: "Resume", icon: Play, variant: "primary" },
  "return-home": { label: "Return to home", icon: CornerDownLeft, variant: "secondary" },
  stop: { label: "Stop", icon: Square, variant: "danger" },
  restart: { label: "Restart mission", icon: RotateCcw, variant: "primary" },
  complete: { label: "Complete", icon: Play, variant: "primary" },
};

const ORDER: MissionAction[] = ["start", "resume", "pause", "return-home", "stop", "restart"];

interface Props {
  mission: MissionDetail;
  canControl: boolean;
  onMission: (m: MissionDetail) => void;
}

/**
 * Mission buttons. They call the backend; the resulting `mission.status` (response + WS event)
 * drives the simulated drone, so every open view stays consistent.
 */
export function MissionControls({ mission, canControl, onMission }: Props) {
  const [pending, setPending] = useState<MissionAction | null>(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const allowed = ACTIONS_BY_STATUS[mission.status];

  const run = async (action: MissionAction) => {
    setPending(action);
    try {
      let m = await missionsApi.action(mission.id, action);
      if (action === "restart" && m.status === "PLANNED") m = await missionsApi.action(m.id, "start");
      onMission(m);
    } catch (e) {
      toast.error(apiErrorMessage(e));
    } finally {
      setPending(null);
      setConfirmStop(false);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {ORDER.map((action) => {
        const meta = META[action];
        const Icon = meta.icon;
        const enabled = canControl && allowed.includes(action);
        if (!allowed.includes(action) && !["pause", "stop", "return-home"].includes(action)) return null;
        return (
          <Button
            key={action}
            size="sm"
            variant={meta.variant}
            disabled={!enabled || pending !== null}
            loading={pending === action}
            onClick={() => (action === "stop" ? setConfirmStop(true) : run(action))}
          >
            {pending !== action && <Icon />}
            {meta.label}
          </Button>
        );
      })}
      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title="Stop mission?"
        description="The simulated drone aborts the mission and lands at its current position. Captured results are kept."
        confirmLabel="Stop mission"
        loading={pending === "stop"}
        onConfirm={() => run("stop")}
      />
    </div>
  );
}

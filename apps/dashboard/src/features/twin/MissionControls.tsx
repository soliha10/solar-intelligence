import { CornerDownLeft, Pause, Play, RotateCcw, Square } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { localized } from "@si/twin-core/i18n";
import { missionsApi, type MissionAction } from "@si/twin-core/services/twinApi";
import { apiErrorMessage } from "@si/twin-core/services/http";
import type { MissionDetail, MissionStatus } from "@si/contracts/twin";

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

const ACTION_LABEL = localized<MissionAction>({
  start: { ru: "Старт", uz: "Start", en: "Start" },
  pause: { ru: "Пауза", uz: "Pauza", en: "Pause" },
  resume: { ru: "Продолжить", uz: "Davom ettirish", en: "Resume" },
  "return-home": { ru: "Возврат на базу", uz: "Bazaga qaytish", en: "Return home" },
  stop: { ru: "Стоп", uz: "Stop", en: "Stop" },
  restart: { ru: "Перезапустить миссию", uz: "Missiyani qayta ishga tushirish", en: "Restart mission" },
  complete: { ru: "Завершить", uz: "Yakunlash", en: "Complete" },
});

const META: Record<MissionAction, { icon: typeof Play; variant: "primary" | "secondary" | "outline" | "danger" }> = {
  start: { icon: Play, variant: "primary" },
  pause: { icon: Pause, variant: "secondary" },
  resume: { icon: Play, variant: "primary" },
  "return-home": { icon: CornerDownLeft, variant: "secondary" },
  stop: { icon: Square, variant: "danger" },
  restart: { icon: RotateCcw, variant: "primary" },
  complete: { icon: Play, variant: "primary" },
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
  const t = useT();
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
            {ACTION_LABEL[action]}
          </Button>
        );
      })}
      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={t("twin.controls.stopTitle")}
        description={t("twin.controls.stopDesc")}
        confirmLabel={t("twin.controls.stopConfirm")}
        loading={pending === "stop"}
        onConfirm={() => run("stop")}
      />
    </div>
  );
}

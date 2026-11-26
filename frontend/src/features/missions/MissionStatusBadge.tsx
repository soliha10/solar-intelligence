import { Badge, type BadgeTone } from "@/components/ui/primitives";
import type { MissionStatus } from "@/types/twin";

const TONE: Record<MissionStatus, BadgeTone> = {
  PLANNED: "neutral",
  RUNNING: "info",
  PAUSED: "warning",
  RETURNING: "orange",
  COMPLETED: "success",
  ABORTED: "danger",
  FAILED: "danger",
};

export const MISSION_STATUS_LABEL: Record<MissionStatus, string> = {
  PLANNED: "Planned",
  RUNNING: "Flying",
  PAUSED: "Paused",
  RETURNING: "Returning home",
  COMPLETED: "Completed",
  ABORTED: "Aborted",
  FAILED: "Failed",
};

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return (
    <Badge tone={TONE[status]}>
      {(status === "RUNNING" || status === "RETURNING") && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden />}
      {MISSION_STATUS_LABEL[status]}
    </Badge>
  );
}

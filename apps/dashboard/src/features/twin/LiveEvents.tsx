import { Activity } from "lucide-react";
import { useTwinStore, type LiveEvent } from "@si/twin-core/store/twinStore";
import type { DefectType, Severity, TaskPriority } from "@si/contracts/api";
import type { MissionStatus } from "@si/contracts/twin";
import { DEFECT_TYPE_LABEL, PRIORITY_LABEL, SEVERITY_LABEL } from "@si/twin-core/utils/labels";
import { MISSION_STATUS_LABEL } from "@/features/missions/MissionStatusBadge";
import { t } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { intlLocale } from "@si/twin-core/i18n";
import { cn } from "@/utils/cn";

// Negative findings red, confirmed outcomes green, planning blue.
const TONE: Partial<Record<LiveEvent["type"], string>> = {
  "defect.created": "text-red-300",
  "task.created": "text-amber-200",
  "mission.assigned": "text-sky-300",
  "scada.anomaly": "text-red-300",
};
const tone = (e: LiveEvent) =>
  e.type === "defect.verified"
    ? e.status === "CLEARED" ? "text-green-300" : "text-red-300"
    : e.type === "mission.status" && e.status === "COMPLETED"
      ? "text-green-300"
      : e.type === "mission.status" && (e.status === "FAILED" || e.status === "ABORTED")
        ? "text-red-300"
        : TONE[e.type];

function describe(e: LiveEvent): string {
  switch (e.type) {
    case "mission.assigned":
      return t("twin.events.missionAssigned", { code: e.missionCode ?? "" });
    case "mission.status":
      return t("twin.events.missionStatus", { code: e.missionCode ?? "", status: MISSION_STATUS_LABEL[e.status as MissionStatus] ?? e.status });
    case "capture.processed":
      return t("twin.events.captureProcessed", { panel: e.panelCode ?? "" });
    case "defect.created":
      return (
        t("twin.events.defectCreated", { type: e.defectType ? DEFECT_TYPE_LABEL[e.defectType as DefectType] : t("twin.events.defectFallback"), panel: e.panelCode ?? "", severity: SEVERITY_LABEL[e.severity as Severity] ?? e.severity }) +
        (e.confidence != null ? t("twin.events.confidence", { v: formatNumber(e.confidence, 2) }) : "")
      );
    case "task.created":
      return t("twin.events.taskCreated", { panel: e.panelCode ?? "", priority: PRIORITY_LABEL[e.priority as TaskPriority] ?? e.priority });
    case "defect.verified":
      return t(e.status === "CLEARED" ? "twin.events.verifiedCleared" : "twin.events.verifiedPersists", { panel: e.panelCode ?? "", mission: e.missionCode ?? "" });
    case "scada.anomaly":
      return t("twin.events.scadaAnomaly", { inverter: e.inverter ?? "", drop: e.dropPct ?? "" });
    default:
      return e.type;
  }
}

/** Live data exchange with the drone simulator, newest first (from the plant event channel). */
export function LiveEvents() {
  const events = useTwinStore((s) => s.events);
  if (events.length === 0)
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted">
        <Activity className="h-4 w-4" /> {t("twin.events.waiting")}
      </p>
    );
  return (
    <ol className="space-y-1.5 py-2" aria-label={t("twin.events.aria")}>
      {events.map((e) => (
        <li key={e.id} className="flex gap-2 text-xs">
          <span className="shrink-0 font-mono text-subtle">{new Date(e.ts).toLocaleTimeString(intlLocale())}</span>
          <span className={cn("text-foreground", tone(e))}>{describe(e)}</span>
        </li>
      ))}
    </ol>
  );
}

import { FlaskConical } from "lucide-react";
import { Badge, Tooltip, type BadgeTone } from "@/components/ui/primitives";
import type {
  DefectStatus,
  DetectionSource,
  InspectionStatus,
  PlantStatus,
  Severity,
  TaskPriority,
  TaskStatus,
} from "@si/contracts/api";
import {
  DEFECT_STATUS_LABEL,
  INSPECTION_STATUS_LABEL,
  PLANT_STATUS_LABEL,
  PRIORITY_LABEL,
  SEVERITY_LABEL,
  SOURCE_LABEL,
  TASK_STATUS_LABEL,
} from "@si/twin-core/utils/labels";
import { t } from "@/i18n";

const SEVERITY_TONE: Record<Severity, BadgeTone> = { CRITICAL: "danger", HIGH: "orange", MEDIUM: "yellow", LOW: "success" };

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <Badge tone={SEVERITY_TONE[severity]}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {SEVERITY_LABEL[severity]}
    </Badge>
  );
}

const PRIORITY_TONE: Record<TaskPriority, BadgeTone> = { URGENT: "danger", HIGH: "orange", MEDIUM: "yellow", LOW: "neutral" };
export const PriorityBadge = ({ priority }: { priority: TaskPriority }) => (
  <Badge tone={PRIORITY_TONE[priority]}>{PRIORITY_LABEL[priority]}</Badge>
);

const INSPECTION_TONE: Record<InspectionStatus, BadgeTone> = {
  PLANNED: "neutral",
  IN_PROGRESS: "info",
  PROCESSING: "warning",
  COMPLETED: "success",
  FAILED: "danger",
};
export const InspectionStatusBadge = ({ status }: { status: InspectionStatus }) => (
  <Badge tone={INSPECTION_TONE[status]}>{INSPECTION_STATUS_LABEL[status]}</Badge>
);

const DEFECT_TONE: Record<DefectStatus, BadgeTone> = {
  OPEN: "danger",
  UNDER_REVIEW: "warning",
  IN_REPAIR: "info",
  RESOLVED: "success",
  FALSE_POSITIVE: "neutral",
};
export const DefectStatusBadge = ({ status }: { status: DefectStatus }) => (
  <Badge tone={DEFECT_TONE[status]}>{DEFECT_STATUS_LABEL[status]}</Badge>
);

// Open (not yet taken) work orders are red, done ones green; work in progress stays blue/amber.
const TASK_TONE: Record<TaskStatus, BadgeTone> = {
  OPEN: "danger",
  ASSIGNED: "info",
  IN_PROGRESS: "warning",
  COMPLETED: "success",
  CANCELLED: "neutral",
};
export const TaskStatusBadge = ({ status }: { status: TaskStatus }) => (
  <Badge tone={TASK_TONE[status]}>{TASK_STATUS_LABEL[status]}</Badge>
);

const PLANT_TONE: Record<PlantStatus, BadgeTone> = {
  OPERATIONAL: "success",
  UNDER_MAINTENANCE: "warning",
  UNDER_CONSTRUCTION: "info",
  OFFLINE: "danger",
  DECOMMISSIONED: "neutral",
};
export const PlantStatusBadge = ({ status }: { status: PlantStatus }) => (
  <Badge tone={PLANT_TONE[status]}>{PLANT_STATUS_LABEL[status]}</Badge>
);

/** Prominent marker for simulated / demo content. */
export function DemoBadge({ label = t("comp.demoBadge.label"), tooltip }: { label?: string; tooltip?: string }) {
  const badge = (
    <Badge tone="warning" className="font-semibold tracking-wide">
      <FlaskConical className="h-3 w-3" aria-hidden />
      {label}
    </Badge>
  );
  return tooltip ? <Tooltip content={tooltip}>{badge}</Tooltip> : badge;
}

export function SourceBadge({ source }: { source: DetectionSource }) {
  if (source === "DEMO")
    return <DemoBadge tooltip={t("comp.demoBadge.sourceTooltip")} />;
  return <Badge tone={source === "AI_MODEL" ? "info" : "neutral"}>{SOURCE_LABEL[source]}</Badge>;
}

import { Badge, type BadgeTone } from "@/components/ui/primitives";
import type { MissionStatus } from "@si/contracts/twin";
import { localized } from "@si/twin-core/i18n";

const TONE: Record<MissionStatus, BadgeTone> = {
  PLANNED: "neutral",
  RUNNING: "info",
  PAUSED: "warning",
  RETURNING: "orange",
  COMPLETED: "success",
  ABORTED: "danger",
  FAILED: "danger",
};

export const MISSION_STATUS_LABEL: Record<MissionStatus, string> = localized<MissionStatus>({
  PLANNED: { ru: "Запланирована", uz: "Rejalashtirilgan", en: "Planned" },
  RUNNING: { ru: "В полёте", uz: "Parvozda", en: "In flight" },
  PAUSED: { ru: "Пауза", uz: "Pauza", en: "Paused" },
  RETURNING: { ru: "Возврат на базу", uz: "Bazaga qaytmoqda", en: "Returning home" },
  COMPLETED: { ru: "Завершена", uz: "Yakunlangan", en: "Completed" },
  ABORTED: { ru: "Прервана", uz: "To'xtatilgan", en: "Aborted" },
  FAILED: { ru: "Ошибка", uz: "Xato", en: "Failed" },
});

export function MissionStatusBadge({ status }: { status: MissionStatus }) {
  return (
    <Badge tone={TONE[status]}>
      {(status === "RUNNING" || status === "RETURNING") && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" aria-hidden />}
      {MISSION_STATUS_LABEL[status]}
    </Badge>
  );
}

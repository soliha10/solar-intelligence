// On-screen label maps of the drone simulator in Russian (default), Uzbek and English.
import type { DefectType } from "@si/contracts/api";
import type { MissionStatus } from "@si/contracts/twin";
import { localized } from "@si/twin-core/i18n";

export const MISSION_STATUS_LABEL = localized<MissionStatus>({
  PLANNED: { ru: "Запланирована", uz: "Rejalashtirilgan", en: "Planned" },
  RUNNING: { ru: "В полёте", uz: "Parvozda", en: "In flight" },
  PAUSED: { ru: "Пауза", uz: "Pauza", en: "Paused" },
  RETURNING: { ru: "Возврат на базу", uz: "Bazaga qaytmoqda", en: "Returning home" },
  COMPLETED: { ru: "Завершена", uz: "Yakunlangan", en: "Completed" },
  ABORTED: { ru: "Прервана", uz: "To'xtatilgan", en: "Aborted" },
  FAILED: { ru: "Ошибка", uz: "Xato", en: "Failed" },
});

export const PHASE_LABEL: Record<string, string> = localized({
  IDLE: { ru: "На площадке", uz: "Maydonchada", en: "On the pad" },
  FLYING: { ru: "Полёт по маршруту", uz: "Marshrut bo'yicha parvoz", en: "Flying the route" },
  CAPTURING: { ru: "Съёмка панели RGB + ИК", uz: "Panelni RGB + IQ suratga olish", en: "Capturing panel RGB + IR" },
  PAUSED: { ru: "Пауза", uz: "Pauza", en: "Paused" },
  RETURNING: { ru: "Возврат на базу", uz: "Bazaga qaytmoqda", en: "Returning home" },
  ABORTING: { ru: "Аварийный возврат", uz: "Favqulodda qaytish", en: "Emergency return" },
  COMPLETED: { ru: "Посадка выполнена", uz: "Qo'nish bajarildi", en: "Landed" },
  ABORTED: { ru: "Прервано", uz: "To'xtatildi", en: "Aborted" },
});

export const SEVERITY_LABEL: Record<string, string> = localized({
  CRITICAL: { ru: "Критический", uz: "Kritik", en: "Critical" },
  HIGH: { ru: "Высокий", uz: "Yuqori", en: "High" },
  MEDIUM: { ru: "Средний", uz: "O'rta", en: "Medium" },
  LOW: { ru: "Низкий", uz: "Past", en: "Low" },
});

export const DEFECT_LABEL = localized<DefectType>({
  HOTSPOT: { ru: "Перегрев", uz: "Qizib ketish", en: "Hotspot" },
  UNEVEN_HEATING: { ru: "Неравномерный нагрев", uz: "Notekis qizish", en: "Uneven heating" },
  ABNORMAL_THERMAL_ZONE: { ru: "Аномальная тепловая зона", uz: "Anomal issiqlik zonasi", en: "Abnormal thermal zone" },
  VISIBLE_MECHANICAL_DAMAGE: { ru: "Механическое повреждение", uz: "Mexanik shikast", en: "Mechanical damage" },
  SURFACE_CRACK: { ru: "Трещина стекла", uz: "Shisha yorig'i", en: "Glass crack" },
  SOILING: { ru: "Загрязнение", uz: "Ifloslanish", en: "Soiling" },
  DUST_OR_SAND: { ru: "Пыль или песок", uz: "Chang yoki qum", en: "Dust or sand" },
  PARTIAL_SHADING: { ru: "Затенение", uz: "Soyalanish", en: "Shading" },
  FRAME_OR_MOUNT_DAMAGE: { ru: "Повреждение рамы", uz: "Rama shikasti", en: "Frame damage" },
  VISUAL_ANOMALY: { ru: "Визуальная аномалия", uz: "Vizual anomaliya", en: "Visual anomaly" },
});

export const CONNECTION_LABEL = localized<"idle" | "connecting" | "open" | "closed">({
  idle: { ru: "нет связи", uz: "aloqa yo'q", en: "offline" },
  connecting: { ru: "подключение", uz: "ulanmoqda", en: "connecting" },
  open: { ru: "онлайн", uz: "onlayn", en: "online" },
  closed: { ru: "переподключение", uz: "qayta ulanmoqda", en: "reconnecting" },
});

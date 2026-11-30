// Label maps follow the selected UI language (ru / uz / en), see @si/twin-core/i18n.
import type {
  DefectStatus,
  DefectType,
  DetectionSource,
  ImageType,
  InspectionStatus,
  InspectionType,
  PlantStatus,
  Severity,
  TaskPriority,
  TaskStatus,
  UserRole,
} from "@si/contracts/api";
import { localized } from "@si/twin-core/i18n";

export const SEVERITIES: Severity[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];
export const SEVERITY_COLOR: Record<Severity, string> = {
  CRITICAL: "#ef4444",
  HIGH: "#f97316",
  MEDIUM: "#eab308",
  LOW: "#22c55e",
};

export const SEVERITY_LABEL: Record<Severity, string> = localized<Severity>({
  CRITICAL: { ru: "Критический", uz: "Kritik", en: "Critical" },
  HIGH: { ru: "Высокий", uz: "Yuqori", en: "High" },
  MEDIUM: { ru: "Средний", uz: "O'rta", en: "Medium" },
  LOW: { ru: "Низкий", uz: "Past", en: "Low" },
});

export const DEFECT_TYPE_LABEL: Record<DefectType, string> = localized<DefectType>({
  HOTSPOT: { ru: "Перегрев", uz: "Qizib ketish", en: "Hotspot" },
  UNEVEN_HEATING: { ru: "Неравномерный нагрев", uz: "Notekis qizish", en: "Uneven heating" },
  ABNORMAL_THERMAL_ZONE: { ru: "Аномальная тепловая зона", uz: "Anomal issiqlik zonasi", en: "Abnormal thermal zone" },
  VISIBLE_MECHANICAL_DAMAGE: { ru: "Механическое повреждение", uz: "Mexanik shikast", en: "Mechanical damage" },
  SURFACE_CRACK: { ru: "Трещина поверхности", uz: "Sirt yorig'i", en: "Surface crack" },
  SOILING: { ru: "Загрязнение", uz: "Ifloslanish", en: "Soiling" },
  DUST_OR_SAND: { ru: "Пыль / песок", uz: "Chang / qum", en: "Dust / sand" },
  PARTIAL_SHADING: { ru: "Частичное затенение", uz: "Qisman soyalanish", en: "Partial shading" },
  FRAME_OR_MOUNT_DAMAGE: { ru: "Повреждение рамы / крепления", uz: "Rama / mahkamlagich shikasti", en: "Frame / mount damage" },
  VISUAL_ANOMALY: { ru: "Визуальная аномалия", uz: "Vizual anomaliya", en: "Visual anomaly" },
});
export const DEFECT_TYPES = Object.keys(DEFECT_TYPE_LABEL) as DefectType[];

export const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = localized<DefectStatus>({
  OPEN: { ru: "Открыт", uz: "Ochiq", en: "Open" },
  UNDER_REVIEW: { ru: "На проверке", uz: "Tekshiruvda", en: "Under review" },
  IN_REPAIR: { ru: "В ремонте", uz: "Ta'mirda", en: "In repair" },
  RESOLVED: { ru: "Устранён", uz: "Bartaraf etildi", en: "Resolved" },
  FALSE_POSITIVE: { ru: "Ложное срабатывание", uz: "Yolg'on signal", en: "False positive" },
});
export const DEFECT_STATUSES = Object.keys(DEFECT_STATUS_LABEL) as DefectStatus[];

export const SOURCE_LABEL: Record<DetectionSource, string> = localized<DetectionSource>({
  DEMO: { ru: "Демо (симуляция)", uz: "Demo (simulyatsiya)", en: "Demo (simulation)" },
  AI_MODEL: { ru: "Модель ИИ", uz: "SI modeli", en: "AI model" },
  MANUAL: { ru: "Вручную", uz: "Qo'lda", en: "Manual" },
});
export const SOURCES = Object.keys(SOURCE_LABEL) as DetectionSource[];

export const INSPECTION_TYPE_LABEL: Record<InspectionType, string> = localized<InspectionType>({
  RGB: { ru: "RGB", uz: "RGB", en: "RGB" },
  THERMAL: { ru: "ИК", uz: "IQ", en: "IR" },
  RGB_AND_THERMAL: { ru: "RGB + ИК", uz: "RGB + IQ", en: "RGB + IR" },
});
export const INSPECTION_TYPES = Object.keys(INSPECTION_TYPE_LABEL) as InspectionType[];

export const INSPECTION_STATUS_LABEL: Record<InspectionStatus, string> = localized<InspectionStatus>({
  PLANNED: { ru: "Запланирована", uz: "Rejalashtirilgan", en: "Planned" },
  IN_PROGRESS: { ru: "Выполняется", uz: "Bajarilmoqda", en: "In progress" },
  PROCESSING: { ru: "Обработка", uz: "Qayta ishlanmoqda", en: "Processing" },
  COMPLETED: { ru: "Завершена", uz: "Yakunlangan", en: "Completed" },
  FAILED: { ru: "Ошибка", uz: "Xato", en: "Failed" },
});
export const INSPECTION_STATUSES = Object.keys(INSPECTION_STATUS_LABEL) as InspectionStatus[];

export const IMAGE_TYPE_LABEL: Record<ImageType, string> = localized<ImageType>({ RGB: { ru: "RGB", uz: "RGB", en: "RGB" }, THERMAL: { ru: "ИК", uz: "IQ", en: "IR" } });

export const PLANT_STATUS_LABEL: Record<PlantStatus, string> = localized<PlantStatus>({
  OPERATIONAL: { ru: "Работает", uz: "Ishlamoqda", en: "Operational" },
  UNDER_MAINTENANCE: { ru: "На обслуживании", uz: "Texnik xizmatda", en: "Under maintenance" },
  UNDER_CONSTRUCTION: { ru: "Строится", uz: "Qurilmoqda", en: "Under construction" },
  OFFLINE: { ru: "Не в сети", uz: "Tarmoqda emas", en: "Offline" },
  DECOMMISSIONED: { ru: "Выведена из эксплуатации", uz: "Foydalanishdan chiqarilgan", en: "Decommissioned" },
});
export const PLANT_STATUSES = Object.keys(PLANT_STATUS_LABEL) as PlantStatus[];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = localized<TaskStatus>({
  OPEN: { ru: "Открыта", uz: "Ochiq", en: "Open" },
  ASSIGNED: { ru: "Назначена", uz: "Tayinlangan", en: "Assigned" },
  IN_PROGRESS: { ru: "В работе", uz: "Ishda", en: "In progress" },
  COMPLETED: { ru: "Выполнена", uz: "Bajarildi", en: "Completed" },
  CANCELLED: { ru: "Отменена", uz: "Bekor qilindi", en: "Cancelled" },
});
export const TASK_STATUSES = Object.keys(TASK_STATUS_LABEL) as TaskStatus[];

export const PRIORITY_LABEL: Record<TaskPriority, string> = localized<TaskPriority>({
  URGENT: { ru: "Срочный", uz: "Shoshilinch", en: "Urgent" },
  HIGH: { ru: "Высокий", uz: "Yuqori", en: "High" },
  MEDIUM: { ru: "Средний", uz: "O'rta", en: "Medium" },
  LOW: { ru: "Низкий", uz: "Past", en: "Low" },
});
export const PRIORITIES = Object.keys(PRIORITY_LABEL) as TaskPriority[];

/** Mirrors backend ALLOWED_TRANSITIONS in app/services/maintenance.py. */
export const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  OPEN: ["ASSIGNED", "IN_PROGRESS", "CANCELLED"],
  ASSIGNED: ["OPEN", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["ASSIGNED", "COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: ["OPEN"],
};

export const ROLE_LABEL: Record<UserRole, string> = localized<UserRole>({
  ADMIN: { ru: "Администратор", uz: "Administrator", en: "Administrator" },
  PLANT_MANAGER: { ru: "Менеджер СЭС", uz: "QES menejeri", en: "Plant manager" },
  DRONE_OPERATOR: { ru: "Оператор дрона", uz: "Dron operatori", en: "Drone operator" },
  DIAGNOSTIC_ENGINEER: { ru: "Инженер-диагност", uz: "Diagnostika muhandisi", en: "Diagnostic engineer" },
  OM_SPECIALIST: { ru: "Специалист O&M", uz: "O&M mutaxassisi", en: "O&M specialist" },
});

export const THERMAL_TYPES: DefectType[] = ["HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"];

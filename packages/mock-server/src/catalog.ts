// Reference data of the in-browser backend: Russian labels, defect catalogue, severity rules.
// Ported from the former API (app/core/i18n.py, app/diagnostics/catalog.py, app/core/severity_rules.json).
import type { DefectStatus, DefectType, ImageType, Severity } from "@si/contracts/api";

export const SEVERITY: Record<string, string> = { CRITICAL: "Критический", HIGH: "Высокий", MEDIUM: "Средний", LOW: "Низкий" };
export const DEFECT_STATUS: Record<string, string> = {
  OPEN: "Открыт",
  UNDER_REVIEW: "На проверке",
  IN_REPAIR: "В ремонте",
  RESOLVED: "Устранён",
  FALSE_POSITIVE: "Ложное срабатывание",
};
export const DETECTION_SOURCE: Record<string, string> = { DEMO: "ДЕМО", AI_MODEL: "Модель ИИ", MANUAL: "Вручную" };
export const IMAGE_TYPE: Record<string, string> = { RGB: "RGB", THERMAL: "ИК" };
export const INSPECTION_TYPE: Record<string, string> = { RGB: "RGB", THERMAL: "ИК", RGB_AND_THERMAL: "RGB + ИК" };
export const INSPECTION_STATUS: Record<string, string> = {
  PLANNED: "Запланирована",
  IN_PROGRESS: "Выполняется",
  PROCESSING: "Обработка",
  COMPLETED: "Завершена",
  FAILED: "Ошибка",
};
export const TASK_STATUS: Record<string, string> = {
  OPEN: "Открыта",
  ASSIGNED: "Назначена",
  IN_PROGRESS: "В работе",
  COMPLETED: "Выполнена",
  CANCELLED: "Отменена",
};
export const TASK_PRIORITY: Record<string, string> = { URGENT: "Срочный", HIGH: "Высокий", MEDIUM: "Средний", LOW: "Низкий" };
export const MISSION_STATUS: Record<string, string> = {
  PLANNED: "Запланирована",
  RUNNING: "В полёте",
  PAUSED: "Пауза",
  RETURNING: "Возврат на базу",
  COMPLETED: "Завершена",
  ABORTED: "Прервана",
  FAILED: "Ошибка",
};
export const MISSION_ACTION: Record<string, string> = {
  start: "запустить",
  pause: "приостановить",
  resume: "возобновить",
  "return-home": "вернуть на базу",
  stop: "остановить",
  complete: "завершить",
};

export const label = (table: Record<string, string>, value: string) => table[value] ?? value;
export const quoted = (table: Record<string, string>, value: string) => `«${label(table, value)}»`;

export interface DefectCategory {
  label: string;
  modality: ImageType;
  recommendation: string;
}

export const CATALOG: Record<DefectType, DefectCategory> = {
  HOTSPOT: {
    label: "Перегрев (горячая точка)",
    modality: "THERMAL",
    recommendation:
      "Проверьте на месте ручным тепловизором и снимите ВАХ; проверьте шунтирующие диоды, осмотрите элементы на повреждения и локальное затенение, прежде чем решать о замене модуля.",
  },
  UNEVEN_HEATING: {
    label: "Неравномерный нагрев",
    modality: "THERMAL",
    recommendation: "Сравните токи стрингов в журналах SCADA/инвертора и осмотрите разъёмы и распределительные коробки затронутых модулей.",
  },
  ABNORMAL_THERMAL_ZONE: {
    label: "Аномальная тепловая зона",
    modality: "THERMAL",
    recommendation: "Запланируйте повторную тепловизионную съёмку с близкого расстояния при стабильной освещённости (>600 Вт/м²), чтобы подтвердить аномалию.",
  },
  VISIBLE_MECHANICAL_DAMAGE: {
    label: "Механическое повреждение",
    modality: "RGB",
    recommendation:
      "Осмотрите стекло и тыльную плёнку модуля на месте; при разбитом стекле отключите стринг, чтобы снизить риски для безопасности и проникновения влаги.",
  },
  SURFACE_CRACK: {
    label: "Трещина стекла",
    modality: "RGB",
    recommendation:
      "Подтвердите визуально на месте. Примечание: скрытые микротрещины элементов выявляются только методом электролюминесценции (EL) и не подтверждаются по RGB-снимкам.",
  },
  SOILING: {
    label: "Загрязнение",
    modality: "RGB",
    recommendation: "Включите затронутые ряды в ближайший цикл очистки и сравните выработку до и после.",
  },
  DUST_OR_SAND: {
    label: "Пыль / песок",
    modality: "RGB",
    recommendation: "Запланируйте очистку; в сухие и ветреные сезоны рассмотрите более частую очистку.",
  },
  PARTIAL_SHADING: {
    label: "Частичное затенение",
    modality: "RGB",
    recommendation: "Найдите источник затенения (растительность, конструкции, мусор) и устраните или обрежьте его.",
  },
  FRAME_OR_MOUNT_DAMAGE: {
    label: "Повреждение рамы / крепления",
    modality: "RGB",
    recommendation: "Осмотрите несущую конструкцию и зажимы; подтяните с нужным моментом или замените повреждённые элементы.",
  },
  VISUAL_ANOMALY: {
    label: "Визуальная аномалия",
    modality: "RGB",
    recommendation: "Рекомендуется ручная проверка инженером-диагностом.",
  },
};

/** Short recommendations used by the 12-month demo history (app/demo/history_seed.py). */
export const HISTORY_RECOMMENDATION: Partial<Record<DefectType, string>> = {
  HOTSPOT: "Проверить модуль и байпасные диоды тепловизором вблизи, при подтверждении заменить модуль.",
  UNEVEN_HEATING: "Проверить соединения и диоды, повторная ИК-съёмка через 2 недели.",
  SOILING: "Включить блок в ближайший цикл очистки.",
  DUST_OR_SAND: "Включить блок в ближайший цикл очистки.",
  PARTIAL_SHADING: "Устранить источник затенения (растительность, конструкции).",
  SURFACE_CRACK: "Заменить модуль, проверить крепления соседних модулей.",
  VISIBLE_MECHANICAL_DAMAGE: "Осмотр бригадой, при повреждении стекла заменить модуль.",
  FRAME_OR_MOUNT_DAMAGE: "Подтянуть или заменить крепления рамы.",
};

export const THERMAL_TYPES = new Set<string>(["HOTSPOT", "UNEVEN_HEATING", "ABNORMAL_THERMAL_ZONE"]);
export const OPEN_DEFECT_STATUSES: DefectStatus[] = ["OPEN", "UNDER_REVIEW", "IN_REPAIR"];
export const SEVERITY_RANK: Record<Severity, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
export const PRIORITY_FROM_SEVERITY = { CRITICAL: "URGENT", HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" } as const;

// --- Severity rules (severity_rules.json) --------------------------------------------------------

export const CLASS_MAP: Record<"rgb" | "thermal", Record<string, DefectType>> = {
  rgb: {
    soiling: "SOILING",
    bird_droppings: "SOILING",
    partial_shading: "PARTIAL_SHADING",
    glass_crack: "SURFACE_CRACK",
    surface_damage: "VISIBLE_MECHANICAL_DAMAGE",
  },
  thermal: { hotspot: "HOTSPOT", uneven_heating: "UNEVEN_HEATING" },
};

type Metric = "delta_t_c" | "panel_area_fraction";
const RULES: Partial<Record<DefectType, { metric: Metric; thresholds: [number, Severity][]; default: Severity }>> = {
  HOTSPOT: { metric: "delta_t_c", thresholds: [[20, "CRITICAL"], [10, "HIGH"], [5, "MEDIUM"]], default: "LOW" },
  SOILING: { metric: "panel_area_fraction", thresholds: [[0.25, "HIGH"], [0.1, "MEDIUM"]], default: "LOW" },
  PARTIAL_SHADING: { metric: "panel_area_fraction", thresholds: [[0.3, "MEDIUM"]], default: "LOW" },
  VISIBLE_MECHANICAL_DAMAGE: { metric: "panel_area_fraction", thresholds: [[0.04, "CRITICAL"]], default: "HIGH" },
  SURFACE_CRACK: { metric: "panel_area_fraction", thresholds: [[0.04, "CRITICAL"]], default: "HIGH" },
  UNEVEN_HEATING: { metric: "delta_t_c", thresholds: [[10, "HIGH"], [5, "MEDIUM"]], default: "LOW" },
};
const REVIEW_CONFIDENCE_BELOW = 0.5;

export interface SeverityResult {
  severity: Severity;
  metric: Metric;
  value: number;
  status: DefectStatus;
}

/** Severity from class + measurements; confidence only decides whether the record needs review. */
export function classify(type: DefectType, measurements: Record<Metric, number>, confidence: number): SeverityResult {
  const rule = RULES[type] ?? { metric: "panel_area_fraction" as Metric, thresholds: [], default: "MEDIUM" as Severity };
  const value = measurements[rule.metric] ?? 0;
  const severity = rule.thresholds.find(([t]) => value >= t)?.[1] ?? rule.default;
  return {
    severity,
    metric: rule.metric,
    value: Math.round(value * 10_000) / 10_000,
    status: confidence < REVIEW_CONFIDENCE_BELOW ? "UNDER_REVIEW" : "OPEN",
  };
}

const METRIC_LABELS: Record<Metric, [string, string]> = {
  delta_t_c: ["ΔT (смоделированная)", " °C"],
  panel_area_fraction: ["доля площади панели", ""],
};

export function describeRule(r: SeverityResult): string {
  const [name, unit] = METRIC_LABELS[r.metric];
  return `Правило критичности: ${name} = ${r.value}${unit}`;
}

/** Simulated ground-truth kinds that a fix of this defect type removes from the panel (app/services/repair.py). */
export const GT_KINDS: Partial<Record<DefectType, string[]>> = {
  HOTSPOT: ["HOTSPOT"],
  UNEVEN_HEATING: ["UNEVEN_HEATING"],
  SOILING: ["SOILING", "BIRD_DROPPINGS"],
  DUST_OR_SAND: ["SOILING"],
  PARTIAL_SHADING: ["PARTIAL_SHADING"],
  SURFACE_CRACK: ["SURFACE_DAMAGE"],
  VISIBLE_MECHANICAL_DAMAGE: ["SURFACE_DAMAGE"],
};

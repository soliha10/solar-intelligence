"""Reference catalogue of defect categories and the imaging modality they belong to.

Note: hidden cell damage such as microcracks cannot be reliably identified from
ordinary RGB or thermal imagery. Electroluminescence (EL) imaging or other
methods are required, so no such category is offered here.
"""

from dataclasses import dataclass

from app.models.enums import DefectType, ImageType

T = DefectType


@dataclass(frozen=True)
class DefectCategory:
    label: str
    modality: ImageType
    recommendation: str


CATALOG: dict[DefectType, DefectCategory] = {
    T.HOTSPOT: DefectCategory(
        "Перегрев (горячая точка)",
        ImageType.THERMAL,
        "Проверьте на месте ручным тепловизором и снимите ВАХ; проверьте шунтирующие диоды, "
        "осмотрите элементы на повреждения и локальное затенение, прежде чем решать о замене модуля.",
    ),
    T.UNEVEN_HEATING: DefectCategory(
        "Неравномерный нагрев",
        ImageType.THERMAL,
        "Сравните токи стрингов в журналах SCADA/инвертора и осмотрите разъёмы и распределительные "
        "коробки затронутых модулей.",
    ),
    T.ABNORMAL_THERMAL_ZONE: DefectCategory(
        "Аномальная тепловая зона",
        ImageType.THERMAL,
        "Запланируйте повторную тепловизионную съёмку с близкого расстояния при стабильной "
        "освещённости (>600 Вт/м²), чтобы подтвердить аномалию.",
    ),
    T.VISIBLE_MECHANICAL_DAMAGE: DefectCategory(
        "Механическое повреждение",
        ImageType.RGB,
        "Осмотрите стекло и тыльную плёнку модуля на месте; при разбитом стекле отключите стринг, "
        "чтобы снизить риски для безопасности и проникновения влаги.",
    ),
    T.SURFACE_CRACK: DefectCategory(
        "Трещина стекла",
        ImageType.RGB,
        "Подтвердите визуально на месте. Примечание: скрытые микротрещины элементов выявляются "
        "только методом электролюминесценции (EL) и не подтверждаются по RGB-снимкам.",
    ),
    T.SOILING: DefectCategory(
        "Загрязнение",
        ImageType.RGB,
        "Включите затронутые ряды в ближайший цикл очистки и сравните выработку до и после.",
    ),
    T.DUST_OR_SAND: DefectCategory(
        "Пыль / песок",
        ImageType.RGB,
        "Запланируйте очистку; в сухие и ветреные сезоны рассмотрите более частую очистку.",
    ),
    T.PARTIAL_SHADING: DefectCategory(
        "Частичное затенение",
        ImageType.RGB,
        "Найдите источник затенения (растительность, конструкции, мусор) и устраните или обрежьте его.",
    ),
    T.FRAME_OR_MOUNT_DAMAGE: DefectCategory(
        "Повреждение рамы / крепления",
        ImageType.RGB,
        "Осмотрите несущую конструкцию и зажимы; подтяните с нужным моментом или замените повреждённые элементы.",
    ),
    T.VISUAL_ANOMALY: DefectCategory(
        "Визуальная аномалия",
        ImageType.RGB,
        "Рекомендуется ручная проверка инженером-диагностом.",
    ),
}


def modality_of(defect_type: DefectType) -> ImageType:
    return CATALOG[defect_type].modality

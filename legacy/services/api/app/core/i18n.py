"""Russian display labels for enum values in user-facing text (error messages, PDF report).

Mirrors packages/twin-core/src/utils/labels.ts so the backend and the dashboard use the same
wording. Enum values themselves are never translated: only how they are shown.
"""

from enum import Enum

SEVERITY = {"CRITICAL": "Критический", "HIGH": "Высокий", "MEDIUM": "Средний", "LOW": "Низкий"}
DEFECT_STATUS = {
    "OPEN": "Открыт",
    "UNDER_REVIEW": "На проверке",
    "IN_REPAIR": "В ремонте",
    "RESOLVED": "Устранён",
    "FALSE_POSITIVE": "Ложное срабатывание",
}
DETECTION_SOURCE = {"DEMO": "ДЕМО", "AI_MODEL": "Модель ИИ", "MANUAL": "Вручную"}
IMAGE_TYPE = {"RGB": "RGB", "THERMAL": "ИК"}
INSPECTION_TYPE = {"RGB": "RGB", "THERMAL": "ИК", "RGB_AND_THERMAL": "RGB + ИК"}
INSPECTION_STATUS = {
    "PLANNED": "Запланирована",
    "IN_PROGRESS": "Выполняется",
    "PROCESSING": "Обработка",
    "COMPLETED": "Завершена",
    "FAILED": "Ошибка",
}
TASK_STATUS = {
    "OPEN": "Открыта",
    "ASSIGNED": "Назначена",
    "IN_PROGRESS": "В работе",
    "COMPLETED": "Выполнена",
    "CANCELLED": "Отменена",
}
TASK_PRIORITY = {"URGENT": "Срочный", "HIGH": "Высокий", "MEDIUM": "Средний", "LOW": "Низкий"}
MISSION_STATUS = {
    "PLANNED": "Запланирована",
    "RUNNING": "В полёте",
    "PAUSED": "Пауза",
    "RETURNING": "Возврат на базу",
    "COMPLETED": "Завершена",
    "ABORTED": "Прервана",
    "FAILED": "Ошибка",
}
MISSION_ACTION = {
    "start": "запустить",
    "pause": "приостановить",
    "resume": "возобновить",
    "return-home": "вернуть на базу",
    "stop": "остановить",
    "complete": "завершить",
}


def label(table: dict[str, str], value: object) -> str:
    """Russian label for an enum member or raw value; falls back to the value itself."""
    key = value.value if isinstance(value, Enum) else str(value)
    return table.get(key, key)


def quoted(table: dict[str, str], value: object) -> str:
    return f"«{label(table, value)}»"

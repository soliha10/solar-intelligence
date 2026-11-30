from fastapi import HTTPException, status

# Russian "<entity> not found" messages. Callers pass the English entity name; it is kept as the
# lookup key so call sites (including ones owned by other modules) do not need to change.
NOT_FOUND_MESSAGES = {
    "Capture": "Снимок не найден",
    "Defect": "Дефект не найден",
    "Image": "Изображение не найдено",
    "Inspection": "Инспекция не найдена",
    "Maintenance task": "Задача обслуживания не найдена",
    "Mission": "Миссия не найдена",
    "Panel": "Панель не найдена",
    "Report": "Отчёт не найден",
    "Solar plant": "СЭС не найдена",
    "User": "Пользователь не найден",
    "Waypoint": "Точка маршрута не найдена",
    "Demo fixtures": "Демо-данные не найдены",
    "Demo SCADA data for this plant": "Демо-данные SCADA для этой СЭС не найдены",
}


def not_found_message(entity: str) -> str:
    return NOT_FOUND_MESSAGES.get(entity) or f"Не найдено: {entity}"


class NotFoundError(HTTPException):
    def __init__(self, entity: str) -> None:
        super().__init__(status_code=status.HTTP_404_NOT_FOUND, detail=not_found_message(entity))


class ConflictError(HTTPException):
    def __init__(self, detail: str) -> None:
        super().__init__(status_code=status.HTTP_409_CONFLICT, detail=detail)


class ValidationFailed(HTTPException):
    def __init__(self, detail: str) -> None:
        super().__init__(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=detail)


class ForbiddenError(HTTPException):
    def __init__(self, detail: str = "Недостаточно прав для выполнения этого действия") -> None:
        super().__init__(status_code=status.HTTP_403_FORBIDDEN, detail=detail)

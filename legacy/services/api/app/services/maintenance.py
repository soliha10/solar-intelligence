from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationFailed
from app.core.i18n import TASK_STATUS, quoted
from app.core.permissions import Action, can
from app.models import Defect, MaintenanceTask, User
from app.models.enums import DefectSeverity, DefectStatus, EntityType, TaskPriority, TaskStatus, UserRole
from app.schemas.maintenance import TaskCreate, TaskUpdate
from app.services.activity import log_activity
from app.services.plants import get_plant_or_404
from app.services.twin import refresh_panel

T = TaskStatus

ALLOWED_TRANSITIONS: dict[TaskStatus, set[TaskStatus]] = {
    T.OPEN: {T.ASSIGNED, T.IN_PROGRESS, T.CANCELLED},
    T.ASSIGNED: {T.OPEN, T.IN_PROGRESS, T.CANCELLED},
    T.IN_PROGRESS: {T.ASSIGNED, T.COMPLETED, T.CANCELLED},
    T.COMPLETED: set(),
    T.CANCELLED: {T.OPEN},
}
ACTIVE = {T.OPEN, T.ASSIGNED, T.IN_PROGRESS}

PRIORITY_FROM_SEVERITY = {
    DefectSeverity.CRITICAL: TaskPriority.URGENT,
    DefectSeverity.HIGH: TaskPriority.HIGH,
    DefectSeverity.MEDIUM: TaskPriority.MEDIUM,
    DefectSeverity.LOW: TaskPriority.LOW,
}
ASSIGNABLE_ROLES = {UserRole.OM_SPECIALIST}
# Fields an O&M specialist may change on a task assigned to them.
WORKER_FIELDS = {"status", "resolution_notes"}


def get_task_or_404(db: Session, task_id: int) -> MaintenanceTask:
    task = db.scalar(
        select(MaintenanceTask)
        .options(
            joinedload(MaintenanceTask.plant),
            joinedload(MaintenanceTask.defect),
            joinedload(MaintenanceTask.assignee),
            joinedload(MaintenanceTask.creator),
        )
        .where(MaintenanceTask.id == task_id)
    )
    if task is None:
        raise NotFoundError("Maintenance task")
    return task


def _validate_assignee(db: Session, user_id: int) -> User:
    assignee = db.get(User, user_id)
    if assignee is None or not assignee.is_active:
        raise ValidationFailed("Исполнитель не найден или неактивен")
    if assignee.role not in ASSIGNABLE_ROLES:
        raise ValidationFailed("Задачи можно назначать только специалистам O&M")
    return assignee


def _sync_defect_status(db: Session, task: MaintenanceTask) -> None:
    """Keep the linked defect's status consistent with its maintenance work."""
    defect = task.defect
    if defect is None or defect.status is DefectStatus.FALSE_POSITIVE:
        return
    if task.status is T.IN_PROGRESS:
        defect.status = DefectStatus.IN_REPAIR
    elif task.status is T.COMPLETED:
        from app.services.repair import on_task_completed  # local import: repair imports this module lazily

        on_task_completed(db, task)  # twin defects wait for the drone re-inspection ("проверка")
    elif task.status in (T.CANCELLED, T.OPEN, T.ASSIGNED) and defect.status is DefectStatus.IN_REPAIR:
        others_in_progress = any(t.id != task.id and t.status is T.IN_PROGRESS for t in defect.tasks)
        if not others_in_progress:
            defect.status = DefectStatus.OPEN
    refresh_panel(db, defect.panel_id)


def create_task(db: Session, data: TaskCreate, user: User) -> MaintenanceTask:
    defect: Defect | None = None
    if data.defect_id is not None:
        defect = db.get(Defect, data.defect_id)
        if defect is None:
            raise NotFoundError("Defect")
        if data.plant_id is not None and data.plant_id != defect.plant_id:
            raise ValidationFailed("Дефект не относится к выбранной СЭС")
        plant_id = defect.plant_id
    elif data.plant_id is not None:
        plant_id = data.plant_id
    else:
        raise ValidationFailed("Укажите plant_id или defect_id")
    get_plant_or_404(db, plant_id)

    if data.assigned_to is not None:
        _validate_assignee(db, data.assigned_to)

    priority = data.priority or (PRIORITY_FROM_SEVERITY[defect.severity] if defect else TaskPriority.MEDIUM)
    task = MaintenanceTask(
        plant_id=plant_id,
        defect_id=data.defect_id,
        title=data.title,
        description=data.description,
        priority=priority,
        status=T.ASSIGNED if data.assigned_to else T.OPEN,
        assigned_to=data.assigned_to,
        due_date=data.due_date,
        created_by=user.id,
    )
    db.add(task)
    db.flush()
    log_activity(
        db, user, EntityType.MAINTENANCE_TASK, task.id, "created",
        {"title": task.title, "defect_id": task.defect_id, "assigned_to": task.assigned_to, "priority": priority.value},
    )
    db.commit()
    return get_task_or_404(db, task.id)


def update_task(db: Session, task_id: int, data: TaskUpdate, user: User) -> MaintenanceTask:
    task = get_task_or_404(db, task_id)
    changes = data.model_dump(exclude_unset=True)
    if not changes:
        return task

    is_manager = can(user.role, Action.TASK_MANAGE)
    if not is_manager:
        if not can(user.role, Action.TASK_WORK) or task.assigned_to != user.id:
            raise ForbiddenError("Изменять эту задачу может только назначенный специалист или менеджер")
        disallowed = set(changes) - WORKER_FIELDS
        if disallowed:
            raise ForbiddenError(f"Вы не можете изменять поля: {', '.join(sorted(disallowed))}")

    if task.status is T.COMPLETED:
        raise ConflictError("Выполненные задачи доступны только для чтения")

    details: dict = {}
    new_status = changes.pop("status", None)

    if "assigned_to" in changes:
        assignee_id = changes.pop("assigned_to")
        if assignee_id is not None:
            _validate_assignee(db, assignee_id)
        if assignee_id != task.assigned_to:
            details["assigned_to"] = {"from": task.assigned_to, "to": assignee_id}
            task.assigned_to = assignee_id
            if new_status is None:
                if assignee_id and task.status is T.OPEN:
                    new_status = T.ASSIGNED
                elif assignee_id is None and task.status is T.ASSIGNED:
                    new_status = T.OPEN

    for key, value in changes.items():
        setattr(task, key, value)
    if changes:
        details["fields"] = sorted(changes)

    if new_status is not None and new_status != task.status:
        if new_status not in ALLOWED_TRANSITIONS[task.status]:
            raise ConflictError(f"Нельзя сменить статус задачи с {quoted(TASK_STATUS, task.status)} на {quoted(TASK_STATUS, new_status)}")
        if new_status in (T.ASSIGNED, T.IN_PROGRESS) and task.assigned_to is None:
            raise ValidationFailed("Назначьте специалиста, прежде чем начинать задачу")
        if new_status is T.COMPLETED and not (task.resolution_notes or "").strip():
            raise ValidationFailed("Чтобы выполнить задачу, заполните описание выполненных работ")
        details["status"] = {"from": task.status.value, "to": new_status.value}
        task.status = new_status
        task.completed_at = datetime.now(UTC) if new_status is T.COMPLETED else None
        _sync_defect_status(db, task)

    action = "status_changed" if "status" in details else "updated"
    log_activity(db, user, EntityType.MAINTENANCE_TASK, task.id, action, details)
    db.commit()
    return get_task_or_404(db, task_id)


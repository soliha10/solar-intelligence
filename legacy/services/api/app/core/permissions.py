"""Role-based access control matrix.

Kept in one place so the API and documentation stay consistent. The frontend
mirrors this table in `src/utils/permissions.ts` purely to hide controls; the
backend is the source of truth and enforces every rule.
"""

from enum import StrEnum

from app.models.enums import UserRole

R = UserRole


class Action(StrEnum):
    PLANT_WRITE = "plant:write"
    PLANT_DELETE = "plant:delete"
    INSPECTION_WRITE = "inspection:write"
    IMAGE_UPLOAD = "image:upload"
    DIAGNOSTICS_RUN = "diagnostics:run"
    DEFECT_WRITE = "defect:write"
    TASK_CREATE = "task:create"
    TASK_MANAGE = "task:manage"  # assign, reprioritise, edit any task
    TASK_WORK = "task:work"  # update status / notes on own tasks
    REPORT_GENERATE = "report:generate"
    USER_MANAGE = "user:manage"
    MISSION_RUN = "mission:run"  # create/control simulated missions, upload captures & telemetry


PERMISSIONS: dict[Action, frozenset[UserRole]] = {
    Action.PLANT_WRITE: frozenset({R.ADMIN, R.PLANT_MANAGER}),
    Action.PLANT_DELETE: frozenset({R.ADMIN, R.PLANT_MANAGER}),
    Action.INSPECTION_WRITE: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DRONE_OPERATOR}),
    Action.IMAGE_UPLOAD: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DRONE_OPERATOR}),
    Action.DIAGNOSTICS_RUN: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DIAGNOSTIC_ENGINEER}),
    Action.DEFECT_WRITE: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DIAGNOSTIC_ENGINEER}),
    Action.TASK_CREATE: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DIAGNOSTIC_ENGINEER}),
    Action.TASK_MANAGE: frozenset({R.ADMIN, R.PLANT_MANAGER}),
    Action.TASK_WORK: frozenset({R.ADMIN, R.PLANT_MANAGER, R.OM_SPECIALIST}),
    Action.REPORT_GENERATE: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DIAGNOSTIC_ENGINEER}),
    Action.USER_MANAGE: frozenset({R.ADMIN}),
    Action.MISSION_RUN: frozenset({R.ADMIN, R.PLANT_MANAGER, R.DRONE_OPERATOR}),
}


def can(role: UserRole, action: Action) -> bool:
    return role in PERMISSIONS[action]

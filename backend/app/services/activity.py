from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import ActivityLog, User
from app.models.enums import EntityType


def log_activity(
    db: Session,
    user: User | None,
    entity_type: EntityType,
    entity_id: int,
    action: str,
    details: dict[str, Any] | None = None,
) -> None:
    """Add an activity entry to the current transaction (committed by the caller)."""
    db.add(
        ActivityLog(
            user_id=user.id if user else None,
            entity_type=entity_type.value,
            entity_id=entity_id,
            action=action,
            details=details,
        )
    )


def list_activity(
    db: Session, entity_type: EntityType | None, entity_id: int | None, limit: int
) -> list[ActivityLog]:
    stmt = select(ActivityLog).options(joinedload(ActivityLog.user)).order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
    if entity_type:
        stmt = stmt.where(ActivityLog.entity_type == entity_type.value)
    if entity_id:
        stmt = stmt.where(ActivityLog.entity_id == entity_id)
    return list(db.scalars(stmt.limit(limit)))

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession, require
from app.core.errors import ConflictError
from app.core.permissions import Action
from app.core.security import hash_password
from app.models import User
from app.models.enums import EntityType, UserRole
from app.schemas.user import UserCreate, UserRead
from app.services.activity import log_activity

router = APIRouter(prefix="/users", tags=["users"])


@router.get("", response_model=list[UserRead])
def list_users(db: DbSession, _: CurrentUser, role: Annotated[UserRole | None, Query()] = None) -> list[User]:
    stmt = select(User).where(User.is_active.is_(True)).order_by(User.full_name)
    if role:
        stmt = stmt.where(User.role == role)
    return list(db.scalars(stmt))


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(body: UserCreate, db: DbSession, admin: Annotated[User, Depends(require(Action.USER_MANAGE))]) -> User:
    if db.scalar(select(User.id).where(func.lower(User.email) == body.email.lower())):
        raise ConflictError("Пользователь с таким email уже существует")
    user = User(full_name=body.full_name, email=body.email.lower(), password_hash=hash_password(body.password), role=body.role)
    db.add(user)
    db.flush()
    log_activity(db, admin, EntityType.USER, user.id, "created", {"role": body.role.value})
    db.commit()
    return user

from collections.abc import Mapping
from typing import Any

from sqlalchemy import Select, case, func, select
from sqlalchemy.orm import Session

from app.core.errors import ValidationFailed
from app.schemas.common import PageParams


def apply_sort(stmt: Select, sort: str | None, fields: Mapping[str, Any], default: str) -> Select:
    key = sort or default
    descending = key.startswith("-")
    name = key.lstrip("-")
    column = fields.get(name)
    if column is None:
        allowed = ", ".join(sorted(fields))
        raise ValidationFailed(f"Неподдерживаемое поле сортировки '{name}'. Допустимые: {allowed}")
    return stmt.order_by(column.desc().nulls_last() if descending else column.asc().nulls_last())


def paginate(db: Session, stmt: Select, params: PageParams) -> tuple[list[Any], int]:
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    rows = db.execute(stmt.limit(params.page_size).offset(params.offset))
    return list(rows.unique().all()), total


def rank(column: Any, ordered_values: list[str]) -> Any:
    """Order an enum column by business rank (e.g. CRITICAL > HIGH) instead of alphabetically."""
    return case({v: i for i, v in enumerate(ordered_values)}, value=column, else_=len(ordered_values))

"""maintenance task crew

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-27 12:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0003'
down_revision: str | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('maintenance_tasks', sa.Column('crew', sa.String(length=32), nullable=True))
    op.create_index(op.f('ix_maintenance_tasks_crew'), 'maintenance_tasks', ['crew'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_maintenance_tasks_crew'), table_name='maintenance_tasks')
    op.drop_column('maintenance_tasks', 'crew')

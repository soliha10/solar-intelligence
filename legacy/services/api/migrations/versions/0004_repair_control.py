"""repair control: re-inspection missions and defect verification

Revision ID: 0004
Revises: 0003
Create Date: 2026-11-29 12:00:00
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0004'
down_revision: str | None = '0003'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('drone_missions', sa.Column('purpose', sa.String(length=16), nullable=False, server_default='INSPECTION'))
    op.add_column('drone_missions', sa.Column('target_defect_ids', postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column('defects', sa.Column('verification_mission_id', sa.Integer(), nullable=True))
    op.add_column('defects', sa.Column('verification_capture_id', sa.Integer(), nullable=True))
    op.add_column('defects', sa.Column('verification_result', sa.String(length=16), nullable=True))
    op.add_column('defects', sa.Column('verified_at', sa.DateTime(timezone=True), nullable=True))
    op.create_foreign_key(op.f('fk_defects_verification_mission_id_drone_missions'), 'defects', 'drone_missions', ['verification_mission_id'], ['id'], ondelete='SET NULL')
    op.create_foreign_key(op.f('fk_defects_verification_capture_id_captured_images'), 'defects', 'captured_images', ['verification_capture_id'], ['id'], ondelete='SET NULL')


def downgrade() -> None:
    op.drop_constraint(op.f('fk_defects_verification_capture_id_captured_images'), 'defects', type_='foreignkey')
    op.drop_constraint(op.f('fk_defects_verification_mission_id_drone_missions'), 'defects', type_='foreignkey')
    for c in ('verified_at', 'verification_result', 'verification_capture_id', 'verification_mission_id'):
        op.drop_column('defects', c)
    op.drop_column('drone_missions', 'target_defect_ids')
    op.drop_column('drone_missions', 'purpose')

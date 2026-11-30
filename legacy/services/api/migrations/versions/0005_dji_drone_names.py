"""simulated drones are named after the storyboard equipment (DJI Matrice 4TD + DJI Dock 3)

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-29 13:00:00
"""
from collections.abc import Sequence

from alembic import op

revision: str = '0005'
down_revision: str | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE drones SET name = 'M4TD-' || lpad(plant_id::text, 2, '0'), "
        "model = 'DJI Matrice 4TD + DJI Dock 3 (симуляция)' WHERE is_simulated"
    )


def downgrade() -> None:
    op.execute(
        "UPDATE drones SET name = 'SIM-QUAD-' || lpad(plant_id::text, 2, '0'), "
        "model = 'Смоделированный квадрокоптер (симуляция в браузере)' WHERE is_simulated"
    )

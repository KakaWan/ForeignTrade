"""add company priority field

Revision ID: f8c3a1b24d51
Revises: e4a7c2d91f30
Create Date: 2026-12-10 17:45:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "f8c3a1b24d51"
down_revision: Union[str, None] = "e4a7c2d91f30"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "companies",
        sa.Column("priority", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_companies_priority", "companies", ["priority"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_companies_priority", table_name="companies")
    op.drop_column("companies", "priority")

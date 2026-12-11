"""add company_size field to companies

Revision ID: a9e2d4c71b63
Revises: f8c3a1b24d51
Create Date: 2026-12-11 17:05:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a9e2d4c71b63"
down_revision: Union[str, None] = "f8c3a1b24d51"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "companies",
        sa.Column("company_size", sa.String(length=50), nullable=True),
    )
    op.create_index("ix_companies_company_size", "companies", ["company_size"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_companies_company_size", table_name="companies")
    op.drop_column("companies", "company_size")

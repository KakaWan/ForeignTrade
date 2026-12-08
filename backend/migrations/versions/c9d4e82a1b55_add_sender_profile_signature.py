"""add signature column to sender_profiles

Revision ID: c9d4e82a1b55
Revises: b7e3a91c2f40
Create Date: 2026-12-08 19:15:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c9d4e82a1b55'
down_revision: Union[str, None] = 'b7e3a91c2f40'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('sender_profiles', sa.Column('signature', sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column('sender_profiles', 'signature')

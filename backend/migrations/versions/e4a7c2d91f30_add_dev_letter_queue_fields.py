"""add multi-contact outreach queue fields to dev_letters

Revision ID: e4a7c2d91f30
Revises: d1f5b3a7e902
Create Date: 2026-12-10 17:05:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e4a7c2d91f30'
down_revision: Union[str, None] = 'd1f5b3a7e902'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('dev_letters', sa.Column('queue_status', sa.String(length=20), nullable=False, server_default='draft'))
    op.add_column('dev_letters', sa.Column('scheduled_for', sa.DateTime(), nullable=True))
    op.add_column('dev_letters', sa.Column('priority', sa.Integer(), nullable=False, server_default='2'))
    op.add_column('dev_letters', sa.Column('outreach_angle', sa.String(length=300), nullable=True))
    op.create_index('ix_dev_letters_queue_status', 'dev_letters', ['queue_status'])
    op.create_index('ix_dev_letters_scheduled_for', 'dev_letters', ['scheduled_for'])
    # Backfill already-sent letters
    op.execute("UPDATE dev_letters SET queue_status = 'sent' WHERE is_sent = 1")


def downgrade() -> None:
    op.drop_index('ix_dev_letters_scheduled_for', table_name='dev_letters')
    op.drop_index('ix_dev_letters_queue_status', table_name='dev_letters')
    op.drop_column('dev_letters', 'outreach_angle')
    op.drop_column('dev_letters', 'priority')
    op.drop_column('dev_letters', 'scheduled_for')
    op.drop_column('dev_letters', 'queue_status')

"""drop unused department and seniority columns from employees

Revision ID: d1f5b3a7e902
Revises: c9d4e82a1b55
Create Date: 2026-12-09 19:05:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd1f5b3a7e902'
down_revision: Union[str, None] = 'c9d4e82a1b55'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('employees') as batch_op:
        batch_op.drop_index('ix_employees_department')
        batch_op.drop_index('ix_employees_seniority')
        batch_op.drop_column('department')
        batch_op.drop_column('seniority')


def downgrade() -> None:
    with op.batch_alter_table('employees') as batch_op:
        batch_op.add_column(sa.Column('department', sa.String(length=200), nullable=True))
        batch_op.add_column(sa.Column('seniority', sa.String(length=50), nullable=True))
        batch_op.create_index('ix_employees_department', ['department'])
        batch_op.create_index('ix_employees_seniority', ['seniority'])

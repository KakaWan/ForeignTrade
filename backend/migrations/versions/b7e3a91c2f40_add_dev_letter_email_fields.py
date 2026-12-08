"""add dev_letter email fields (subject, recipient, cc, bcc, body_html, message_id)

Revision ID: b7e3a91c2f40
Revises: 480c4fe6ee3c
Create Date: 2026-12-08 16:15:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7e3a91c2f40'
down_revision: Union[str, None] = '480c4fe6ee3c'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('dev_letters', sa.Column('subject', sa.String(length=500), nullable=True))
    op.add_column('dev_letters', sa.Column('recipient_email', sa.String(length=255), nullable=True))
    op.add_column('dev_letters', sa.Column('cc', sa.Text(), nullable=True))
    op.add_column('dev_letters', sa.Column('bcc', sa.Text(), nullable=True))
    op.add_column('dev_letters', sa.Column('body_html', sa.Text(), nullable=True))
    op.add_column('dev_letters', sa.Column('message_id', sa.String(length=255), nullable=True))
    op.create_index('ix_dev_letters_recipient_email', 'dev_letters', ['recipient_email'])
    op.create_index('ix_dev_letters_sent_at', 'dev_letters', ['sent_at'])


def downgrade() -> None:
    op.drop_index('ix_dev_letters_sent_at', table_name='dev_letters')
    op.drop_index('ix_dev_letters_recipient_email', table_name='dev_letters')
    op.drop_column('dev_letters', 'message_id')
    op.drop_column('dev_letters', 'body_html')
    op.drop_column('dev_letters', 'bcc')
    op.drop_column('dev_letters', 'cc')
    op.drop_column('dev_letters', 'recipient_email')
    op.drop_column('dev_letters', 'subject')

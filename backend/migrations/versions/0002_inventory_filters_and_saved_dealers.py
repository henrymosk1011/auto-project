"""inventory filters and saved dealers

Revision ID: 0002
Revises: 0001
Adds listing availability, drivetrain and seats, plus saved dealers with a location.
Create Date: 2026-12-08 21:54:03.687751
"""

from alembic import op
import sqlalchemy as sa


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('dealerships', schema=None) as batch_op:
        batch_op.add_column(sa.Column('is_saved', sa.Boolean(), server_default=sa.false(), nullable=False))
        batch_op.add_column(sa.Column('latitude', sa.Float(), nullable=True))
        batch_op.add_column(sa.Column('longitude', sa.Float(), nullable=True))

    with op.batch_alter_table('listings', schema=None) as batch_op:
        batch_op.add_column(sa.Column('availability', sa.String(length=12), server_default='on_lot', nullable=False))
        batch_op.add_column(sa.Column('drivetrain', sa.String(length=10), server_default='', nullable=False))
        batch_op.add_column(sa.Column('seats', sa.Integer(), nullable=True))



def downgrade() -> None:
    with op.batch_alter_table('listings', schema=None) as batch_op:
        batch_op.drop_column('seats')
        batch_op.drop_column('drivetrain')
        batch_op.drop_column('availability')

    with op.batch_alter_table('dealerships', schema=None) as batch_op:
        batch_op.drop_column('longitude')
        batch_op.drop_column('latitude')
        batch_op.drop_column('is_saved')


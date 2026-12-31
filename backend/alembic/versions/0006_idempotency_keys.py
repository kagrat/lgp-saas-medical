"""Table des cles d'idempotence (rejeu sur de files d'attente hors ligne)

Idempotente. Revision ID: 0006 / Revises: 0005
"""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if "idempotency_keys" not in sa.inspect(bind).get_table_names():
        op.create_table(
            "idempotency_keys",
            sa.Column("id", sa.UUID(as_uuid=False), primary_key=True),
            sa.Column("user_id", sa.String(64), nullable=False),
            sa.Column("key", sa.String(100), nullable=False),
            sa.Column("fingerprint", sa.String(64), nullable=False),
            sa.Column("response_status", sa.Integer(), nullable=True),
            sa.Column("response_body", sa.Text(), nullable=True),
            sa.Column("content_type", sa.String(100), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.UniqueConstraint("user_id", "key", name="uq_idempotency_user_key"),
        )


def downgrade() -> None:
    op.drop_table("idempotency_keys")

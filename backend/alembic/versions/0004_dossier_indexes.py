"""index du dossier patient pagine

Idempotente: sur une base qui possede deja ces index, rien n'est recree.

Revision ID: 0004
Revises: 0003
"""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

INDEXES = (
    ("medical_documents", ("patient_id", "document_type", "created_at")),
    ("appointments", ("patient_id", "scheduled_at")),
)


def _name(table, cols):
    return f"ix_{table}_{'_'.join(cols)}"[:63]


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing_tables = set(inspector.get_table_names())
    for table, cols in INDEXES:
        if table not in existing_tables:
            continue
        have = {c["name"] for c in inspector.get_columns(table)}
        if not set(cols) <= have:
            continue
        op.create_index(_name(table, cols), table, list(cols), if_not_exists=True)


def downgrade() -> None:
    for table, cols in INDEXES:
        op.drop_index(_name(table, cols), table_name=table, if_exists=True)

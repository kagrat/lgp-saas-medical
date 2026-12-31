"""6 nouveaux roles, pointage du personnel, rappel RDV 24 h

Idempotente (peut etre rejouee, ou appliquee apres le SQL manuel
MIGRATION_2026_12_roles_pointage_rappels.sql).

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

NEW_ROLES = ("DEPARTMENT_HEAD", "MIDWIFE", "ANESTHETIST", "PHYSIOTHERAPIST", "RADIOLOGIST", "MAINTENANCE_AGENT")


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        # ALTER TYPE ... ADD VALUE doit etre valide avant toute utilisation.
        with op.get_context().autocommit_block():
            for role in NEW_ROLES:
                op.execute(f"ALTER TYPE userrole ADD VALUE IF NOT EXISTS '{role}'")
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("appointments")}
    if "reminder_sent_at" not in cols:
        op.add_column("appointments", sa.Column("reminder_sent_at", sa.DateTime(), nullable=True))
    if "attendance_records" not in inspector.get_table_names():
        op.create_table(
            "attendance_records",
            sa.Column("id", sa.UUID(as_uuid=False), primary_key=True),
            sa.Column("establishment_id", sa.UUID(as_uuid=False), sa.ForeignKey("establishments.id"), nullable=False),
            sa.Column("user_id", sa.UUID(as_uuid=False), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("clock_in", sa.DateTime(), nullable=False),
            sa.Column("clock_out", sa.DateTime(), nullable=True),
            sa.Column("note", sa.String(300), nullable=True),
        )
    existing_ix = {i["name"] for i in sa.inspect(bind).get_indexes("attendance_records")}
    if "ix_attendance_user_clock_in" not in existing_ix:
        op.create_index("ix_attendance_user_clock_in", "attendance_records", ["user_id", "clock_in"])


def downgrade() -> None:
    op.drop_table("attendance_records")
    op.drop_column("appointments", "reminder_sent_at")
    # Les valeurs d'enum PostgreSQL ne se retirent pas proprement: laissees.

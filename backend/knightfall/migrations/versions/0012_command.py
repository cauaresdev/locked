"""Batcomputer: fixed weekly blocks, the day's blocks, rules, settings and debriefs.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _athlete_fk() -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["athlete_id"], ["athletes.id"], ondelete="CASCADE")


def upgrade() -> None:
    op.create_table(
        "command_fixed_blocks",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("athlete_id", sa.String(length=36), nullable=False),
        sa.Column("title", sa.String(length=80), nullable=False),
        sa.Column("weekdays", sa.String(length=13), nullable=False),
        sa.Column("start", sa.String(length=5), nullable=False),
        sa.Column("end", sa.String(length=5), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _athlete_fk(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_command_fixed_blocks_athlete_id", "command_fixed_blocks", ["athlete_id"])
    op.create_table(
        "command_blocks",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("athlete_id", sa.String(length=36), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("title", sa.String(length=80), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("start", sa.String(length=5), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("done_minutes", sa.Integer(), nullable=True),
        sa.Column("miss_reason", sa.String(length=200), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _athlete_fk(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_command_blocks_athlete_day", "command_blocks", ["athlete_id", "day"])
    op.create_table(
        "command_rules",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("athlete_id", sa.String(length=36), nullable=False),
        sa.Column("trigger", sa.String(length=160), nullable=False),
        sa.Column("action", sa.String(length=200), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("uses", sa.Integer(), nullable=False),
        sa.Column("last_used_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _athlete_fk(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_command_rules_athlete_id", "command_rules", ["athlete_id"])
    op.create_table(
        "command_settings",
        sa.Column("athlete_id", sa.String(length=36), nullable=False),
        sa.Column("checklist", sa.String(length=1000), nullable=True),
        _athlete_fk(),
        sa.PrimaryKeyConstraint("athlete_id"),
    )
    op.create_table(
        "command_debriefs",
        sa.Column("athlete_id", sa.String(length=36), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("planned_minutes", sa.Integer(), nullable=False),
        sa.Column("done_minutes", sa.Integer(), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("priority_1", sa.String(length=120), nullable=True),
        sa.Column("priority_2", sa.String(length=120), nullable=True),
        sa.Column("priority_3", sa.String(length=120), nullable=True),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=False),
        _athlete_fk(),
        sa.PrimaryKeyConstraint("athlete_id", "day"),
    )


def downgrade() -> None:
    op.drop_table("command_debriefs")
    op.drop_table("command_settings")
    op.drop_index("ix_command_rules_athlete_id", table_name="command_rules")
    op.drop_table("command_rules")
    op.drop_index("ix_command_blocks_athlete_day", table_name="command_blocks")
    op.drop_table("command_blocks")
    op.drop_index("ix_command_fixed_blocks_athlete_id", table_name="command_fixed_blocks")
    op.drop_table("command_fixed_blocks")

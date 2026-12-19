"""Persistence (SQLAlchemy 2.0).

SQLite by default for local dev/tests; set KNIGHTFALL_DATABASE_URL to a
PostgreSQL URL (postgresql+psycopg://...) in production. Schema changes go
through Alembic (knightfall/migrations); the app upgrades to head on startup.
Client-generated UUIDs on logs/food entries make offline retries idempotent.
"""

from __future__ import annotations

import os
from collections.abc import Iterator
from datetime import date, datetime, timezone
from pathlib import Path

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    create_engine,
    select,
)
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from .domain import Modality
from .records import SetRecord

DEFAULT_URL = "sqlite:///./knightfall.db"
MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class AuthToken(Base):
    __tablename__ = "auth_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)  # sha256 hex; raw token never stored
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class Athlete(Base):
    __tablename__ = "athletes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    tier: Mapped[str] = mapped_column(String(32))
    cycle_start: Mapped[date] = mapped_column(Date)
    chaos_seed: Mapped[str] = mapped_column(String(64))
    bodyweight_kg: Mapped[float] = mapped_column(Float)
    body_fat_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    height_cm: Mapped[float | None] = mapped_column(Float, nullable=True)
    birth_year: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sex: Mapped[str | None] = mapped_column(String(8), nullable=True)  # "male" | "female"
    hr_max_override: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    early_bird_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    wake_time: Mapped[str] = mapped_column(String(5), default="04:00")  # HH:MM local
    waiver_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # Comma-separated domain.Implement values the athlete has access to; NULL = a full gym.
    equipment: Mapped[str | None] = mapped_column(String(512), nullable=True)
    sleep_target_hours: Mapped[float] = mapped_column(Float, default=8.0)
    steps_target: Mapped[int] = mapped_column(Integer, default=8000)
    training_time: Mapped[str | None] = mapped_column(String(5), nullable=True)  # HH:MM local; NULL = not set
    # Comma-separated optional routine items switched on (routine.py); NULL = the defaults.
    routine_items: Mapped[str | None] = mapped_column(String(255), nullable=True)
    nutrition_goal: Mapped[str] = mapped_column(String(8), default="cut")  # nutrition.GOAL_KCAL_PER_LB_LBM
    health_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SetLog(Base):
    __tablename__ = "set_logs"
    __table_args__ = (Index("ix_set_logs_athlete_day", "athlete_id", "performed_on"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # client-generated UUID
    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"))
    performed_on: Mapped[date] = mapped_column(Date)
    exercise_id: Mapped[str] = mapped_column(String(64))
    set_index: Mapped[int] = mapped_column(Integer)
    reps: Mapped[int | None] = mapped_column(Integer, nullable=True)
    load_kg: Mapped[float | None] = mapped_column(Float, nullable=True)
    duration_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)
    distance_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    rpe: Mapped[float | None] = mapped_column(Float, nullable=True)
    modality: Mapped[str | None] = mapped_column(String(16), nullable=True)  # as prescribed (e1RM uses straight sets)
    performed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)  # device clock
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    def to_record(self) -> SetRecord:
        return SetRecord(
            performed_on=self.performed_on,
            exercise_id=self.exercise_id,
            reps=self.reps,
            load_kg=self.load_kg,
            duration_seconds=self.duration_seconds,
            distance_m=self.distance_m,
            rpe=self.rpe,
            modality=Modality(self.modality) if self.modality else None,
        )


class ReadinessEntry(Base):
    __tablename__ = "readiness_entries"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    hrv_ms: Mapped[float | None] = mapped_column(Float, nullable=True)
    # Apple Health reports SDNN, Health Connect/most straps RMSSD: baselines only compare like with like.
    hrv_method: Mapped[str] = mapped_column(String(8), default="rmssd")
    resting_hr: Mapped[float | None] = mapped_column(Float, nullable=True)
    sleep_hours: Mapped[float | None] = mapped_column(Float, nullable=True)
    soreness: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="manual")


class TelemetrySample(Base):
    """Heart rate / power / cadence samples. A TimescaleDB hypertable on Postgres."""

    __tablename__ = "telemetry_samples"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)  # "hr" | "power" | "cadence"
    ts: Mapped[datetime] = mapped_column(DateTime(timezone=True), primary_key=True)
    value: Mapped[float] = mapped_column(Float)


class FoodProduct(Base):
    """Barcode lookup cache (Open Food Facts), nutrients per 100 g."""

    __tablename__ = "food_products"

    barcode: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(255))
    brand: Mapped[str | None] = mapped_column(String(255), nullable=True)
    kcal_100g: Mapped[float | None] = mapped_column(Float, nullable=True)
    protein_100g: Mapped[float | None] = mapped_column(Float, nullable=True)
    carbs_100g: Mapped[float | None] = mapped_column(Float, nullable=True)
    fat_100g: Mapped[float | None] = mapped_column(Float, nullable=True)
    sodium_mg_100g: Mapped[float | None] = mapped_column(Float, nullable=True)
    serving_g: Mapped[float | None] = mapped_column(Float, nullable=True)
    dairy: Mapped[str] = mapped_column(String(16))  # see nutrition.Dairy
    dairy_evidence: Mapped[str] = mapped_column(String(500), default="")
    found: Mapped[bool] = mapped_column(Boolean, default=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class FoodEntry(Base):
    __tablename__ = "food_entries"
    __table_args__ = (Index("ix_food_entries_athlete_day", "athlete_id", "day"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # client-generated UUID
    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    meal: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(255))
    barcode: Mapped[str | None] = mapped_column(String(32), nullable=True)
    grams: Mapped[float] = mapped_column(Float)
    kcal: Mapped[float] = mapped_column(Float)
    protein_g: Mapped[float] = mapped_column(Float)
    carbs_g: Mapped[float] = mapped_column(Float)
    fat_g: Mapped[float] = mapped_column(Float)
    sodium_mg: Mapped[float] = mapped_column(Float)
    dairy: Mapped[str] = mapped_column(String(16), default="none")
    category: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class SupplementIntake(Base):
    __tablename__ = "supplement_intakes"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    item_id: Mapped[str] = mapped_column(String(48), primary_key=True)  # e.g. "flaxseed_oil:breakfast"


class EarlyBirdRun(Base):
    __tablename__ = "early_bird_runs"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    woke_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RoutineCheck(Base):
    """A routine item ticked by hand (or the water drunk so far) on one day."""

    __tablename__ = "routine_checks"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    item_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    value: Mapped[float | None] = mapped_column(Float, nullable=True)


class BodyMeasurement(Base):
    """A tape measurement (cm) of one body site on one day."""

    __tablename__ = "body_measurements"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    site: Mapped[str] = mapped_column(String(16), primary_key=True)
    cm: Mapped[float] = mapped_column(Float)


class ExercisePreference(Base):
    """A standing swap: wherever the plan puts `exercise_id`, the athlete does `replacement_id` instead."""

    __tablename__ = "exercise_preferences"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    exercise_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    replacement_id: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WeighIn(Base):
    __tablename__ = "weigh_ins"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    weight_kg: Mapped[float] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(16), default="manual")


# --- Batcomputer (the day's command hub) -------------------------------------------------
# Batcomputer reads Kinetic's data (profile, routine, sessions) and stores only what is its own:
# the week's fixed blocks, the day's variable blocks, "if X, then Y" rules, the focus checklist
# and the night debrief. Ids are client-generated UUIDs, so offline retries are idempotent.


class CommandFixedBlock(Base):
    """A block that repeats every week on the same weekdays (classes, commute, work)."""

    __tablename__ = "command_fixed_blocks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(80))
    weekdays: Mapped[str] = mapped_column(String(13))  # ISO weekdays, comma-separated: "1,3,5" = Mon, Wed, Fri
    start: Mapped[str] = mapped_column(String(5))  # HH:MM local
    end: Mapped[str] = mapped_column(String(5))  # HH:MM local; before start = crosses midnight
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CommandBlock(Base):
    """A variable block of one day (study, a task): planned, then done, partly done or skipped."""

    __tablename__ = "command_blocks"
    __table_args__ = (Index("ix_command_blocks_athlete_day", "athlete_id", "day"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"))
    day: Mapped[date] = mapped_column(Date)
    title: Mapped[str] = mapped_column(String(80))
    kind: Mapped[str] = mapped_column(String(16))
    minutes: Mapped[int] = mapped_column(Integer)
    start: Mapped[str | None] = mapped_column(String(5), nullable=True)  # pinned time; NULL = placed by the app
    position: Mapped[int] = mapped_column(Integer, default=0)  # priority order for placing
    status: Mapped[str] = mapped_column(String(12), default="planned")
    done_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    miss_reason: Mapped[str | None] = mapped_column(String(200), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class CommandRule(Base):
    """An implementation intention: "if <trigger>, then <action>", with how often it was used."""

    __tablename__ = "command_rules"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), index=True)
    trigger: Mapped[str] = mapped_column(String(160))
    action: Mapped[str] = mapped_column(String(200))
    position: Mapped[int] = mapped_column(Integer, default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    uses: Mapped[int] = mapped_column(Integer, default=0)
    last_used_on: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class CommandSettings(Base):
    """Per-athlete Batcomputer settings. A NULL checklist means the default one."""

    __tablename__ = "command_settings"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    checklist: Mapped[str | None] = mapped_column(String(1000), nullable=True)  # JSON list of strings


class CommandDebrief(Base):
    """The night debrief of one day: planned vs. done and tomorrow's three priorities."""

    __tablename__ = "command_debriefs"

    athlete_id: Mapped[str] = mapped_column(ForeignKey("athletes.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    planned_minutes: Mapped[int] = mapped_column(Integer)
    done_minutes: Mapped[int] = mapped_column(Integer)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    priority_1: Mapped[str | None] = mapped_column(String(120), nullable=True)
    priority_2: Mapped[str | None] = mapped_column(String(120), nullable=True)
    priority_3: Mapped[str | None] = mapped_column(String(120), nullable=True)
    closed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


def normalize_url(url: str) -> str:
    """Hosts hand out `postgres://` or `postgresql://` URLs; SQLAlchemy needs the psycopg (v3) driver named."""
    for scheme in ("postgres://", "postgresql://"):
        if url.startswith(scheme):
            return "postgresql+psycopg://" + url[len(scheme):]
    return url


class Database:
    def __init__(self, url: str | None = None) -> None:
        self.url = normalize_url(url or os.environ.get("KNIGHTFALL_DATABASE_URL", DEFAULT_URL))
        kwargs = {"connect_args": {"check_same_thread": False}} if self.url.startswith("sqlite") else {}
        # hide_parameters: a failed statement's bound values (weights, HRV, e-mails) stay out of
        # exception messages, so out of logs and Sentry. pre_ping drops connections a proxy closed.
        self.engine = create_engine(self.url, hide_parameters=True, pool_pre_ping=True, **kwargs)
        self._sessions = sessionmaker(self.engine, expire_on_commit=False)

    def migrate(self) -> None:
        """Upgrade the schema to the latest Alembic revision."""
        from alembic import command
        from alembic.config import Config

        cfg = Config()
        cfg.set_main_option("script_location", str(MIGRATIONS_DIR))
        with self.engine.begin() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")

    def session(self) -> Iterator[Session]:
        with self._sessions() as s:
            yield s

    def new_session(self) -> Session:
        """A session the caller closes (e.g. one that outlives the request, for a streamed body)."""
        return self._sessions()


def insert_new(s: Session, model: type[Base], rows: list[dict]) -> int:
    """INSERT ... ON CONFLICT DO NOTHING on the primary key; returns how many rows were new.

    Atomic in the database, so concurrent retries of the same offline batch cannot race
    a read-then-insert into an IntegrityError.
    """
    if not rows:
        return 0
    dialect = s.get_bind().dialect.name
    insert = {"postgresql": postgresql.insert, "sqlite": sqlite.insert}.get(dialect)
    if insert is None:
        raise NotImplementedError(f"insert_new does not support {dialect}")
    pk = model.__table__.primary_key.columns.values()[-1]
    return len(s.execute(insert(model).on_conflict_do_nothing().returning(pk), rows).all())


def athlete_records(s: Session, athlete_id: str, since: date | None = None) -> list[SetRecord]:
    q = select(SetLog).where(SetLog.athlete_id == athlete_id)
    if since is not None:
        q = q.where(SetLog.performed_on >= since)
    return [row.to_record() for row in s.scalars(q)]

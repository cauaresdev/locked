"""Request/response models."""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timezone
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from .. import command, routine
from ..catalog import EXERCISES
from ..domain import Implement, Modality, OutModel, Tier
from ..nutrition import Category, Dairy, Meal

Sex = Literal["male", "female"]
NutritionGoal = Literal["cut", "maintain", "bulk", "cycle"]  # cycle: carb cycling by training day

MIN_DAY, MAX_DAY = date(2000, 1, 1), date(2100, 12, 31)


def _sane_day(v: date) -> date:
    if not MIN_DAY <= v <= MAX_DAY:
        raise ValueError(f"date must be between {MIN_DAY} and {MAX_DAY}")
    return v


# Any calendar day the API accepts (path, query or body): far-off dates overflow date maths.
Day = Annotated[date, AfterValidator(_sane_day)]

_MIN_TS = datetime.combine(MIN_DAY, time(), timezone.utc)
_MAX_TS = datetime.combine(MAX_DAY, time(), timezone.utc)


def _sane_instant(v: datetime) -> datetime:
    if v.tzinfo is None:
        raise ValueError("timestamp must include a timezone offset")
    if not _MIN_TS <= v <= _MAX_TS:
        raise ValueError(f"timestamp must be between {MIN_DAY} and {MAX_DAY}")
    return v


# A point in time from a device clock: offset required (naive values are ambiguous)
# and kept in the same range as Day, so timezone maths cannot overflow.
Instant = Annotated[datetime, AfterValidator(_sane_instant)]

# Batch uploads are split by the app's outbox; the caps bound the work one request can ask for.
MAX_LOG_BATCH = 500


class InModel(BaseModel):
    """Request body: NaN and ±Infinity are rejected (they pass ge/le-free fields and break JSON out)."""

    model_config = ConfigDict(allow_inf_nan=False)


class Credentials(InModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=256)


class PasswordIn(InModel):
    password: str = Field(min_length=1, max_length=256)


class AuthOut(OutModel):
    token: str
    user_id: str
    athlete_id: str | None


class TierOut(OutModel):
    tier: Tier
    name: str
    description: str
    protocol_id: str
    cycle_structure: str
    cycle_length: int
    sessions_per_cycle: int
    target_minutes: int
    requires_waiver: bool
    max_recommended_weeks: int | None


class ProfileFields(InModel):
    body_fat_pct: float | None = Field(default=None, ge=3, le=60)
    height_cm: float | None = Field(default=None, ge=120, le=230)
    birth_year: int | None = Field(default=None, ge=1920, le=2015)
    sex: Sex | None = None
    hr_max_override: int | None = Field(default=None, ge=120, le=230)
    timezone: str | None = Field(default=None, max_length=64)
    early_bird_enabled: bool | None = None
    wake_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    equipment: list[Implement] | None = None  # implements available; None/omitted = full gym
    sleep_target_hours: float | None = Field(default=None, ge=6, le=10)
    steps_target: int | None = Field(default=None, ge=2000, le=30000)
    training_time: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")  # null clears it
    nutrition_goal: NutritionGoal | None = None
    routine_items: list[str] | None = None  # optional routine items switched on; None/omitted = keep

    @field_validator("routine_items")
    @classmethod
    def _known_items(cls, v: list[str] | None) -> list[str] | None:
        if v is not None and (unknown := set(v) - set(routine.OPTIONAL_IDS)):
            raise ValueError(f"unknown routine items: {sorted(unknown)}")
        return v

    @field_validator("timezone")
    @classmethod
    def _valid_tz(cls, v: str | None) -> str | None:
        if v is None:
            return v
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(v)
        except (ZoneInfoNotFoundError, ValueError) as e:
            raise ValueError(f"unknown timezone {v!r}") from e
        return v


class AthleteCreate(ProfileFields):
    name: str = Field(min_length=1, max_length=120)
    tier: Tier
    bodyweight_kg: float = Field(ge=30, le=250)
    cycle_start: Day | None = None
    accept_brawler_waiver: bool = False
    # LGPD: heart rate, HRV and sleep are sensitive health data.
    accept_health_data: bool = False


class AthleteUpdate(ProfileFields):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    tier: Tier | None = None
    bodyweight_kg: float | None = Field(default=None, ge=30, le=250)
    accept_brawler_waiver: bool = False


class AthleteOut(OutModel):
    id: str
    name: str
    tier: Tier
    cycle_start: date
    bodyweight_kg: float
    body_fat_pct: float | None
    height_cm: float | None
    birth_year: int | None
    sex: Sex | None
    hr_max_override: int | None
    hr_max: int | None
    timezone: str
    early_bird_enabled: bool
    wake_time: str
    waiver_accepted_at: datetime | None
    equipment: list[Implement]
    health_consent_at: datetime | None
    sleep_target_hours: float
    steps_target: int
    training_time: str | None
    nutrition_goal: NutritionGoal
    routine_items: list[str]  # every item shown, required ones included
    cycle_length: int
    cycle_structure: str


class ReadinessIn(InModel):
    """Partial update: only fields that are sent are written (health sync + manual soreness merge)."""

    day: Day
    hrv_ms: float | None = Field(default=None, gt=0, le=300)
    hrv_method: Literal["rmssd", "sdnn"] | None = None
    resting_hr: float | None = Field(default=None, ge=25, le=150)
    sleep_hours: float | None = Field(default=None, ge=0, le=16)
    soreness: int | None = Field(default=None, ge=1, le=5)
    source: Literal["manual", "healthkit", "health_connect"] = "manual"


class SetLogIn(InModel):
    id: uuid.UUID
    performed_on: Day
    exercise_id: str
    set_index: int = Field(ge=0, le=200)
    reps: int | None = Field(default=None, ge=0, le=1000)
    load_kg: float | None = Field(default=None, ge=0, le=1000)
    duration_seconds: int | None = Field(default=None, ge=0, le=86_400)
    distance_m: float | None = Field(default=None, ge=0, le=100_000)
    rpe: float | None = Field(default=None, ge=1, le=10)
    modality: Modality | None = None  # the prescription's modality; only straight sets estimate the 1RM
    performed_at: Instant | None = None  # when the set ended, device clock (dates the strength block)

    @model_validator(mode="after")
    def _known_exercise(self) -> SetLogIn:
        if self.exercise_id not in EXERCISES:
            raise ValueError(f"unknown exercise_id {self.exercise_id!r}")
        return self


class MissedOut(OutModel):
    day: date
    missed: list[date]


class ExercisePreferenceIn(InModel):
    replacement_id: str

    @model_validator(mode="after")
    def _known_exercise(self) -> ExercisePreferenceIn:
        if self.replacement_id not in EXERCISES:
            raise ValueError(f"unknown exercise_id {self.replacement_id!r}")
        return self


class ExercisePreferenceOut(OutModel):
    exercise_id: str
    name: str
    replacement_id: str
    replacement_name: str


class CycleShiftIn(InModel):
    days: int = Field(ge=1, le=7)


class SyncResult(BaseModel):
    accepted: int
    duplicates: int


class ArmorLoadOut(OutModel):
    total_kg_m: float
    by_kind: dict[str, float]
    current_cycle_kg_m: float
    previous_cycle_kg_m: float


class StrengthOut(OutModel):
    exercise_id: str
    name: str
    e1rm_kg: float
    history: list[tuple[date, float]]


# --- body weight / progress ------------------------------------------------------


class WeighInIn(InModel):
    day: Day
    weight_kg: float = Field(ge=30, le=250)
    source: Literal["manual", "healthkit", "health_connect"] = "manual"


class WeightPointOut(OutModel):
    day: date
    weight_kg: float
    trend_kg: float  # mean of the readings in the 7 days ending that day


class WeightOut(OutModel):
    entries: list[WeightPointOut]
    trend_kg: float | None
    profile_weight_kg: float  # what every target is computed from (follows the trend)


class ReadinessDayOut(OutModel):
    day: date
    score: int | None
    level: Literal["green", "amber", "red"] | None
    hrv_ms: float | None
    hrv_method: str
    resting_hr: float | None
    sleep_hours: float | None
    soreness: int | None


class ArmorCycleOut(OutModel):
    cycle_index: int
    start: date
    kg_m: float


class DietDayOut(OutModel):
    day: date
    kcal: float
    kcal_target: float
    protein_g: float
    protein_target_g: float


class AttendanceDayOut(OutModel):
    day: date
    planned: bool
    trained: bool


class MuscleVolumeOut(OutModel):
    muscle: str
    label: str
    sets: int  # hard sets in the 7 days ending today
    previous_sets: int  # the 7 days before those
    target_min: int
    target_max: int


class ProgressOut(OutModel):
    days: int
    strength: list[StrengthOut]
    muscle_volume: list[MuscleVolumeOut]
    weight: WeightOut
    readiness: list[ReadinessDayOut]
    armor_cycles: list[ArmorCycleOut]
    diet: list[DietDayOut]
    attendance: list[AttendanceDayOut]


# --- nutrition ---------------------------------------------------------------


class MacrosOut(OutModel):
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float


class TotalsOut(MacrosOut):
    sodium_mg: float


class StapleOut(OutModel):
    id: str
    name: str
    category: Category
    kcal: float
    protein: float
    carbs: float
    fat: float
    sodium_mg: float
    default_g: float
    dairy: Dairy


class MealPlanOut(OutModel):
    meal: Meal
    target: MacrosOut
    carb_curfew: bool
    suggestions: list[StapleOut]
    consumed: TotalsOut


class AlertOut(OutModel):
    level: Literal["red", "amber", "info"]
    code: str
    message: str
    meal: Meal | None
    entry_id: str | None


class SupplementOut(OutModel):
    item_id: str
    label: str
    meal: Meal
    taken: bool


class FoodEntryIn(InModel):
    id: uuid.UUID
    day: Day
    meal: Meal
    name: str = Field(min_length=1, max_length=255)
    grams: float = Field(gt=0, le=3000)
    staple_id: str | None = None  # nutrients from the staple table
    barcode: str | None = Field(default=None, max_length=32)  # nutrients from the product cache
    # manual entry: nutrients for the given grams
    kcal: float | None = Field(default=None, ge=0, le=20_000)
    protein_g: float | None = Field(default=None, ge=0, le=3000)
    carbs_g: float | None = Field(default=None, ge=0, le=3000)
    fat_g: float | None = Field(default=None, ge=0, le=3000)
    sodium_mg: float | None = Field(default=None, ge=0, le=100_000)
    dairy: Dairy = Dairy.NONE
    category: Category | None = None


class FoodEntryOut(OutModel):
    id: str
    day: date
    meal: Meal
    name: str
    barcode: str | None
    grams: float
    kcal: float
    protein_g: float
    carbs_g: float
    fat_g: float
    sodium_mg: float
    dairy: Dairy
    category: Category | None


class NutritionDayOut(OutModel):
    day: date
    is_training_day: bool
    goal: NutritionGoal
    day_kind: Literal["high", "medium", "rest"] | None  # carb cycling only: the day's carb band
    lbm_kg: float
    lbm_source: Literal["body_fat", "boer", "assumed"]
    kcal_floor: float
    kcal_ceiling: float
    session_kcal: float
    session_kcal_source: Literal["telemetry", "estimate", "none"]
    target: MacrosOut
    sodium_min_mg: int
    sodium_max_mg: int
    consumed: TotalsOut
    meals: list[MealPlanOut]
    alerts: list[AlertOut]
    supplements: list[SupplementOut]
    entries: list[FoodEntryOut]


class SupplementIn(InModel):
    item_id: str
    taken: bool


class ProductOut(OutModel):
    barcode: str
    found: bool
    name: str
    brand: str | None
    kcal_100g: float | None
    protein_100g: float | None
    carbs_100g: float | None
    fat_100g: float | None
    sodium_mg_100g: float | None
    serving_g: float | None
    dairy: Dairy
    dairy_evidence: str
    alerts: list[AlertOut]


# --- telemetry / early bird ----------------------------------------------------


class SampleIn(InModel):
    ts: Instant
    kind: Literal["hr", "power", "cadence"]
    value: float = Field(ge=0, le=3000)


class TelemetrySummaryOut(OutModel):
    day: date
    hr_samples: int
    avg_hr: float | None
    max_hr: float | None
    hr_max: int | None
    minutes_by_zone: dict[int, float]
    kcal: float | None
    avg_power_w: float | None
    max_power_w: float | None


class WakeIn(InModel):
    woke_at: Instant


class EarlyBirdOut(OutModel):
    day: date
    enabled: bool
    wake_time: str
    status: Literal["not_started", "in_window", "complete", "missed", "no_hr_max"]
    woke_at: datetime | None
    window_ends_at: datetime | None
    minutes_in_zone: float
    required_minutes: int
    zone_bpm: tuple[int, int] | None
    avg_hr: float | None
    streak: int


# --- Batfleck routine ----------------------------------------------------------


class RoutineItemOut(OutModel):
    id: str
    section: Literal["morning", "day", "night"]
    kind: Literal["check", "water", "steps"]
    title: str
    detail: str | None
    done: bool
    auto: bool  # ticked by the app's own data (sleep, Early Bird, logged sets, supplements, steps)
    value: float | None  # water: ml so far; steps: count so far (from the health store)
    target: float | None  # water: ml for the day; steps: the athlete's target


class RoutineDayOut(OutModel):
    day: date
    done: int
    total: int
    complete: bool


class RoutineOptionOut(OutModel):
    id: str
    title: str
    enabled: bool


class RoutineOut(OutModel):
    day: date
    wake_time: str
    bedtime: str
    screens_off: str
    sleep_target_hours: float
    water_target_ml: int
    items: list[RoutineItemOut]
    done: int
    total: int
    complete: bool
    streak: int
    best_streak: int
    week: list[RoutineDayOut]  # the 7 days ending on `day`, oldest first
    options: list[RoutineOptionOut]


class RoutineCheckIn(InModel):
    done: bool | None = None
    value: float | None = Field(default=None, ge=0, le=100_000)  # water in ml (route caps it), steps

    @model_validator(mode="after")
    def _one(self) -> RoutineCheckIn:
        if self.done is None and self.value is None:
            raise ValueError("send done or value")
        return self


# --- body measurements ------------------------------------------------------------

MEASUREMENT_SITES = {
    "neck": "Pescoço",
    "shoulders": "Ombros",
    "chest": "Peito",
    "arm": "Braço (contraído)",
    "waist": "Cintura (umbigo)",
    "hips": "Quadril",
    "thigh": "Coxa",
    "calf": "Panturrilha",
}


class MeasurementsIn(InModel):
    day: Day
    # cm per site; null removes that day's value
    values: dict[str, Annotated[float, Field(ge=10, le=250)] | None] = Field(min_length=1, max_length=8)

    @field_validator("values")
    @classmethod
    def _known_sites(cls, v: dict) -> dict:
        if unknown := set(v) - set(MEASUREMENT_SITES):
            raise ValueError(f"unknown sites: {sorted(unknown)}")
        return v


class MeasurementSiteOut(OutModel):
    site: str
    label: str
    latest_cm: float | None
    latest_day: date | None
    change_cm: float | None  # latest minus the first reading in the window
    history: list[tuple[date, float]]


class MeasurementsOut(OutModel):
    sites: list[MeasurementSiteOut]


# --- Batcomputer (command hub) -----------------------------------------------------

HHMM_PATTERN = r"^([01]\d|2[0-3]):[0-5]\d$"
HHMM = Annotated[str, Field(pattern=HHMM_PATTERN)]
CommandText = Annotated[str, Field(min_length=1, max_length=80)]


class FixedBlockIn(InModel):
    id: uuid.UUID
    title: CommandText
    weekdays: list[Annotated[int, Field(ge=1, le=7)]] = Field(min_length=1, max_length=7)  # ISO: 1 = Monday
    start: HHMM
    end: HHMM

    @model_validator(mode="after")
    def _not_empty(self) -> FixedBlockIn:
        if self.start == self.end:
            raise ValueError("start and end must differ")
        return self


class FixedBlockOut(OutModel):
    id: str
    title: str
    weekdays: list[int]
    start: str
    end: str


class CommandBlockIn(InModel):
    day: Day
    title: CommandText
    kind: command.BlockKind
    minutes: int = Field(ge=5, le=600)
    start: HHMM | None = None  # pinned; null = the app places it
    position: int = Field(default=0, ge=0, le=1000)
    status: command.BlockStatus = "planned"
    done_minutes: int | None = Field(default=None, ge=0, le=600)
    miss_reason: str | None = Field(default=None, max_length=200)
    started_at: Instant | None = None
    finished_at: Instant | None = None

    @model_validator(mode="after")
    def _consistent(self) -> CommandBlockIn:
        if self.status == "partial" and self.done_minutes is None:
            raise ValueError("a partial block needs done_minutes")
        if self.status == "planned" and (self.done_minutes is not None or self.miss_reason):
            raise ValueError("a planned block has no done_minutes or miss_reason yet")
        return self


class CommandBlockOut(OutModel):
    id: str
    day: date
    title: str
    kind: command.BlockKind
    minutes: int
    start: str | None
    position: int
    status: command.BlockStatus
    done_minutes: int | None
    miss_reason: str | None
    started_at: datetime | None
    finished_at: datetime | None


class RuleIn(InModel):
    id: uuid.UUID
    trigger: str = Field(min_length=1, max_length=160)
    action: str = Field(min_length=1, max_length=200)
    active: bool = True


class RuleOut(OutModel):
    id: str
    trigger: str
    action: str
    active: bool
    uses: int
    last_used_on: date | None


class RuleUseIn(InModel):
    day: Day


class ChecklistIn(InModel):
    items: list[Annotated[str, Field(min_length=1, max_length=80)]] = Field(max_length=command.MAX_CHECKLIST)


class DebriefIn(InModel):
    note: str | None = Field(default=None, max_length=500)
    priorities: list[Annotated[str, Field(min_length=1, max_length=120)]] = Field(default=[], max_length=3)


class DebriefOut(OutModel):
    day: date
    planned_minutes: int
    done_minutes: int
    completion: float | None
    note: str | None
    priorities: list[str]
    closed_at: datetime


class CommandDayOut(OutModel):
    day: date
    fixed: list[FixedBlockOut]  # this weekday's fixed blocks
    blocks: list[CommandBlockOut]
    rules: list[RuleOut]  # active ones, in order
    checklist: list[str]
    priorities: list[str]  # locked in the previous night's debrief
    planned_minutes: int
    done_minutes: int
    debrief: DebriefOut | None


class CommandHistoryDayOut(OutModel):
    day: date
    planned_minutes: int
    done_minutes: int
    completion: float | None
    blocks: int
    missed: int  # skipped or partial
    closed: bool  # a debrief was written


class MissReasonOut(OutModel):
    reason: str
    count: int


class CommandHistoryOut(OutModel):
    days: list[CommandHistoryDayOut]
    reasons: list[MissReasonOut]  # most frequent first

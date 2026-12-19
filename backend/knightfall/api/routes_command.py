"""Batcomputer: the day's command hub (fixed blocks, the day's blocks, rules, checklist, debrief)."""

from __future__ import annotations

import json
from collections import Counter
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import delete, select

from .. import command
from ..db import Athlete, CommandBlock, CommandDebrief, CommandFixedBlock, CommandRule, CommandSettings, utcnow
from .deps import AthleteDep, Db
from .schemas import (
    ChecklistIn,
    CommandBlockIn,
    CommandBlockOut,
    CommandDayOut,
    CommandHistoryDayOut,
    CommandHistoryOut,
    Day,
    DebriefIn,
    DebriefOut,
    FixedBlockIn,
    FixedBlockOut,
    MissReasonOut,
    RuleIn,
    RuleOut,
    RuleUseIn,
)
from .services import local_today

router = APIRouter(tags=["command"])


def _fixed_out(b: CommandFixedBlock) -> FixedBlockOut:
    return FixedBlockOut(id=b.id, title=b.title, weekdays=command.parse_weekdays(b.weekdays), start=b.start, end=b.end)


def _block_out(b: CommandBlock) -> CommandBlockOut:
    return CommandBlockOut(id=b.id, day=b.day, title=b.title, kind=b.kind, minutes=b.minutes, start=b.start,
                           position=b.position, status=b.status, done_minutes=b.done_minutes,
                           miss_reason=b.miss_reason, started_at=b.started_at, finished_at=b.finished_at)


def _rule_out(r: CommandRule) -> RuleOut:
    return RuleOut(id=r.id, trigger=r.trigger, action=r.action, active=r.active, uses=r.uses,
                   last_used_on=r.last_used_on)


def _debrief_out(d: CommandDebrief) -> DebriefOut:
    return DebriefOut(day=d.day, planned_minutes=d.planned_minutes, done_minutes=d.done_minutes,
                      completion=command.completion(d.planned_minutes, d.done_minutes), note=d.note,
                      priorities=[p for p in (d.priority_1, d.priority_2, d.priority_3) if p],
                      closed_at=d.closed_at)


def _blocks(s: Db, a: Athlete, day: date) -> list[CommandBlock]:
    return list(s.scalars(select(CommandBlock).where(CommandBlock.athlete_id == a.id, CommandBlock.day == day)
                          .order_by(CommandBlock.position, CommandBlock.title)))


def _tally(blocks: list[CommandBlock]) -> tuple[int, int]:
    return command.tally([command.BlockTally(b.status, b.minutes, b.done_minutes) for b in blocks])


def _check_window(a: Athlete, day: date) -> None:
    today = local_today(a)
    if day > today + timedelta(days=command.EDITABLE_DAYS):
        raise HTTPException(422, f"blocks can be planned up to {command.EDITABLE_DAYS} days ahead")
    if day < today - timedelta(days=command.EDITABLE_DAYS):
        raise HTTPException(422, f"only the last {command.EDITABLE_DAYS} days can be edited")


def _owned_elsewhere(s: Db, model, ids: list[str], athlete_id: str) -> bool:
    if not ids:
        return False
    return s.scalar(select(model.id).where(model.id.in_(ids), model.athlete_id != athlete_id).limit(1)) is not None


# --- the day -----------------------------------------------------------------------


@router.get("/athletes/{athlete_id}/command/{day}", response_model=CommandDayOut)
def get_day(day: Day, a: AthleteDep, s: Db) -> CommandDayOut:
    """Everything Batcomputer stores for one day. Kinetic's own data (wake, training, routine) is read
    from its routes; the app puts the two together."""
    weekday = day.isoweekday()
    fixed = [b for b in s.scalars(select(CommandFixedBlock).where(CommandFixedBlock.athlete_id == a.id)
                                  .order_by(CommandFixedBlock.start))
             if weekday in command.parse_weekdays(b.weekdays)]
    blocks = _blocks(s, a, day)
    rules = s.scalars(select(CommandRule).where(CommandRule.athlete_id == a.id, CommandRule.active.is_(True))
                      .order_by(CommandRule.position))
    settings = s.get(CommandSettings, a.id)
    yesterday = s.get(CommandDebrief, (a.id, day - timedelta(days=1)))
    debrief = s.get(CommandDebrief, (a.id, day))
    planned, done = _tally(blocks)
    return CommandDayOut(
        day=day,
        fixed=[_fixed_out(b) for b in fixed],
        blocks=[_block_out(b) for b in blocks],
        rules=[_rule_out(r) for r in rules],
        checklist=command.checklist_of(settings.checklist if settings else None),
        priorities=_debrief_out(yesterday).priorities if yesterday else [],
        planned_minutes=planned,
        done_minutes=done,
        debrief=_debrief_out(debrief) if debrief else None,
    )


@router.put("/athletes/{athlete_id}/command/blocks/{block_id}", response_model=CommandBlockOut)
def put_block(block_id: str, body: CommandBlockIn, a: AthleteDep, s: Db) -> CommandBlockOut:
    """Create or replace a block (the id comes from the app, so a retried request lands on the same row)."""
    _check_window(a, body.day)
    row = s.get(CommandBlock, block_id)
    if row is not None and row.athlete_id != a.id:
        raise HTTPException(422, "block id belongs to another athlete")
    if row is None:
        count = len(_blocks(s, a, body.day))
        if count >= command.MAX_BLOCKS_PER_DAY:
            raise HTTPException(422, f"at most {command.MAX_BLOCKS_PER_DAY} blocks a day")
        row = CommandBlock(id=block_id, athlete_id=a.id)
        s.add(row)
    for field, value in body.model_dump().items():
        setattr(row, field, value)
    s.commit()
    return _block_out(row)


@router.delete("/athletes/{athlete_id}/command/blocks/{block_id}", status_code=204)
def delete_block(block_id: str, a: AthleteDep, s: Db) -> Response:
    """Idempotent: deleting a block that is already gone is fine (an offline retry)."""
    s.execute(delete(CommandBlock).where(CommandBlock.id == block_id, CommandBlock.athlete_id == a.id))
    s.commit()
    return Response(status_code=204)


# --- fixed weekly blocks --------------------------------------------------------------


@router.get("/athletes/{athlete_id}/command-fixed-blocks", response_model=list[FixedBlockOut])
def get_fixed(a: AthleteDep, s: Db) -> list[FixedBlockOut]:
    rows = s.scalars(select(CommandFixedBlock).where(CommandFixedBlock.athlete_id == a.id)
                     .order_by(CommandFixedBlock.start))
    return [_fixed_out(b) for b in rows]


@router.put("/athletes/{athlete_id}/command-fixed-blocks", response_model=list[FixedBlockOut])
def put_fixed(body: list[FixedBlockIn], a: AthleteDep, s: Db) -> list[FixedBlockOut]:
    """Replaces the whole list (it is short and edited as one screen)."""
    if len(body) > command.MAX_FIXED_BLOCKS:
        raise HTTPException(422, f"at most {command.MAX_FIXED_BLOCKS} fixed blocks")
    ids = [str(b.id) for b in body]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "duplicate fixed block ids")
    if _owned_elsewhere(s, CommandFixedBlock, ids, a.id):
        raise HTTPException(422, "fixed block id belongs to another athlete")
    s.execute(delete(CommandFixedBlock).where(CommandFixedBlock.athlete_id == a.id))
    s.flush()
    for b in body:
        s.add(CommandFixedBlock(id=str(b.id), athlete_id=a.id, title=b.title,
                                weekdays=command.format_weekdays(b.weekdays), start=b.start, end=b.end))
    s.commit()
    return get_fixed(a, s)


# --- rules and checklist --------------------------------------------------------------


@router.get("/athletes/{athlete_id}/command-rules", response_model=list[RuleOut])
def get_rules(a: AthleteDep, s: Db) -> list[RuleOut]:
    rows = s.scalars(select(CommandRule).where(CommandRule.athlete_id == a.id).order_by(CommandRule.position))
    return [_rule_out(r) for r in rows]


@router.put("/athletes/{athlete_id}/command-rules", response_model=list[RuleOut])
def put_rules(body: list[RuleIn], a: AthleteDep, s: Db) -> list[RuleOut]:
    """Replaces the list in this order. Rules that stay keep how often they were used."""
    if len(body) > command.MAX_RULES:
        raise HTTPException(422, f"at most {command.MAX_RULES} rules")
    ids = [str(r.id) for r in body]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "duplicate rule ids")
    if _owned_elsewhere(s, CommandRule, ids, a.id):
        raise HTTPException(422, "rule id belongs to another athlete")
    existing = {r.id: r for r in s.scalars(select(CommandRule).where(CommandRule.athlete_id == a.id))}
    for rid, row in existing.items():
        if rid not in ids:
            s.delete(row)
    for i, r in enumerate(body):
        row = existing.get(str(r.id))
        if row is None:
            row = CommandRule(id=str(r.id), athlete_id=a.id, uses=0)
            s.add(row)
        row.trigger, row.action, row.active, row.position = r.trigger, r.action, r.active, i
    s.commit()
    return get_rules(a, s)


@router.post("/athletes/{athlete_id}/command-rules/{rule_id}/use", response_model=RuleOut)
def use_rule(rule_id: str, body: RuleUseIn, a: AthleteDep, s: Db) -> RuleOut:
    """The rule's trigger happened and the athlete followed it: counted for the debrief."""
    row = s.get(CommandRule, rule_id)
    if row is None or row.athlete_id != a.id:
        raise HTTPException(404, "rule not found")
    row.uses += 1
    row.last_used_on = max(row.last_used_on or body.day, body.day)
    s.commit()
    return _rule_out(row)


@router.put("/athletes/{athlete_id}/command-checklist", response_model=list[str])
def put_checklist(body: ChecklistIn, a: AthleteDep, s: Db) -> list[str]:
    """An empty list is kept as empty (no checklist before a block); it does not bring the default back."""
    row = s.get(CommandSettings, a.id)
    if row is None:
        row = CommandSettings(athlete_id=a.id)
        s.add(row)
    row.checklist = json.dumps(body.items, ensure_ascii=False)
    s.commit()
    return command.checklist_of(row.checklist)


# --- debrief and history -------------------------------------------------------------


@router.put("/athletes/{athlete_id}/command/{day}/debrief", response_model=DebriefOut)
def put_debrief(day: Day, body: DebriefIn, a: AthleteDep, s: Db) -> DebriefOut:
    """Closes the day: the planned and executed minutes are taken from the blocks as they stand now,
    and the priorities become the next day's briefing. Writing it again replaces it."""
    _check_window(a, day)
    planned, done = _tally(_blocks(s, a, day))
    row = s.get(CommandDebrief, (a.id, day))
    if row is None:
        row = CommandDebrief(athlete_id=a.id, day=day)
        s.add(row)
    p = body.priorities + [None] * (3 - len(body.priorities))
    row.planned_minutes, row.done_minutes, row.note = planned, done, body.note
    row.priority_1, row.priority_2, row.priority_3 = p[0], p[1], p[2]
    row.closed_at = utcnow()
    s.commit()
    return _debrief_out(row)


@router.get("/athletes/{athlete_id}/command-history", response_model=CommandHistoryOut)
def get_history(a: AthleteDep, s: Db, until: Day, days: int = Query(default=14, ge=1, le=command.HISTORY_DAYS_MAX)
                ) -> CommandHistoryOut:
    """Planned vs. executed per day (oldest first) and the most common reasons for missed blocks."""
    first = until - timedelta(days=days - 1)
    rows = list(s.scalars(select(CommandBlock).where(CommandBlock.athlete_id == a.id, CommandBlock.day >= first,
                                                     CommandBlock.day <= until)))
    closed = set(s.scalars(select(CommandDebrief.day).where(CommandDebrief.athlete_id == a.id,
                                                            CommandDebrief.day >= first, CommandDebrief.day <= until)))
    by_day: dict[date, list[CommandBlock]] = {}
    for b in rows:
        by_day.setdefault(b.day, []).append(b)
    out: list[CommandHistoryDayOut] = []
    for i in range(days):
        d = first + timedelta(days=i)
        bs = by_day.get(d, [])
        planned, done = _tally(bs)
        out.append(CommandHistoryDayOut(day=d, planned_minutes=planned, done_minutes=done,
                                        completion=command.completion(planned, done), blocks=len(bs),
                                        missed=sum(b.status in ("skipped", "partial") for b in bs),
                                        closed=d in closed))
    reasons = Counter(b.miss_reason.strip() for b in rows if b.miss_reason and b.miss_reason.strip())
    return CommandHistoryOut(days=out, reasons=[MissReasonOut(reason=r, count=n) for r, n in reasons.most_common(5)])

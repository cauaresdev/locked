"""Batcomputer: the day's command hub.

Batcomputer plans the day on top of what Kinetic already knows (wake, training, screens off, sleep)
and keeps only what is its own: fixed weekly blocks, the day's variable blocks, "if X, then Y" rules,
the focus checklist and the night debrief. Placing blocks into the free windows is done by the app
(it must work offline); the server stores, validates and sums.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Literal

BlockKind = Literal["study", "work", "task", "training", "rest", "other"]
BlockStatus = Literal["planned", "done", "partial", "skipped"]

BLOCK_KINDS: tuple[str, ...] = ("study", "work", "task", "training", "rest", "other")
BLOCK_STATUSES: tuple[str, ...] = ("planned", "done", "partial", "skipped")

DEFAULT_CHECKLIST: tuple[str, ...] = ("Celular fora de alcance", "Notificações bloqueadas", "Água na mesa")

MAX_FIXED_BLOCKS = 30
MAX_RULES = 30
MAX_CHECKLIST = 8
MAX_BLOCKS_PER_DAY = 24
EDITABLE_DAYS = 7  # a block can be planned up to a week ahead and fixed up to a week back
HISTORY_DAYS_MAX = 90


def parse_weekdays(raw: str) -> list[int]:
    return sorted({int(x) for x in raw.split(",") if x})


def format_weekdays(days: list[int]) -> str:
    return ",".join(str(d) for d in sorted(set(days)))


def checklist_of(raw: str | None) -> list[str]:
    """The stored checklist, or the default one when the athlete never changed it."""
    if raw is None:
        return list(DEFAULT_CHECKLIST)
    try:
        items = json.loads(raw)
    except ValueError:
        return list(DEFAULT_CHECKLIST)
    return [str(i) for i in items][:MAX_CHECKLIST] if isinstance(items, list) else list(DEFAULT_CHECKLIST)


@dataclass(frozen=True)
class BlockTally:
    status: str
    minutes: int
    done_minutes: int | None


def credited_minutes(b: BlockTally) -> int:
    """Minutes a block counts as executed: all when done, what was logged when partial, none otherwise."""
    if b.status == "done":
        return b.done_minutes if b.done_minutes is not None else b.minutes
    if b.status == "partial":
        return min(b.done_minutes or 0, b.minutes)
    return 0


def tally(blocks: list[BlockTally]) -> tuple[int, int]:
    """(planned minutes, executed minutes) of a day."""
    return sum(b.minutes for b in blocks), sum(credited_minutes(b) for b in blocks)


def completion(planned: int, done: int) -> float | None:
    """Executed over planned, capped at 1; None when nothing was planned."""
    return min(1.0, done / planned) if planned > 0 else None

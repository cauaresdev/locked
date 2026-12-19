// Time-blocking: the fixed frame of the day (from Kinetic and the weekly fixed blocks) goes in first,
// and the day's variable blocks are fitted into the free windows that are left, in priority order.
// A block that does not fit is not in today's plan. Pure functions: the app plans offline too.

import type { CommandBlock } from '../api/types';
import { hhmm, minutesOf, type FixedBlock as FrameBlock } from './day';

export type Interval = { start: number; end: number }; // minutes counted from waking (0 = wake)

export type TimelineItem =
  | { type: 'frame'; id: string; title: string; start: number; end: number | null; note?: string; frameId: FrameBlock['id'] }
  | { type: 'fixed'; id: string; title: string; start: number; end: number }
  | { type: 'block'; id: string; title: string; start: number; end: number; block: CommandBlock };

export type Unplaced = { block: CommandBlock; reason: string };

export type DayPlan = {
  wake: number; // minutes since midnight, the origin of every offset
  dayEnd: number; // screens off, as an offset from waking: nothing is planned after it
  timeline: TimelineItem[]; // in clock order
  unplaced: Unplaced[];
  free: Interval[]; // what is still free after placing everything
  freeMinutes: number;
};

export type WeeklyFixed = { id: string; title: string; start: string; end: string };

/** Offset from waking of a clock time; a time "before" waking belongs to the night after. */
export function offsetOf(clock: string, wake: number): number {
  return (minutesOf(clock) - wake + 1440) % 1440;
}

/** Clock time of an offset from waking. */
export function clockOf(offset: number, wake: number): string {
  return hhmm(wake + offset);
}

/** The free parts of `span` once `busy` is taken out. */
export function subtract(span: Interval, busy: Interval[]): Interval[] {
  const sorted = busy.filter((b) => b.end > span.start && b.start < span.end).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  let cursor = span.start;
  for (const b of sorted) {
    if (b.start > cursor) out.push({ start: cursor, end: Math.min(b.start, span.end) });
    cursor = Math.max(cursor, b.end);
    if (cursor >= span.end) break;
  }
  if (cursor < span.end) out.push({ start: cursor, end: span.end });
  return out;
}

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}` : `${m} min`);

export function planDay(input: {
  frame: FrameBlock[]; // from dayFrame (Kinetic)
  wakeTime: string;
  screensOff: string;
  fixed: WeeklyFixed[]; // this weekday's fixed blocks
  blocks: CommandBlock[]; // the day's variable blocks
}): DayPlan {
  const wake = minutesOf(input.wakeTime);
  const dayEnd = offsetOf(input.screensOff, wake) || 1440;
  const timeline: TimelineItem[] = [];
  const busy: Interval[] = [];

  for (const f of input.frame) {
    const start = offsetOf(f.start, wake);
    // Sleep ends at the next wake; the frame's moments (wake, screens off) take no time.
    const end = f.id === 'sleep' ? 1440 : f.end ? start + ((minutesOf(f.end) - minutesOf(f.start) + 1440) % 1440) : null;
    timeline.push({ type: 'frame', id: `frame-${f.id}`, frameId: f.id, title: f.title, start, end, note: f.note });
    if (end != null && f.id !== 'sleep') busy.push({ start, end });
  }
  for (const f of input.fixed) {
    const start = offsetOf(f.start, wake);
    const end = start + ((minutesOf(f.end) - minutesOf(f.start) + 1440) % 1440);
    timeline.push({ type: 'fixed', id: f.id, title: f.title, start, end });
    busy.push({ start, end });
  }

  const span: Interval = { start: 0, end: dayEnd };
  const unplaced: Unplaced[] = [];
  const ordered = [...input.blocks].sort((a, b) => a.position - b.position);

  // Pinned blocks first: they claim their time or report why they cannot.
  for (const b of ordered.filter((x) => x.start)) {
    const start = offsetOf(b.start as string, wake);
    const slot = { start, end: start + b.minutes };
    if (slot.end > dayEnd) {
      unplaced.push({ block: b, reason: `Passa das ${input.screensOff}, a hora de desligar as telas` });
    } else if (busy.some((x) => overlaps(x, slot))) {
      unplaced.push({ block: b, reason: `Às ${b.start} já há outro bloco` });
    } else {
      timeline.push({ type: 'block', id: b.id, title: b.title, start: slot.start, end: slot.end, block: b });
      busy.push(slot);
    }
  }
  // Then the rest, in priority order, each in the earliest window it fits whole.
  for (const b of ordered.filter((x) => !x.start)) {
    const windows = subtract(span, busy);
    const fit = windows.find((w) => w.end - w.start >= b.minutes);
    if (!fit) {
      const longest = Math.max(0, ...windows.map((w) => w.end - w.start));
      unplaced.push({ block: b, reason: longest > 0
        ? `Não cabe: a maior janela livre tem ${fmtMin(longest)}`
        : 'Não cabe: o dia já está cheio' });
      continue;
    }
    const slot = { start: fit.start, end: fit.start + b.minutes };
    timeline.push({ type: 'block', id: b.id, title: b.title, start: slot.start, end: slot.end, block: b });
    busy.push(slot);
  }

  timeline.sort((a, b) => a.start - b.start || (a.type === 'frame' ? -1 : 1));
  const free = subtract(span, busy);
  return { wake, dayEnd, timeline, unplaced, free, freeMinutes: free.reduce((n, w) => n + w.end - w.start, 0) };
}

/** Whether a new block of `minutes` would fit today, and the longest free window otherwise. */
export function fits(plan: DayPlan, minutes: number): { ok: boolean; longest: number } {
  const longest = Math.max(0, ...plan.free.map((w) => w.end - w.start));
  return { ok: longest >= minutes, longest };
}

/** The block running at `now` (offset from waking), or the next one still planned. */
export function currentOrNext(plan: DayPlan, now: number): { item: Extract<TimelineItem, { type: 'block' }>; running: boolean } | null {
  const blocks = plan.timeline.filter((t): t is Extract<TimelineItem, { type: 'block' }> =>
    t.type === 'block' && t.block.status === 'planned');
  const running = blocks.find((b) => b.start <= now && now < b.end);
  if (running) return { item: running, running: true };
  const next = blocks.find((b) => b.start >= now);
  return next ? { item: next, running: false } : null;
}

export { fmtMin as formatMinutes };

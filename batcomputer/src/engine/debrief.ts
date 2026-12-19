import type { CommandBlock, CommandDay } from '../api/types';
import { addDays, minutesOf } from './day';

/**
 * The day a debrief is about. After midnight and before waking, the night still belongs to the day
 * before: closing it at 00:40 closes yesterday.
 */
export function debriefDay(today: string, now: Date, wakeTime: string): string {
  return now.getHours() * 60 + now.getMinutes() < minutesOf(wakeTime) ? addDays(today, -1) : today;
}

/** Blocks still marked as planned: they need an outcome before the day is closed. */
export function pending(d: CommandDay): CommandBlock[] {
  return d.blocks.filter((b) => b.status === 'planned');
}

/** Reasons given for the day's missed blocks, most frequent first. */
export function reasonsOf(d: CommandDay): { reason: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const b of d.blocks) {
    const r = b.miss_reason?.trim();
    if (r && (b.status === 'skipped' || b.status === 'partial')) counts.set(r, (counts.get(r) ?? 0) + 1);
  }
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
}

/** Executed over planned as a whole percentage; null with nothing planned. */
export function completionPct(planned: number, done: number): number | null {
  return planned > 0 ? Math.round((100 * Math.min(done, planned)) / planned) : null;
}

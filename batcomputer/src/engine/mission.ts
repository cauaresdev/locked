// Modo Missão timing, on the wall clock: the block keeps running while the phone is locked or the
// app is closed, and reopening it shows the right time.

export type MissionClock = { elapsed: number; left: number; over: boolean; progress: number }; // seconds

export function missionClock(startedAt: string, minutes: number, now: number): MissionClock {
  const total = minutes * 60;
  const elapsed = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  return { elapsed, left: Math.max(0, total - elapsed), over: elapsed >= total, progress: Math.min(1, elapsed / total) };
}

/** Minutes worked, rounded down, to prefill "feito em parte" when a block ends early. */
export function workedMinutes(startedAt: string, now: number, cap: number): number {
  return Math.min(cap, Math.floor(Math.max(0, now - Date.parse(startedAt)) / 60_000));
}

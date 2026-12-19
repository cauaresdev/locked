import { ApiError, api, isRejection } from './api/client';
import type { Routine } from './api/types';
import { withCheck } from './engine/routine';
import { pendingRoutineChecks, removeRoutineCheck } from './storage';

let inFlight: Promise<number> | null = null;

/**
 * Routine ticks made offline, oldest first. A tick the server refuses (item switched off, day out of
 * range) or one for a profile that no longer exists is dropped: it can never succeed. Any other failure
 * stops and keeps the rest queued. Concurrent calls share one run.
 */
export function flushRoutine(athleteId: string): Promise<number> {
  // Cleared in .finally, which always runs after this assignment (an empty queue resolves at once).
  inFlight ??= sendRoutine(athleteId).finally(() => { inFlight = null; });
  return inFlight;
}

async function sendRoutine(athleteId: string): Promise<number> {
  let sent = 0;
  for (const check of pendingRoutineChecks()) {
    try {
      await api.setRoutineItem(athleteId, check.day, check.item, check.body);
      sent += 1;
    } catch (e) {
      const gone = e instanceof ApiError && e.status === 404;
      if (!isRejection(e) && !gone) return sent;
    }
    removeRoutineCheck(check);
  }
  return sent;
}

/** The server's routine with the ticks still queued on this device applied on top. */
export function withPendingChecks(r: Routine): Routine {
  return pendingRoutineChecks(r.day).reduce((acc, c) => withCheck(acc, c.item, c.body), r);
}

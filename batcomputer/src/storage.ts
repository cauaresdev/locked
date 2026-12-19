import Storage from 'expo-sqlite/kv-store';

import type { Athlete, Routine, RoutineCheck, Session } from './api/types';
import { clearCommandData } from './command';

const ATHLETE_KEY = 'batcomputer_athlete';
const ROUTINE_KEY = 'batcomputer_routine';
const ROUTINE_OUTBOX_KEY = 'batcomputer_routine_outbox';
const REMINDERS_KEY = 'batcomputer_routine_reminders';
const REMINDER_TIMES_KEY = 'batcomputer_routine_reminder_times';
const MUTE_KEY = 'batcomputer_voice_muted';
const SESSION_KEY = 'batcomputer_session';
const MISSION_KEY = 'batcomputer_mission';
const DEBRIEF_REMINDER_KEY = 'batcomputer_debrief_reminder';

function readJson<T>(key: string): T | null {
  try {
    const raw = Storage.getItemSync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** The signed-in athlete, kept so the app opens on Hoje without waiting for the network. */
export function storedAthlete(): Athlete | null {
  return readJson<Athlete>(ATHLETE_KEY);
}

export function storeAthlete(a: Athlete): void {
  Storage.setItemSync(ATHLETE_KEY, JSON.stringify(a));
}

/** Last routine the server returned, so Rotina and Hoje open instantly offline. */
export function cachedRoutine(day: string): Routine | null {
  const r = readJson<Routine>(ROUTINE_KEY);
  return r?.day === day ? r : null;
}

export function storeRoutine(r: Routine): void {
  Storage.setItemSync(ROUTINE_KEY, JSON.stringify(r));
}

/** Kinetic's session of a day (training or rest, duration), so the plan can be drawn offline. */
export function cachedSession(day: string): Session | null {
  const s = readJson<{ day: string; session: Session }>(SESSION_KEY);
  return s?.day === day ? s.session : null;
}

export function storeSession(day: string, session: Session): void {
  Storage.setItemSync(SESSION_KEY, JSON.stringify({ day, session }));
}

/** A routine tick that has not reached the server yet. Ticks set state (water is a total), so the last one wins. */
export interface PendingRoutineCheck {
  day: string;
  item: string;
  body: RoutineCheck;
}

const sameCheck = (a: PendingRoutineCheck, b: { day: string; item: string }) => a.day === b.day && a.item === b.item;

export function pendingRoutineChecks(day?: string): PendingRoutineCheck[] {
  const all = readJson<PendingRoutineCheck[]>(ROUTINE_OUTBOX_KEY) ?? [];
  return day ? all.filter((c) => c.day === day) : all;
}

export function queueRoutineCheck(check: PendingRoutineCheck): void {
  const rest = pendingRoutineChecks().filter((c) => !sameCheck(c, check));
  Storage.setItemSync(ROUTINE_OUTBOX_KEY, JSON.stringify([...rest, check]));
}

/** Drop a delivered tick, unless a newer one for the same item was queued while it was in flight. */
export function removeRoutineCheck(check: PendingRoutineCheck): void {
  const body = JSON.stringify(check.body);
  const rest = pendingRoutineChecks().filter((c) => !(sameCheck(c, check) && JSON.stringify(c.body) === body));
  Storage.setItemSync(ROUTINE_OUTBOX_KEY, JSON.stringify(rest));
}

export function routineRemindersEnabled(): boolean {
  return Storage.getItemSync(REMINDERS_KEY) === '1';
}

export function setRoutineRemindersEnabled(on: boolean): void {
  Storage.setItemSync(REMINDERS_KEY, on ? '1' : '0');
}

/** The times the reminders were last scheduled for ("wake|screens|bed"), to notice when they move. */
export function scheduledReminderTimes(): string | null {
  return Storage.getItemSync(REMINDER_TIMES_KEY);
}

export function setScheduledReminderTimes(v: string | null): void {
  if (v == null) Storage.removeItemSync(REMINDER_TIMES_KEY);
  else Storage.setItemSync(REMINDER_TIMES_KEY, v);
}

export function voiceMuted(): boolean {
  return Storage.getItemSync(MUTE_KEY) === '1';
}

export function setVoiceMuted(muted: boolean): void {
  Storage.setItemSync(MUTE_KEY, muted ? '1' : '0');
}

/** The block running in Modo Missão, so leaving the app and coming back resumes it. */
export type Mission = { blockId: string; day: string; startedAt: string; minutes: number };

export function activeMission(): Mission | null {
  return readJson<Mission>(MISSION_KEY);
}

export function setActiveMission(m: Mission | null): void {
  if (m) Storage.setItemSync(MISSION_KEY, JSON.stringify(m));
  else Storage.removeItemSync(MISSION_KEY);
}

export function debriefReminderEnabled(): boolean {
  return Storage.getItemSync(DEBRIEF_REMINDER_KEY) === '1';
}

export function setDebriefReminderEnabled(on: boolean): void {
  Storage.setItemSync(DEBRIEF_REMINDER_KEY, on ? '1' : '0');
}

/** Everything this app keeps on the phone: on sign-out, and when another account signs in. */
export function clearLocalData(): void {
  for (const key of [ATHLETE_KEY, ROUTINE_KEY, ROUTINE_OUTBOX_KEY, REMINDERS_KEY, REMINDER_TIMES_KEY, SESSION_KEY, MISSION_KEY,
    DEBRIEF_REMINDER_KEY]) {
    Storage.removeItemSync(key);
  }
  clearCommandData();
}

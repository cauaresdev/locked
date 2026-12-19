import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { minutesOf } from './engine/day';
import {
  debriefReminderEnabled,
  routineRemindersEnabled,
  scheduledReminderTimes,
  setDebriefReminderEnabled,
  setRoutineRemindersEnabled,
  setScheduledReminderTimes,
} from './storage';

// Daily routine reminders (water, screens off, bedtime). They moved here from Kinetic with the routine;
// Kinetic keeps the wake alarm, the training reminders and the Sunday review.

const ROUTINE_CHANNEL = 'routine_v1';
const ROUTINE_IDS = ['routine-water-1', 'routine-water-2', 'routine-water-3', 'routine-screens', 'routine-bed'];

/** Foreground notifications still show a banner. Call once at startup. */
export function configureNotifications(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true,
    }),
  });
}

async function ensureRoutineChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ROUTINE_CHANNEL, {
    name: 'Rotina',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

/** Daily reminders: water three times between waking and screens-off, then screens off and bedtime. */
export function routineReminderTimes(wake: string, screensOff: string, bedtime: string) {
  const start = minutesOf(wake);
  let end = minutesOf(screensOff);
  if (end <= start) end += 24 * 60;
  const span = end - start;
  const at = (m: number) => {
    const t = Math.round(m) % (24 * 60);
    return { hour: Math.floor(t / 60), minute: t % 60 };
  };
  return [
    { id: ROUTINE_IDS[0], ...at(start + span * 0.25), title: 'Água', body: 'Meio litro agora. A meta do dia está na Rotina.' },
    { id: ROUTINE_IDS[1], ...at(start + span * 0.5), title: 'Água', body: 'Metade do dia: confira quanto falta da meta.' },
    { id: ROUTINE_IDS[2], ...at(start + span * 0.75), title: 'Água', body: 'Última rodada antes da noite.' },
    { id: ROUTINE_IDS[3], ...at(end), title: 'Telas desligadas', body: 'Uma hora para dormir. Celular fora do quarto.' },
    { id: ROUTINE_IDS[4], ...at(minutesOf(bedtime)), title: 'Hora de dormir', body: `Na cama agora para acordar às ${wake}.` },
  ];
}

const timesKey = (wake: string, screensOff: string, bedtime: string) =>
  `${wake}|${screensOff}|${bedtime}|${routineRemindersEnabled() ? 'r' : ''}${debriefReminderEnabled() ? 'd' : ''}`;

const MISSION_END_ID = 'mission-end';
const DEBRIEF_ID = 'debrief';
export const DEBRIEF_BEFORE_SCREENS_MIN = 15; // the 5-minute debrief, just before screens off

/** The debrief reminder time: a little before screens off. */
export function debriefTime(screensOff: string): { hour: number; minute: number } {
  const t = (((minutesOf(screensOff) - DEBRIEF_BEFORE_SCREENS_MIN) % 1440) + 1440) % 1440;
  return { hour: Math.floor(t / 60), minute: t % 60 };
}

/**
 * (Re)schedules the daily reminders that are switched on: the routine's (water, screens off, bed) and
 * the night debrief. Returns false when notification permission is denied.
 */
export async function scheduleRoutineReminders(wake: string, screensOff: string, bedtime: string): Promise<boolean> {
  await ensureRoutineChannel();
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return false;
  await cancelRoutineReminders();
  const daily = (hour: number, minute: number) => ({
    type: Notifications.SchedulableTriggerInputTypes.DAILY as const, hour, minute, channelId: ROUTINE_CHANNEL,
  });
  if (routineRemindersEnabled()) {
    for (const r of routineReminderTimes(wake, screensOff, bedtime)) {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: r.title, body: r.body, data: { route: '/routine' } },
        trigger: daily(r.hour, r.minute),
      });
    }
  }
  if (debriefReminderEnabled()) {
    const t = debriefTime(screensOff);
    await Notifications.scheduleNotificationAsync({
      identifier: DEBRIEF_ID,
      content: { title: 'Fechar o dia', body: 'Cinco minutos: o que foi feito, por que o resto não foi e as 3 prioridades de amanhã.',
        data: { route: '/night' } },
      trigger: daily(t.hour, t.minute),
    });
  }
  setScheduledReminderTimes(timesKey(wake, screensOff, bedtime));
  return true;
}

export async function cancelRoutineReminders(): Promise<void> {
  await Promise.all([...ROUTINE_IDS, DEBRIEF_ID].map((id) =>
    Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
  setScheduledReminderTimes(null);
}

/** The block's end, for a phone that is locked or in another app when the time is up. */
export async function scheduleMissionEnd(blockId: string, title: string, at: Date): Promise<void> {
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted || at.getTime() <= Date.now()) return;
  await ensureRoutineChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: MISSION_END_ID,
    content: { title: 'Bloco concluído', body: `${title}: registre como foi.`, data: { route: `/mission/${blockId}` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: ROUTINE_CHANNEL },
  });
}

export async function cancelMissionEnd(): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(MISSION_END_ID).catch(() => {});
}

/**
 * The wake time is set in Kinetic's Early Bird and the sleep target here, so the reminders can go stale
 * while this app is closed. Every routine load calls this: it reschedules only when the times moved.
 */
export async function reconcileRoutineReminders(wake: string, screensOff: string, bedtime: string): Promise<void> {
  if (!routineRemindersEnabled() && !debriefReminderEnabled()) return;
  if (scheduledReminderTimes() === timesKey(wake, screensOff, bedtime)) return;
  await scheduleRoutineReminders(wake, screensOff, bedtime).catch(() => false);
}

/**
 * Switches one kind of daily reminder and reschedules what stays on. False (and nothing changed)
 * when notification permission is denied.
 */
export async function setDailyReminder(kind: 'routine' | 'debrief', on: boolean,
  times: { wake: string; screensOff: string; bedtime: string }): Promise<boolean> {
  const set = kind === 'routine' ? setRoutineRemindersEnabled : setDebriefReminderEnabled;
  const was = kind === 'routine' ? routineRemindersEnabled() : debriefReminderEnabled();
  set(on);
  if (!routineRemindersEnabled() && !debriefReminderEnabled()) {
    await cancelRoutineReminders();
    return true;
  }
  const ok = await scheduleRoutineReminders(times.wake, times.screensOff, times.bedtime);
  if (!ok) set(was);
  return ok;
}

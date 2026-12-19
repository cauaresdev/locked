// The day's fixed frame, read from Kinetic: wake, the Early Bird window, the training session,
// screens off and sleep. Pure functions only, so the timeline can be tested without the app.

export function isoDay(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MONTH = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro',
  'novembro', 'dezembro'];

/** "segunda, 23 de novembro" for an ISO day. */
export function longDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return `${WEEKDAY[new Date(y, m - 1, d).getDay()]}, ${d} de ${MONTH[m - 1]}`;
}

/** Minutes since midnight for "HH:MM". */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** "HH:MM" for minutes since midnight, wrapping around the day. */
export function hhmm(minutes: number): string {
  const t = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export const EARLY_BIRD_WINDOW_MIN = 30; // the check-in window in Kinetic's Early Bird

export type FixedBlock = {
  id: 'wake' | 'early_bird' | 'training' | 'screens_off' | 'sleep';
  title: string;
  start: string; // HH:MM
  end: string | null; // HH:MM; null for a moment (wake, screens off)
  source: 'kinetic';
  note?: string;
};

export type DayFrameInput = {
  wakeTime: string;
  bedtime: string;
  screensOff: string;
  earlyBird: boolean;
  training: { isTrainingDay: boolean; time: string | null; minutes: number; name: string } | null;
};

/**
 * The fixed blocks of the day, in clock order from waking. Sleep starts at bedtime and ends at the
 * next wake. A training day with no time set in Kinetic has no slot, so it is reported as a note on
 * the wake block instead of being placed somewhere arbitrary.
 */
export function dayFrame(input: DayFrameInput): { blocks: FixedBlock[]; warnings: string[] } {
  const blocks: FixedBlock[] = [];
  const warnings: string[] = [];
  const wake = minutesOf(input.wakeTime);

  blocks.push({ id: 'wake', title: 'Acordar', start: input.wakeTime, end: null, source: 'kinetic' });
  if (input.earlyBird) {
    blocks.push({ id: 'early_bird', title: 'Early Bird', start: input.wakeTime,
      end: hhmm(wake + EARLY_BIRD_WINDOW_MIN), source: 'kinetic', note: 'Cardio em jejum no Kinetic' });
  }
  const t = input.training;
  if (t?.isTrainingDay) {
    if (t.time) {
      blocks.push({ id: 'training', title: t.name ? `Treino · ${t.name}` : 'Treino', start: t.time,
        end: hhmm(minutesOf(t.time) + t.minutes), source: 'kinetic', note: `${t.minutes} min no Kinetic` });
    } else {
      warnings.push('Dia de treino sem horário. Defina o horário do treino no Kinetic para ele entrar no plano.');
    }
  }
  blocks.push({ id: 'screens_off', title: 'Telas desligadas', start: input.screensOff, end: null, source: 'kinetic' });
  blocks.push({ id: 'sleep', title: 'Dormir', start: input.bedtime, end: input.wakeTime, source: 'kinetic' });

  // Clock order counted from waking, so a bedtime after midnight still comes last.
  const fromWake = (b: FixedBlock) => (minutesOf(b.start) - wake + 1440) % 1440;
  const order: FixedBlock['id'][] = ['wake', 'early_bird', 'training', 'screens_off', 'sleep'];
  blocks.sort((a, b) => fromWake(a) - fromWake(b) || order.indexOf(a.id) - order.indexOf(b.id));
  return { blocks, warnings };
}

/** "mm:ss" for a number of seconds. */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "18:00" from what was typed ("18:00", "1800", "18h00", "6:30"); null when it is not a time. */
export function parseTime(text: string): string | null {
  const t = text.trim().replace(/^(\d{1,2})h?(\d{2})$/, '$1:$2').replace(/^(\d):/, '0$1:');
  return HHMM.test(t) ? t : null;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return isoDay(new Date(y, m - 1, d + n));
}

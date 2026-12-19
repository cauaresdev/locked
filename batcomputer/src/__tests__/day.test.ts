import { dayFrame, hhmm, minutesOf } from '../engine/day';

const base = { wakeTime: '05:00', bedtime: '21:00', screensOff: '20:00', earlyBird: false, training: null };

describe('clock helpers', () => {
  it('round-trips and wraps around midnight', () => {
    expect(minutesOf('07:45')).toBe(465);
    expect(hhmm(465)).toBe('07:45');
    expect(hhmm(1440 + 30)).toBe('00:30');
    expect(hhmm(-30)).toBe('23:30');
  });
});

describe('dayFrame', () => {
  it('orders the day from waking to sleep', () => {
    const { blocks, warnings } = dayFrame({
      ...base, earlyBird: true,
      training: { isTrainingDay: true, time: '18:00', minutes: 60, name: 'Upper' },
    });
    expect(blocks.map((b) => b.id)).toEqual(['wake', 'early_bird', 'training', 'screens_off', 'sleep']);
    expect(blocks.find((b) => b.id === 'early_bird')?.end).toBe('05:30');
    expect(blocks.find((b) => b.id === 'training')).toMatchObject({ start: '18:00', end: '19:00' });
    expect(blocks.at(-1)).toMatchObject({ id: 'sleep', start: '21:00', end: '05:00' });
    expect(warnings).toEqual([]);
  });

  it('keeps a bedtime after midnight at the end of the day', () => {
    const { blocks } = dayFrame({ ...base, wakeTime: '08:00', bedtime: '00:30', screensOff: '23:30' });
    expect(blocks.map((b) => b.id)).toEqual(['wake', 'screens_off', 'sleep']);
  });

  it('warns instead of guessing when a training day has no time', () => {
    const { blocks, warnings } = dayFrame({
      ...base, training: { isTrainingDay: true, time: null, minutes: 60, name: '' },
    });
    expect(blocks.some((b) => b.id === 'training')).toBe(false);
    expect(warnings).toHaveLength(1);
  });

  it('leaves rest days without a training block', () => {
    const { blocks, warnings } = dayFrame({
      ...base, training: { isTrainingDay: false, time: '18:00', minutes: 0, name: '' },
    });
    expect(blocks.some((b) => b.id === 'training')).toBe(false);
    expect(warnings).toEqual([]);
  });
});

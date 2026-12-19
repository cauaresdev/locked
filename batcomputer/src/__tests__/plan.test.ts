import type { CommandBlock } from '../api/types';
import { dayFrame } from '../engine/day';
import { currentOrNext, fits, offsetOf, planDay, subtract } from '../engine/plan';

const block = (id: string, minutes: number, over: Partial<CommandBlock> = {}): CommandBlock => ({
  id, day: '2026-12-21', title: id, kind: 'study', minutes, start: null, position: 0, status: 'planned',
  done_minutes: null, miss_reason: null, started_at: null, finished_at: null, ...over,
});

// Wake 06:00, screens off 22:00, bed 23:00; training 18:00-19:00; class 08:00-12:00.
const frame = dayFrame({
  wakeTime: '06:00', bedtime: '23:00', screensOff: '22:00', earlyBird: true,
  training: { isTrainingDay: true, time: '18:00', minutes: 60, name: 'Upper' },
}).blocks;
const base = { frame, wakeTime: '06:00', screensOff: '22:00',
  fixed: [{ id: 'aula', title: 'Aula', start: '08:00', end: '12:00' }] };

describe('subtract', () => {
  it('leaves the gaps between busy intervals', () => {
    expect(subtract({ start: 0, end: 100 }, [{ start: 10, end: 20 }, { start: 15, end: 30 }, { start: 90, end: 120 }]))
      .toEqual([{ start: 0, end: 10 }, { start: 30, end: 90 }]);
  });
});

describe('planDay', () => {
  it('fills the earliest window that fits, in priority order', () => {
    const plan = planDay({ ...base, blocks: [
      block('long', 240, { position: 0 }), block('short', 60, { position: 1 }), block('tiny', 30, { position: 2 }),
    ] });
    const at = (id: string) => plan.timeline.find((t) => t.id === id);
    // Free: 06:30-08:00 (90), 12:00-18:00 (360), 19:00-22:00 (180).
    expect(at('long')).toMatchObject({ start: offsetOf('12:00', 360), end: offsetOf('16:00', 360) });
    expect(at('short')).toMatchObject({ start: offsetOf('06:30', 360) });
    expect(at('tiny')).toMatchObject({ start: offsetOf('07:30', 360) });
    expect(plan.unplaced).toEqual([]);
  });

  it('leaves out what does not fit, saying how much room there is', () => {
    const plan = planDay({ ...base, blocks: [block('huge', 400)] });
    expect(plan.unplaced).toHaveLength(1);
    expect(plan.unplaced[0].reason).toMatch(/6 h/);
    expect(fits(plan, 400)).toEqual({ ok: false, longest: 360 });
    expect(fits(plan, 90)).toEqual({ ok: true, longest: 360 });
  });

  it('keeps pinned blocks at their time and refuses clashes', () => {
    const plan = planDay({ ...base, blocks: [
      block('pinned', 60, { start: '13:00' }), block('clash', 60, { start: '09:00' }),
      block('late', 60, { start: '21:30' }), block('free', 60),
    ] });
    expect(plan.timeline.find((t) => t.id === 'pinned')).toMatchObject({ start: offsetOf('13:00', 360) });
    expect(plan.unplaced.map((u) => u.block.id).sort()).toEqual(['clash', 'late']);
    expect(plan.timeline.find((t) => t.id === 'free')?.start).toBe(offsetOf('06:30', 360));
  });

  it('works when screens off is after midnight', () => {
    const late = dayFrame({ wakeTime: '09:00', bedtime: '01:00', screensOff: '00:00', earlyBird: false, training: null }).blocks;
    const plan = planDay({ frame: late, wakeTime: '09:00', screensOff: '00:00', fixed: [], blocks: [block('b', 60, { start: '23:00' })] });
    expect(plan.unplaced).toEqual([]);
    expect(plan.dayEnd).toBe(15 * 60);
  });

  it('finds the block to run now or next', () => {
    const plan = planDay({ ...base, blocks: [block('a', 60), block('b', 60, { position: 1, status: 'done' })] });
    expect(currentOrNext(plan, offsetOf('06:45', 360))).toMatchObject({ item: { id: 'a' }, running: true });
    expect(currentOrNext(plan, offsetOf('06:10', 360))).toMatchObject({ item: { id: 'a' }, running: false });
    expect(currentOrNext(plan, offsetOf('20:00', 360))).toBeNull();
  });
});

describe('missionClock', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { missionClock, workedMinutes } = require('../engine/mission') as typeof import('../engine/mission');
  const start = '2026-12-21T14:00:00.000Z';
  const at = (m: number) => Date.parse(start) + m * 60_000;

  it('counts down on the wall clock', () => {
    expect(missionClock(start, 50, at(10))).toEqual({ elapsed: 600, left: 2400, over: false, progress: 0.2 });
    expect(missionClock(start, 50, at(60))).toMatchObject({ left: 0, over: true, progress: 1 });
  });

  it('prefills the minutes worked, capped at the plan', () => {
    expect(workedMinutes(start, at(17.9), 50)).toBe(17);
    expect(workedMinutes(start, at(90), 50)).toBe(50);
  });
});

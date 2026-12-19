import type { CommandBlock, CommandDay } from '../api/types';
import { completionPct, debriefDay, pending, reasonsOf } from '../engine/debrief';

const b = (id: string, over: Partial<CommandBlock>): CommandBlock => ({
  id, day: '2026-12-21', title: id, kind: 'study', minutes: 50, start: null, position: 0, status: 'planned',
  done_minutes: null, miss_reason: null, started_at: null, finished_at: null, ...over,
});
const day = (blocks: CommandBlock[]): CommandDay => ({
  day: '2026-12-21', fixed: [], blocks, rules: [], checklist: [], priorities: [], planned_minutes: 0, done_minutes: 0,
  debrief: null,
});

describe('debrief', () => {
  it('closes yesterday when it is past midnight and before waking', () => {
    expect(debriefDay('2026-12-22', new Date(2026, 11, 22, 0, 40), '06:00')).toBe('2026-12-21');
    expect(debriefDay('2026-12-21', new Date(2026, 11, 21, 21, 30), '06:00')).toBe('2026-12-21');
  });

  it('lists pending blocks and counts the reasons of missed ones', () => {
    const d = day([
      b('a', {}), b('b', { status: 'skipped', miss_reason: 'Cansaço' }),
      b('c', { status: 'partial', done_minutes: 20, miss_reason: 'Cansaço' }),
      b('d', { status: 'skipped', miss_reason: 'Imprevisto' }), b('e', { status: 'done' }),
    ]);
    expect(pending(d).map((x) => x.id)).toEqual(['a']);
    expect(reasonsOf(d)).toEqual([{ reason: 'Cansaço', count: 2 }, { reason: 'Imprevisto', count: 1 }]);
  });

  it('rounds the completion and has none without a plan', () => {
    expect(completionPct(80, 50)).toBe(63);
    expect(completionPct(80, 100)).toBe(100);
    expect(completionPct(0, 0)).toBeNull();
  });
});

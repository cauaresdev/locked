/* eslint-disable import/first */
const mockStore = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItemSync: (k: string) => mockStore.get(k) ?? null,
    setItemSync: (k: string, v: string) => { mockStore.set(k, v); },
    removeItemSync: (k: string) => { mockStore.delete(k); },
  },
}));

const mockSent: { method: string; path: string; body?: unknown }[] = [];
let mockFail: unknown = null;
jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return {
    ...actual,
    send: jest.fn(async (method: string, path: string, body?: unknown) => {
      if (mockFail) throw mockFail;
      mockSent.push({ method, path, body });
    }),
    api: { commandDay: jest.fn() },
  };
});

import { ApiError, api } from '../api/client';
import type { CommandBlock, CommandDay } from '../api/types';
import { cachedDay, emptyDay, flushCommand, loadDay, outbox, removeBlock, saveBlock, withPending } from '../command';

const block = (id: string, over: Partial<CommandBlock> = {}): CommandBlock => ({
  id, day: '2026-12-21', title: id, kind: 'study', minutes: 50, start: null, position: 0, status: 'planned',
  done_minutes: null, miss_reason: null, started_at: null, finished_at: null, ...over,
});

beforeEach(() => {
  mockStore.clear();
  mockSent.length = 0;
  mockFail = null;
});

describe('command outbox', () => {
  it('applies a change at once and sends it', async () => {
    const d = await saveBlock('a1', emptyDay('2026-12-21'), block('b1'));
    expect(d.blocks.map((b) => b.id)).toEqual(['b1']);
    expect(d.planned_minutes).toBe(50);
    await flushCommand();
    expect(mockSent).toEqual([{ method: 'PUT', path: '/athletes/a1/command/blocks/b1', body: expect.objectContaining({ title: 'b1' }) }]);
    expect(outbox()).toEqual([]);
  });

  it('keeps changes offline, last state wins, and shows them over the cached day', async () => {
    mockFail = new TypeError('Network request failed');
    let d = await saveBlock('a1', emptyDay('2026-12-21'), block('b1'));
    d = await saveBlock('a1', d, { ...block('b1'), status: 'done' });
    await saveBlock('a1', d, block('b2', { position: 1 }));
    await flushCommand();
    expect(outbox().map((q) => q.path.split('/').pop())).toEqual(['b1', 'b2']);
    const shown = withPending(emptyDay('2026-12-21'));
    expect(shown.blocks.map((b) => [b.id, b.status])).toEqual([['b1', 'done'], ['b2', 'planned']]);
    expect(shown.done_minutes).toBe(50);

    mockFail = null;
    expect(await flushCommand()).toBe(true);
    expect(mockSent.map((r) => r.path.split('/').pop())).toEqual(['b1', 'b2']);
  });

  it('drops what the server refuses and stops on other failures', async () => {
    mockFail = new ApiError(422, 'bad');
    await saveBlock('a1', emptyDay('2026-12-21'), block('b1'));
    expect(await flushCommand()).toBe(true);
    expect(outbox()).toEqual([]);
    mockFail = new ApiError(503, 'down');
    await saveBlock('a1', emptyDay('2026-12-21'), block('b2'));
    expect(await flushCommand()).toBe(false);
    expect(outbox()).toHaveLength(1);
  });

  it('moves a block to another day and deletes', async () => {
    mockFail = new TypeError('offline');
    const today: CommandDay = { ...emptyDay('2026-12-21'), blocks: [block('b1'), block('b2')] };
    await saveBlock('a1', today, { ...block('b1'), day: '2026-12-22' });
    await removeBlock('a1', today, 'b2');
    expect(withPending(today).blocks).toEqual([]);
    expect(withPending(emptyDay('2026-12-22')).blocks.map((b) => b.id)).toEqual(['b1']);
  });

  it('falls back to the cached day when the server cannot be reached', async () => {
    (api.commandDay as jest.Mock).mockResolvedValueOnce({ ...emptyDay('2026-12-21'), blocks: [block('b1')] });
    expect((await loadDay('a1', '2026-12-21')).data.blocks).toHaveLength(1);
    (api.commandDay as jest.Mock).mockRejectedValueOnce(new TypeError('offline'));
    const r = await loadDay('a1', '2026-12-21');
    expect(r.offline).toBe(true);
    expect(r.data.blocks.map((b) => b.id)).toEqual(['b1']);
    expect(cachedDay('2026-12-20')).toBeNull();
  });
});

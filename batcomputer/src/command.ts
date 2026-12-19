import Storage from 'expo-sqlite/kv-store';

import { api, ApiError, isRejection, paths, send } from './api/client';
import type { CommandBlock, CommandBlockInput, CommandDay, DebriefInput } from './api/types';

// Batcomputer's data for a day, offline-first: every change is applied to the cached day at once and
// queued as an idempotent request (blocks carry client UUIDs), then sent in order when there is a
// connection. A request the server refuses is dropped; any other failure keeps the queue for later.

const DAYS_KEY = 'batcomputer_command_days';
const OUTBOX_KEY = 'batcomputer_command_outbox';
const KEEP_DAYS = 10;

type Queued = { key: string; method: 'PUT' | 'POST' | 'DELETE'; path: string; body?: unknown; day?: string };

function read<T>(key: string, fallback: T): T {
  try {
    const raw = Storage.getItemSync(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function days(): Record<string, CommandDay> {
  return read<Record<string, CommandDay>>(DAYS_KEY, {});
}

function storeDay(d: CommandDay): void {
  const all = { ...days(), [d.day]: d };
  const keep = Object.keys(all).sort().slice(-KEEP_DAYS);
  Storage.setItemSync(DAYS_KEY, JSON.stringify(Object.fromEntries(keep.map((k) => [k, all[k]]))));
}

export function outbox(): Queued[] {
  return read<Queued[]>(OUTBOX_KEY, []);
}

function writeOutbox(q: Queued[]): void {
  Storage.setItemSync(OUTBOX_KEY, JSON.stringify(q));
}

/** Queue a request. A PUT or DELETE on the same path replaces the one still waiting (last state wins). */
function enqueue(item: Queued): void {
  const q = outbox();
  const rest = item.method === 'POST' ? q : q.filter((x) => x.key !== item.key);
  writeOutbox([...rest, item]);
}

export function clearCommandData(): void {
  Storage.removeItemSync(DAYS_KEY);
  Storage.removeItemSync(OUTBOX_KEY);
}

/** An empty day, before the server has answered once. */
export function emptyDay(day: string): CommandDay {
  return { day, fixed: [], blocks: [], rules: [], checklist: [], priorities: [], planned_minutes: 0, done_minutes: 0,
    debrief: null };
}

const credited = (b: CommandBlock) =>
  b.status === 'done' ? (b.done_minutes ?? b.minutes) : b.status === 'partial' ? Math.min(b.done_minutes ?? 0, b.minutes) : 0;

/** Same sums as the server (command.tally). */
export function withTotals(d: CommandDay): CommandDay {
  return { ...d, planned_minutes: d.blocks.reduce((n, b) => n + b.minutes, 0),
    done_minutes: d.blocks.reduce((n, b) => n + credited(b), 0) };
}

/** The changes still queued, applied over what the server last said. */
export function withPending(d: CommandDay): CommandDay {
  let blocks = d.blocks;
  for (const q of outbox()) {
    if (!q.path.includes('/command/blocks/')) continue;
    const id = q.path.split('/').pop() as string;
    blocks = blocks.filter((b) => b.id !== id); // deleted, changed, or moved to another day
    if (q.method === 'PUT' && q.day === d.day) blocks = [...blocks, { ...(q.body as CommandBlockInput), id } as CommandBlock];
  }
  blocks = [...blocks].sort((a, b) => a.position - b.position);
  return withTotals({ ...d, blocks });
}

export function cachedDay(day: string): CommandDay | null {
  const d = days()[day];
  return d ? withPending(d) : null;
}

let flushing: Promise<boolean> | null = null;

async function sendQueue(): Promise<boolean> {
  for (const q of outbox()) {
    try {
      await send(q.method, q.path, q.body);
    } catch (e) {
      const gone = e instanceof ApiError && e.status === 404;
      if (!isRejection(e) && !gone) return false;
    }
    // Drop exactly what was sent: a newer change to the same path queued meanwhile stays.
    const now = outbox();
    const i = now.findIndex((x) => JSON.stringify(x) === JSON.stringify(q));
    if (i >= 0) now.splice(i, 1);
    writeOutbox(now);
  }
  return true;
}

/** Sends the queue in order; concurrent calls share one run. True when it is empty afterwards. */
export function flushCommand(): Promise<boolean> {
  // Cleared in .finally, which always runs after this assignment (an empty queue resolves at once).
  flushing ??= sendQueue().finally(() => { flushing = null; });
  return flushing;
}

/** The day from the server (after sending what is queued), or the cached one when offline. */
export async function loadDay(athleteId: string, day: string): Promise<{ data: CommandDay; offline: boolean }> {
  try {
    await flushCommand();
    const fresh = await api.commandDay(athleteId, day);
    storeDay(fresh);
    return { data: withPending(fresh), offline: outbox().length > 0 };
  } catch {
    return { data: cachedDay(day) ?? emptyDay(day), offline: true };
  }
}

function toInput(b: CommandBlock): CommandBlockInput {
  const { id: _id, ...rest } = b;
  void _id;
  return rest;
}

/** Create or change a block: shown at once, sent when possible. Returns the day as it now looks. */
export async function saveBlock(athleteId: string, day: CommandDay, block: CommandBlock): Promise<CommandDay> {
  const next = withTotals({ ...day, blocks: [...day.blocks.filter((b) => b.id !== block.id), block]
    .sort((a, b) => a.position - b.position) });
  const path = paths.block(athleteId, block.id);
  enqueue({ key: path, method: 'PUT', path, body: toInput(block), day: block.day });
  flushCommand();
  return next;
}

export async function removeBlock(athleteId: string, day: CommandDay, blockId: string): Promise<CommandDay> {
  const path = paths.block(athleteId, blockId);
  enqueue({ key: path, method: 'DELETE', path });
  flushCommand();
  return withTotals({ ...day, blocks: day.blocks.filter((b) => b.id !== blockId) });
}

/** A rule was followed: counted on the server for the debrief. */
export function recordRuleUse(athleteId: string, ruleId: string, day: string): void {
  enqueue({ key: `${ruleId}:${Date.now()}`, method: 'POST', path: paths.ruleUse(athleteId, ruleId), body: { day } });
  flushCommand();
}

/** Closes the day. Queued after the day's blocks, so the server sums them as they ended up. */
export async function saveDebrief(athleteId: string, day: string, body: DebriefInput): Promise<boolean> {
  const path = paths.debrief(athleteId, day);
  enqueue({ key: path, method: 'PUT', path, body, day });
  return flushCommand();
}

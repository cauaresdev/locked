import { emitUnauthorized, getToken } from '../auth';
import type {
  Athlete,
  AuthResult,
  CommandBlock,
  CommandBlockInput,
  CommandDay,
  CommandHistory,
  Debrief,
  DebriefInput,
  FixedBlock,
  FixedBlockInput,
  NutritionDay,
  ProfileInput,
  Routine,
  RoutineCheck,
  Rule,
  RuleInput,
  Session,
} from './types';

// The Kinetic backend: one account and one database for both apps.
const REJECTION_STATUS = new Set([400, 413, 422]);

/** The server refused the payload itself: retrying it can never succeed. */
export function isRejection(e: unknown): boolean {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' && REJECTION_STATUS.has(status);
}

const BASE_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const TIMEOUT_MS = 10000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Readable message from an error body: FastAPI's 422 detail is a list of {loc, msg}. */
export function errorDetail(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    return detail
      .map((d: { loc?: unknown[]; msg?: unknown }) => {
        const field = (d.loc ?? []).filter((p) => p !== 'body' && typeof p !== 'number').join('.');
        const msg = typeof d.msg === 'string' ? d.msg : 'inválido';
        return field ? `${field}: ${msg}` : msg;
      })
      .join('; ');
  }
  return `HTTP ${status}`;
}

type Init = RequestInit & { auth?: boolean; token?: string };

async function request<T>(path: string, init?: Init): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const { auth, token: explicit, ...rest } = init ?? {};
  const token = auth === false ? null : (explicit ?? getToken());
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...rest,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...rest.headers,
      },
    });
    // Only the session still in use is over: a stale request must not sign out a newer login.
    if (res.status === 401 && token && token === getToken()) emitUnauthorized();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(res.status, errorDetail(body, res.status));
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) });

/** A queued request replayed as is (the offline outbox). */
export function send(method: 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
  return request<unknown>(path, body === undefined ? { method } : json(method, body));
}

export const api = {
  login: (email: string, password: string) =>
    request<AuthResult>('/auth/login', { ...json('POST', { email, password }), auth: false }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  athlete: (id: string, token?: string) => request<Athlete>(`/athletes/${id}`, { token }),
  // The profile is Kinetic's; Batcomputer edits only the day's settings (sleep, steps, habits, training time).
  updateAthlete: (id: string, body: ProfileInput) => request<Athlete>(`/athletes/${id}`, json('PATCH', body)),

  // Read from Kinetic: the day's session (training day, target duration, readiness).
  session: (id: string, day: string) => request<Session>(`/athletes/${id}/sessions/${day}`),
  nutrition: (id: string, day: string) => request<NutritionDay>(`/athletes/${id}/nutrition/${day}`),

  // The routine now lives in Batcomputer; the data stays in the shared backend.
  routine: (id: string, day: string) => request<Routine>(`/athletes/${id}/routine/${day}`),
  setRoutineItem: (id: string, day: string, item: string, body: RoutineCheck) =>
    request<Routine>(`/athletes/${id}/routine/${day}/items/${item}`, json('PUT', body)),

  // Batcomputer's own data.
  commandDay: (id: string, day: string) => request<CommandDay>(`/athletes/${id}/command/${day}`),
  putBlock: (id: string, blockId: string, body: CommandBlockInput) =>
    request<CommandBlock>(`/athletes/${id}/command/blocks/${blockId}`, json('PUT', body)),
  fixedBlocks: (id: string) => request<FixedBlock[]>(`/athletes/${id}/command-fixed-blocks`),
  putFixedBlocks: (id: string, body: FixedBlockInput[]) =>
    request<FixedBlock[]>(`/athletes/${id}/command-fixed-blocks`, json('PUT', body)),
  rules: (id: string) => request<Rule[]>(`/athletes/${id}/command-rules`),
  putRules: (id: string, body: RuleInput[]) => request<Rule[]>(`/athletes/${id}/command-rules`, json('PUT', body)),
  putChecklist: (id: string, items: string[]) =>
    request<string[]>(`/athletes/${id}/command-checklist`, json('PUT', { items })),
  putDebrief: (id: string, day: string, body: DebriefInput) =>
    request<Debrief>(`/athletes/${id}/command/${day}/debrief`, json('PUT', body)),
  history: (id: string, until: string, days = 14) =>
    request<CommandHistory>(`/athletes/${id}/command-history?until=${until}&days=${days}`),
};

/** Paths of the requests the outbox replays (kept here so the shapes stay next to the routes). */
export const paths = {
  block: (id: string, blockId: string) => `/athletes/${id}/command/blocks/${blockId}`,
  ruleUse: (id: string, ruleId: string) => `/athletes/${id}/command-rules/${ruleId}/use`,
  debrief: (id: string, day: string) => `/athletes/${id}/command/${day}/debrief`,
};

jest.mock('expo-notifications', () => ({}));
jest.mock('expo-sqlite/kv-store', () => ({ __esModule: true, default: {} }));

/* eslint-disable-next-line import/first */
import { routineReminderTimes } from '../notifications';

const at = (r: { hour: number; minute: number }) => `${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}`;

describe('routineReminderTimes', () => {
  it('spreads water between waking and screens off, then screens off and bed', () => {
    const r = routineReminderTimes('06:00', '20:00', '21:00');
    expect(r.map(at)).toEqual(['09:30', '13:00', '16:30', '20:00', '21:00']);
  });

  it('handles a screens-off time after midnight', () => {
    const r = routineReminderTimes('08:00', '00:00', '01:00');
    expect(r.map(at)).toEqual(['12:00', '16:00', '20:00', '00:00', '01:00']);
  });
});

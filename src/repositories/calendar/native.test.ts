// SPEC.md section 15, calendar backup: the calls bapp makes to expo-calendar.
import { ExpoCalendar, ExpoCalendarEvent, getCalendarPermissions, getCalendars } from 'expo-calendar';

import type { ChargeEvent } from '@/types/subscriptions';

import { NativeCalendarRepository } from './native';

jest.mock('expo-calendar', () => ({
  CalendarAccessLevel: { OWNER: 'owner', EDITOR: 'editor', CONTRIBUTOR: 'contributor', ROOT: 'root' },
  EntityTypes: { EVENT: 'event' },
  ExpoCalendar: { get: jest.fn() },
  ExpoCalendarEvent: { get: jest.fn() },
  getCalendarPermissions: jest.fn(),
  getCalendars: jest.fn(),
  requestCalendarPermissions: jest.fn(),
}));

const EVENT: ChargeEvent = { title: 'Netflix, ₹149', day: '2026-12-16', alertMinutes: [4320] };
const DETAILS = { title: 'Netflix, ₹149', startDate: new Date(2026, 11, 16, 9), endDate: new Date(2026, 11, 16, 9, 30), alarms: [{ relativeOffset: -4320 }] };
/** As `ExpoCalendarEvent.get` does when Android has no such row. */
const missing = async () => Object.setPrototypeOf(null, Object.prototype) as never;

describe('NativeCalendarRepository.upsertEvent', () => {
  it('adds an event at 09:00 with its alerts', async () => {
    const createEvent = jest.fn(async () => ({ id: 'e1' }));
    jest.mocked(ExpoCalendar.get).mockResolvedValue({ createEvent } as never);
    expect(await new NativeCalendarRepository().upsertEvent('cal', null, EVENT)).toBe('e1');
    expect(createEvent).toHaveBeenCalledWith(DETAILS);
  });

  it('changes an event in place', async () => {
    const update = jest.fn(async () => undefined);
    jest.mocked(ExpoCalendarEvent.get).mockResolvedValue({ update } as never);
    expect(await new NativeCalendarRepository().upsertEvent('cal', 'e1', EVENT)).toBe('e1');
    expect(update).toHaveBeenCalledWith(DETAILS);
  });

  it('an event you deleted resolves null', async () => {
    jest.mocked(ExpoCalendarEvent.get).mockImplementation(missing);
    expect(await new NativeCalendarRepository().upsertEvent('cal', 'e1', EVENT)).toBeNull();
  });

  it('a calendar no longer on the phone throws a message to show', async () => {
    jest.mocked(ExpoCalendar.get).mockImplementation(missing);
    await expect(new NativeCalendarRepository().upsertEvent('cal', null, EVENT)).rejects.toThrow('The calendar you picked is no longer on this phone.');
  });

  it('another failure is thrown as it is', async () => {
    jest.mocked(ExpoCalendarEvent.get).mockRejectedValue(new Error('no access'));
    await expect(new NativeCalendarRepository().upsertEvent('cal', 'e1', EVENT)).rejects.toThrow('no access');
  });
});

describe('NativeCalendarRepository.deleteEvent', () => {
  it('an event already gone is not an error', async () => {
    jest.mocked(ExpoCalendarEvent.get).mockImplementation(missing);
    await expect(new NativeCalendarRepository().deleteEvent('e1')).resolves.toBeUndefined();
  });
});

describe('NativeCalendarRepository.listWritable', () => {
  const calendar = (id: string, over: object = {}) => ({ id, title: id, allowsModifications: true, accessLevel: 'owner', source: { isLocalAccount: false }, ...over });

  it('calendars bapp may write to, those that sync first', async () => {
    jest.mocked(getCalendarPermissions).mockResolvedValue({ granted: true } as never);
    jest.mocked(getCalendars).mockResolvedValue([calendar('phone', { source: { isLocalAccount: true } }), calendar('holidays', { allowsModifications: false, accessLevel: 'read' }), calendar('google')] as never);
    expect(await new NativeCalendarRepository().listWritable()).toEqual([
      { id: 'google', name: 'google', syncs: true },
      { id: 'phone', name: 'phone', syncs: false },
    ]);
  });

  it('no access: none, without asking the phone', async () => {
    jest.mocked(getCalendarPermissions).mockResolvedValue({ granted: false, canAskAgain: false } as never);
    jest.mocked(getCalendars).mockRejectedValue(new Error('READ_CALENDAR'));
    expect(await new NativeCalendarRepository().listWritable()).toEqual([]);
  });
});

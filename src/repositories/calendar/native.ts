import { CalendarAccessLevel, ExpoCalendar, ExpoCalendarEvent, EntityTypes, getCalendarPermissions, getCalendars, requestCalendarPermissions, type PermissionResponse } from 'expo-calendar';

import type { PermissionState } from '@/types/device';
import type { ChargeEvent, DeviceCalendar } from '@/types/subscriptions';

import { CalendarGoneError, type CalendarRepository } from './index';

/** A charge has a day, not a time. The event sits here, so an alert at "3 days before, 09:00" is whole days early. */
const START_HOUR = 9;
const LENGTH_MINUTES = 30;
const WRITABLE: readonly (string | undefined)[] = [CalendarAccessLevel.OWNER, CalendarAccessLevel.EDITOR, CalendarAccessLevel.CONTRIBUTOR, CalendarAccessLevel.ROOT];

const toState = (response: PermissionResponse): PermissionState => (response.granted ? 'granted' : response.canAskAgain ? 'undetermined' : 'denied');

/**
 * `get` of an event or a calendar, or null when the phone no longer has it. Android returns null for
 * a missing row, and expo-calendar 58 then fails on it with a TypeError. Every native failure, such as no access, has a code instead.
 */
async function orNull<T>(get: Promise<T>): Promise<T | null> {
  try {
    return await get;
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

function details({ title, day, alertMinutes }: ChargeEvent) {
  const [year, month, date] = day.split('-').map(Number);
  const startDate = new Date(year, month - 1, date, START_HOUR);
  return {
    title,
    startDate,
    endDate: new Date(startDate.getTime() + LENGTH_MINUTES * 60_000),
    alarms: alertMinutes.map((minutes) => ({ relativeOffset: -minutes })),
  };
}

/** The phone's calendar store, with expo-calendar. Events sync through the account that owns the calendar. */
export class NativeCalendarRepository implements CalendarRepository {
  async permission(): Promise<PermissionState> {
    return toState(await getCalendarPermissions());
  }

  async requestPermission(): Promise<PermissionState> {
    return toState(await requestCalendarPermissions());
  }

  async listWritable(): Promise<DeviceCalendar[]> {
    if ((await this.permission()) !== 'granted') return [];
    const calendars = await getCalendars(EntityTypes.EVENT);
    return calendars
      .filter((c) => c.allowsModifications && (c.accessLevel === undefined || WRITABLE.includes(c.accessLevel)))
      .map((c) => ({ id: c.id, name: c.title, syncs: !c.source?.isLocalAccount }))
      .sort((a, b) => Number(b.syncs) - Number(a.syncs));
  }

  async upsertEvent(calendarId: string, eventId: string | null, event: ChargeEvent): Promise<string | null> {
    if (eventId === null) {
      const calendar = await orNull(ExpoCalendar.get(calendarId));
      if (!calendar) throw new CalendarGoneError();
      return (await calendar.createEvent(details(event))).id;
    }
    const saved = await orNull(ExpoCalendarEvent.get(eventId));
    if (!saved) return null;
    await saved.update(details(event));
    return eventId;
  }

  async deleteEvent(eventId: string): Promise<void> {
    await (await orNull(ExpoCalendarEvent.get(eventId)))?.delete();
  }
}

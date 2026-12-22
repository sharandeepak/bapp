import { CalendarAccessLevel, ExpoCalendar, ExpoCalendarEvent, EntityTypes, getCalendarPermissions, getCalendars, requestCalendarPermissions, type PermissionResponse } from 'expo-calendar';

import type { PermissionState } from '@/types/device';
import type { ChargeEvent, DeviceCalendar } from '@/types/subscriptions';

import type { CalendarRepository } from './index';

/** A charge has a day, not a time. The event sits here, so an alert at "3 days before, 09:00" is whole days early. */
const START_HOUR = 9;
const LENGTH_MINUTES = 30;
const WRITABLE: readonly (string | undefined)[] = [CalendarAccessLevel.OWNER, CalendarAccessLevel.EDITOR, CalendarAccessLevel.CONTRIBUTOR, CalendarAccessLevel.ROOT];

const toState = (response: PermissionResponse): PermissionState => (response.granted ? 'granted' : response.canAskAgain ? 'undetermined' : 'denied');
/** expo-calendar's code for an event that is not in the calendar. */
const isGone = (error: unknown) => (error as { code?: string } | null)?.code === 'ERR_EVENT_NOT_FOUND';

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
    const calendars = await getCalendars(EntityTypes.EVENT);
    return calendars
      .filter((c) => c.allowsModifications && (c.accessLevel === undefined || WRITABLE.includes(c.accessLevel)))
      .map((c) => ({ id: c.id, name: c.title, syncs: !c.source?.isLocalAccount }))
      .sort((a, b) => Number(b.syncs) - Number(a.syncs));
  }

  async upsertEvent(calendarId: string, eventId: string | null, event: ChargeEvent): Promise<string | null> {
    if (eventId === null) return (await (await ExpoCalendar.get(calendarId)).createEvent(details(event))).id;
    const saved = await this.find(eventId);
    if (!saved) return null;
    await saved.update(details(event));
    return eventId;
  }

  async deleteEvent(eventId: string): Promise<void> {
    await (await this.find(eventId))?.delete();
  }

  private async find(eventId: string): Promise<ExpoCalendarEvent | null> {
    try {
      return (await ExpoCalendarEvent.get(eventId)) ?? null;
    } catch (error) {
      if (isGone(error)) return null;
      throw error;
    }
  }
}

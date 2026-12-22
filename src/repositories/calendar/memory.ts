import type { PermissionState } from '@/types/device';
import type { ChargeEvent, DeviceCalendar } from '@/types/subscriptions';

import { CalendarGoneError, type CalendarRepository } from './index';

/** A calendar for tests, and for web, where there is none (`unavailable`). */
export class MemoryCalendarRepository implements CalendarRepository {
  /** Events in the calendar now, by id. A test deletes one to stand in for you deleting it by hand. */
  readonly events = new Map<string, ChargeEvent & { calendarId: string }>();
  /** Every write, in order, so a test can see that nothing was written. */
  readonly writes: string[] = [];
  private nextId = 1;

  constructor(
    public state: PermissionState = 'undetermined',
    public calendars: DeviceCalendar[] = [
      { id: 'cal-google', name: 'Google', syncs: true },
      { id: 'cal-phone', name: 'On this phone only', syncs: false },
    ],
    public onRequest: PermissionState = 'granted',
  ) {}

  async permission(): Promise<PermissionState> {
    return this.state;
  }

  async requestPermission(): Promise<PermissionState> {
    if (this.state === 'undetermined') this.state = this.onRequest;
    return this.state;
  }

  async listWritable(): Promise<DeviceCalendar[]> {
    return this.state === 'granted' ? this.calendars.map((c) => ({ ...c })) : [];
  }

  async upsertEvent(calendarId: string, eventId: string | null, event: ChargeEvent): Promise<string | null> {
    if (this.state !== 'granted') throw new Error('The calendar is not allowed');
    if (eventId !== null && !this.events.has(eventId)) return null;
    if (eventId === null && !this.calendars.some((c) => c.id === calendarId)) throw new CalendarGoneError();
    const id = eventId ?? `event-${this.nextId++}`;
    this.events.set(id, structuredClone({ ...event, calendarId }));
    this.writes.push(`${eventId === null ? 'add' : 'change'} ${id}`);
    return id;
  }

  async deleteEvent(eventId: string): Promise<void> {
    if (this.events.delete(eventId)) this.writes.push(`delete ${eventId}`);
  }
}

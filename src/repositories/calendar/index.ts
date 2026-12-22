import type { PermissionState } from '@/types/device';
import type { ChargeEvent, DeviceCalendar } from '@/types/subscriptions';

/** The calendar you picked was removed from the phone, or its account was. */
export class CalendarGoneError extends Error {
  constructor() {
    super('The calendar you picked is no longer on this phone.');
    this.name = 'CalendarGoneError';
  }
}

/**
 * The phone's calendars, for the calendar backup (SPEC.md section 15). bapp touches only events
 * it added, by their id. Web has none (`unavailable`).
 */
export interface CalendarRepository {
  permission(): Promise<PermissionState>;
  /** Shows Android's prompt, when Android still allows it, and returns the answer. */
  requestPermission(): Promise<PermissionState>;
  /** Calendars bapp may add events to, those that sync first. None without access. */
  listWritable(): Promise<DeviceCalendar[]>;
  /**
   * Adds the event to `calendarId`, or with `eventId` changes that event in place. Returns its id,
   * or null when `eventId` is no longer in the calendar: you deleted it, and it is not added again.
   * Throws `CalendarGoneError` when a new event has no calendar to go to.
   */
  upsertEvent(calendarId: string, eventId: string | null, event: ChargeEvent): Promise<string | null>;
  /** An event already gone is not an error. */
  deleteEvent(eventId: string): Promise<void>;
}

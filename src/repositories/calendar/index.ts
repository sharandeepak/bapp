import type { PermissionState } from '@/types/device';
import type { ChargeEvent, DeviceCalendar } from '@/types/subscriptions';

/**
 * The phone's calendars, for the calendar backup (SPEC.md section 15). bapp touches only events
 * it added, by their id. Web has none (`unavailable`).
 */
export interface CalendarRepository {
  permission(): Promise<PermissionState>;
  /** Shows Android's prompt, when Android still allows it, and returns the answer. */
  requestPermission(): Promise<PermissionState>;
  /** Calendars bapp may add events to, those that sync first. */
  listWritable(): Promise<DeviceCalendar[]>;
  /**
   * Adds the event to `calendarId`, or with `eventId` changes that event in place. Returns its id,
   * or null when `eventId` is no longer in the calendar: you deleted it, and it is not added again.
   */
  upsertEvent(calendarId: string, eventId: string | null, event: ChargeEvent): Promise<string | null>;
  /** An event already gone is not an error. */
  deleteEvent(eventId: string): Promise<void>;
}

// Keeps this phone's reminders and calendar events equal to the plan (SPEC.md section 15, ADR 0003).
// `subscription_device` holds what was last set, so a run with nothing new sets and writes nothing.
import { dayKeyOf } from '@/lib/period';
import { CalendarGoneError } from '@/repositories/calendar';
import type { ReminderNotification } from '@/repositories/reminders';
import type { ChargeOnDevice, LocalDate, ScheduledReminder, Subscription } from '@/types/subscriptions';

import type { Repositories, ServiceDeps } from './index';
import { planReminders } from './reminder-plan';
import { upcomingCharges } from './subscription-dates';
import { chargeEvent, reminderText } from './subscription-text';

const emptyRow = (subscriptionId: string, chargeOn: LocalDate): ChargeOnDevice => ({ subscriptionId, chargeOn, reminders: [], missedAt: null, eventId: null, event: null, eventGone: false });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class SubscriptionDevice {
  constructor(
    private readonly repos: Pick<Repositories, 'subscriptionDevice' | 'reminders' | 'calendar'>,
    private readonly deps: Pick<ServiceDeps, 'clock' | 'settings'>,
  ) {}

  /**
   * Makes the phone hold what `subscription` needs. Null: it was deleted, so nothing. `rearm` sets
   * every reminder again even when unchanged, because Android drops alarms at a force stop or when
   * their permission changes. Reminders come first: a calendar failure never costs a reminder.
   */
  async sync(id: string, subscription: Subscription | null, { rearm = false } = {}): Promise<void> {
    const now = this.deps.clock.now();
    const today = dayKeyOf(now);
    const saved = await this.repos.subscriptionDevice.list(id);
    const charges = subscription ? upcomingCharges(subscription, today) : [];
    const checked = await this.checkMissed(saved, now, (on) => subscription !== null && charges.some((c) => c.on === on) && !isKept(subscription, on));

    const planned = subscription ? this.withText(subscription, await this.plan(subscription, now), charges) : [];
    // The charge date changed: the new date takes the old one's event, which then moves in place. An
    // event you deleted says nothing about another date.
    const spare = checked.filter((row) => row.eventId !== null && row.chargeOn >= today && !charges.some((c) => c.on === row.chargeOn));
    const rows = charges.map(({ on }): ChargeOnDevice => {
      const row = checked.find((r) => r.chargeOn === on) ?? moved(spare.shift(), on) ?? emptyRow(id, on);
      const past = row.reminders.filter((r) => r.at <= now);
      const missedAt = subscription && isKept(subscription, on) ? null : row.missedAt;
      return { ...row, missedAt, reminders: [...past, ...planned.filter((p) => p.chargeOn === on).map(toScheduled)] };
    });

    const upcoming = (list: ChargeOnDevice[]) => list.flatMap((r) => r.reminders).filter((r) => r.at > now);
    if ((rearm && (rows.length > 0 || saved.length > 0)) || !same(upcoming(saved), upcoming(rows))) await this.repos.reminders.replace(id, planned);

    const changed = rows.filter((row) => !saved.some((s) => same(s, row)));
    if (changed.length > 0) await this.repos.subscriptionDevice.save(changed, now);
    if (subscription) await this.syncEvents(subscription, rows, charges, now);
    await this.dropRows(id, saved.filter((s) => !rows.some((r) => r.chargeOn === s.chargeOn)), rows, now);
  }

  private async plan(subscription: Subscription, now: string) {
    return planReminders(subscription, { alarmThreshold: await this.deps.settings.get('alarmThreshold') }, now);
  }

  private withText(subscription: Subscription, planned: ReturnType<typeof planReminders>, charges: { on: LocalDate; trialEnd: boolean }[]): ReminderNotification[] {
    return planned.map((p) => ({
      id: `${subscription.id}:${p.at}`,
      chargeOn: p.chargeOn,
      at: p.at,
      alarm: p.alarm,
      final: p.final,
      ...reminderText(subscription, p, charges.some((c) => c.on === p.chargeOn && c.trialEnd)),
    }));
  }

  /** Marks each reminder whose time passed as checked, and the charge as missed when one never showed. */
  private async checkMissed(rows: ChargeOnDevice[], now: string, matters: (on: LocalDate) => boolean): Promise<ChargeOnDevice[]> {
    const passed = rows.flatMap((r) => r.reminders).filter((r) => r.at <= now && !r.checked);
    if (passed.length === 0) return rows;
    const lost = new Set(await this.repos.reminders.unfired(passed.map(({ id, at }) => ({ id, at }))));
    return rows.map((row) => {
      const missed = matters(row.chargeOn) ? row.reminders.filter((r) => lost.has(r.id)).map((r) => r.at) : [];
      return { ...row, missedAt: missed.at(-1) ?? row.missedAt, reminders: row.reminders.map((r) => (r.at <= now ? { ...r, checked: true } : r)) };
    });
  }

  /**
   * `writeEvents`, for a calendar still on the phone. One that was removed took its events with it:
   * the backup turns off, so Settings shows Off, and the next runs clear what the rows held.
   */
  private async syncEvents(subscription: Subscription, rows: ChargeOnDevice[], charges: { on: LocalDate; trialEnd: boolean }[], now: string): Promise<void> {
    try {
      await this.writeEvents(subscription, rows, charges, now);
    } catch (error) {
      if (!(error instanceof CalendarGoneError)) throw error;
      await this.deps.settings.set('calendarBackup', false);
      await this.deps.settings.set('calendarId', null);
    }
  }

  /** Adds, changes and removes the events of the planned charges. Each write is saved at once, so none is added twice. */
  private async writeEvents(subscription: Subscription, rows: ChargeOnDevice[], charges: { on: LocalDate; trialEnd: boolean }[], now: string): Promise<void> {
    const { calendar, subscriptionDevice } = this.repos;
    const [backup, calendarId] = await Promise.all([this.deps.settings.get('calendarBackup'), this.deps.settings.get('calendarId')]);
    if (!backup && rows.every((r) => r.eventId === null && !r.eventGone)) return;
    if ((await calendar.permission()) !== 'granted') return;
    for (const row of rows) {
      if (!backup || calendarId === null) {
        if (row.eventId === null && !row.eventGone) continue;
        if (row.eventId !== null) await calendar.deleteEvent(row.eventId);
        await subscriptionDevice.save([{ ...row, eventId: null, event: null, eventGone: false }], now);
        continue;
      }
      const trialEnd = charges.some((c) => c.on === row.chargeOn && c.trialEnd);
      const event = chargeEvent(subscription, row.chargeOn, { trialEnd, quiet: !subscription.remindersOn || isKept(subscription, row.chargeOn) });
      if (row.eventGone || same(row.event, event)) continue;
      const eventId = await calendar.upsertEvent(calendarId, row.eventId, event);
      await subscriptionDevice.save([{ ...row, eventId, event: eventId === null ? null : event, eventGone: eventId === null }], now);
    }
  }

  /**
   * Charges no longer planned. One still to come loses its event, unless another charge took it. The
   * event of a charge that passed stays in the calendar as history. While calendar access is taken
   * back, the row stays with its event id, so a later run can still remove the event.
   */
  private async dropRows(id: string, gone: ChargeOnDevice[], rows: ChargeOnDevice[], now: string): Promise<void> {
    if (gone.length === 0) return;
    const { calendar, subscriptionDevice } = this.repos;
    const taken = new Set(rows.map((r) => r.eventId));
    const withEvent = gone.filter((r) => r.chargeOn >= dayKeyOf(now) && r.eventId !== null && !taken.has(r.eventId));
    const allowed = withEvent.length === 0 || (await calendar.permission()) === 'granted';
    if (allowed) for (const { eventId } of withEvent) await calendar.deleteEvent(eventId!);
    const waiting = allowed ? [] : withEvent;
    const stale = waiting.filter((r) => r.reminders.length > 0 || r.missedAt !== null).map((r) => ({ ...r, reminders: [], missedAt: null }));
    if (stale.length > 0) await subscriptionDevice.save(stale, now);
    await subscriptionDevice.remove(id, gone.filter((r) => !waiting.includes(r)).map((r) => r.chargeOn));
  }
}

const isKept = (subscription: Subscription, on: LocalDate) => subscription.keptChargeOn !== null && on <= subscription.keptChargeOn;
const toScheduled = ({ id, at, alarm, title, body }: ReminderNotification): ScheduledReminder => ({ id, at, alarm, title, body, checked: false });
/** A row for a charge that moved to `on`: it keeps its event, not its reminders. */
const moved = (row: ChargeOnDevice | undefined, on: LocalDate): ChargeOnDevice | undefined => row && { ...row, chargeOn: on, reminders: [], missedAt: null };

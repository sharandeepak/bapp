// SPEC.md section 15, Subscriptions: paid plans and free trials you add by hand, and a reminder
// before each charge until you answer. Finding plans in bank messages comes later: it would add
// subscriptions with `source: 'detected'` through the same `add`.
import { addDays, atTime, daysBetween } from '@/lib/days';
import { dayKeyOf, periodKeyOf } from '@/lib/period';
import { DuplicateExpectedChargeError } from '@/repositories/entries';
import type { SubscriptionPatch } from '@/repositories/subscriptions';
import type { PermissionState } from '@/types/device';
import { ENTRY_PAGE_SIZE, type Entry, type Verification, type Paise, type Wallet } from '@/types/ledger';
import type { CancelChecks, DeviceCalendar, LocalDate, ReminderAnswer, ReminderHealth, ReminderHealthFix, ReminderOffset, Subscription, SubscriptionInput } from '@/types/subscriptions';

import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { planReminders } from './reminder-plan';
import type { RepeatingJob } from './repeating-job';
import { chargeDayOf, nextChargeDate, upcomingCharges } from './subscription-dates';
import { SubscriptionDevice } from './subscription-device';
import { checkInput, checkReminders, SubscriptionError } from './subscription-form';
import { chargeDebit, chargeWindow } from './subscription-match';
import { monthlyCost, reminderTrack, sortItems, subscriptionItem, type ReminderTrack, type SubscriptionItem } from './subscription-view';

/** A charge with no debit this many days after its date is written as expected. */
const EXPECTED_AFTER_DAYS = 3;
/** How long an expected charge looks for its real debit. */
const RECONCILE_DAYS = 35;

export type ReminderWarning = 'notifications' | 'alarms';

export type SubscriptionsOverview = {
  today: LocalDate;
  live: SubscriptionItem[];
  stopped: SubscriptionItem[];
  /** The soonest live plan that still needs an answer. */
  upNext: SubscriptionItem | null;
  /** Up next had a reminder that could not show: when it was due. */
  missedAt: string | null;
  monthlyCost: Paise;
  /** Why reminders may not come, or null. */
  warning: ReminderWarning | null;
  /** For the Month and Spend views (`subscription-view.ts`). */
  subscriptions: Subscription[];
  charges: Entry[];
};

export type SubscriptionCharge = {
  entryId: string;
  on: LocalDate;
  amount: Paise;
  verification: Verification | null;
  refunded: boolean;
  /** How much more than the charge before it, or 0. */
  up: Paise;
};

export type SubscriptionDetail = {
  subscription: Subscription;
  item: SubscriptionItem;
  wallet: Wallet | null;
  track: ReminderTrack | null;
  charges: SubscriptionCharge[];
  /** Paid so far. A refunded charge does not count. */
  total: Paise;
  /** The calendar its charges go to, or null while the backup is off. */
  calendarName: string | null;
};

/** What to ask after a save, in this order. */
export type AfterSave = { askCalendar: boolean };

const NOT_FOUND = "This subscription doesn't exist any more.";

export class SubscriptionService {
  private readonly writes: LedgerWrites;
  private readonly device: SubscriptionDevice;
  private steps: Promise<void> = Promise.resolve();
  /** The alarm permission at the last sync. Android drops exact alarms when it changes. */
  private alarmState: PermissionState | null = null;

  constructor(
    private readonly repos: Repositories,
    private readonly deps: ServiceDeps,
    private readonly job: Pick<RepeatingJob, 'refresh'>,
  ) {
    this.writes = new LedgerWrites(repos, deps);
    this.device = new SubscriptionDevice(repos, deps);
  }

  /** The Subscriptions tab. */
  async overview(): Promise<SubscriptionsOverview> {
    const today = this.today();
    const [subscriptions, charges] = await Promise.all([this.repos.subscriptions.list(), this.repos.entries.listCharges()]);
    const { live, stopped } = sortItems(subscriptions, today);
    const upNext = live.find((i) => !i.kept) ?? null;
    const rows = upNext ? await this.repos.subscriptionDevice.list(upNext.id) : [];
    return {
      today, live, stopped, upNext, subscriptions, charges,
      missedAt: rows.find((r) => r.chargeOn === upNext?.chargeOn)?.missedAt ?? null,
      monthlyCost: monthlyCost(subscriptions),
      warning: await this.warningFor(subscriptions),
    };
  }

  /** One subscription's screen. Throws `SubscriptionError('not-found')`. */
  async get(id: string): Promise<SubscriptionDetail> {
    const subscription = await this.mustGet(id);
    const [wallet, entries, alarmThreshold, calendarName] = await Promise.all([
      this.repos.wallets.get(subscription.walletId),
      this.repos.entries.listCharges(id),
      this.deps.settings.get('alarmThreshold'),
      this.calendarName(),
    ]);
    const charges = entries
      .map((e) => ({ entryId: e.id, on: e.subscription!.chargeOn, amount: e.amount, verification: e.verification, refunded: e.status === 'cancelled' }))
      .sort((a, b) => (a.on > b.on ? -1 : 1))
      .map((charge, i, all): SubscriptionCharge => ({ ...charge, up: i + 1 < all.length ? Math.max(0, charge.amount - all[i + 1].amount) : 0 }));
    return {
      subscription,
      item: subscriptionItem(subscription, this.today()),
      wallet, charges, calendarName,
      track: reminderTrack(subscription, alarmThreshold, this.deps.clock.now()),
      total: charges.filter((c) => !c.refunded).reduce((sum, c) => sum + c.amount, 0),
    };
  }

  /** Adds a subscription and sets its reminders. Returns its id. Call `askPermissions` after. */
  async add(input: SubscriptionInput): Promise<string> {
    checkInput(input, this.today());
    return this.run(async () => {
      const id = this.deps.ids.next();
      const now = this.deps.clock.now();
      const subscription: Subscription = {
        ...(await this.fields(input)),
        id, chargeDay: chargeDayOf(input.nextChargeOn, input.cycle),
        reminders: input.reminders ?? (await this.deps.settings.get('subscriptionReminders')),
        remindersOn: true, keptChargeOn: null, cancelledAt: null, cancelChecks: null, source: 'manual', createdAt: now, updatedAt: now,
      };
      await this.repos.subscriptions.insert(subscription, now);
      await this.changed(id);
      return id;
    });
  }

  /**
   * Edits every field of the form. A new charge date or cycle starts a new schedule, so "Keep it" no
   * longer holds. A cancelled one stays cancelled. Throws `SubscriptionError`.
   */
  async edit(id: string, input: SubscriptionInput): Promise<void> {
    return this.run(async () => {
      const saved = await this.mustGet(id);
      checkInput(input, this.today(), saved.nextChargeOn);
      const fields = await this.fields(input);
      const rescheduled = input.nextChargeOn !== saved.nextChargeOn || input.cycle !== saved.cycle;
      await this.patch(id, {
        ...fields,
        state: saved.state === 'cancelled' ? 'cancelled' : fields.state,
        reminders: input.reminders ?? saved.reminders,
        ...(rescheduled ? { chargeDay: chargeDayOf(input.nextChargeOn, input.cycle), keptChargeOn: null } : null),
      });
    });
  }

  /** Deletes a subscription added by mistake, with its reminders and events. Its charges stay in their wallets. */
  async remove(id: string): Promise<void> {
    return this.run(async () => {
      await this.mustGet(id);
      await this.repos.subscriptions.softDelete(id, this.deps.clock.now());
      await this.changed(id);
    });
  }

  /** "Keep it": no more reminders for this charge. The next one is asked about again. */
  async keep(id: string, chargeOn?: LocalDate): Promise<void> {
    return this.run(async () => {
      const subscription = await this.mustGet(id);
      const on = chargeOn ?? upcomingCharges(subscription, this.today(), 1)[0]?.on;
      // An answer to a charge that passed, or to a stopped plan, has nothing left to keep.
      if (on !== undefined && on >= this.today() && subscription.state !== 'cancelled' && (subscription.keptChargeOn ?? '') < on) await this.patch(id, { keptChargeOn: on });
    });
  }

  /** "I cancelled it": stops every reminder. UPI AutoPay has two steps to tick, passed in or left open. */
  async cancel(id: string, checks: CancelChecks = { merchant: false, autopay: false }): Promise<void> {
    return this.run(async () => {
      const subscription = await this.mustGet(id);
      if (subscription.state === 'cancelled') return;
      await this.patch(id, { state: 'cancelled', cancelledAt: this.deps.clock.now(), cancelChecks: subscription.payMethod === 'upi_autopay' ? checks : null });
    });
  }

  /** Ticks the steps of a cancelled UPI AutoPay plan. */
  async setChecks(id: string, checks: CancelChecks): Promise<void> {
    return this.run(async () => {
      if ((await this.mustGet(id)).state !== 'cancelled') throw new SubscriptionError('not-allowed', 'Only a cancelled subscription has these steps.');
      await this.patch(id, { cancelChecks: checks });
    });
  }

  /** You subscribed again. It keeps its history and goes on from its next charge date from today. */
  async restart(id: string): Promise<void> {
    return this.run(async () => {
      const saved = await this.mustGet(id);
      if (saved.state !== 'cancelled') return;
      const state = saved.trialEndsOn !== null && saved.trialEndsOn >= this.today() ? 'trial' : 'active';
      const [next] = upcomingCharges({ ...saved, state }, this.today(), 1);
      await this.patch(id, { state, nextChargeOn: next.on, cancelledAt: null, cancelChecks: null, keptChargeOn: null });
    });
  }

  /** The "Remind me" switch. */
  async setReminders(id: string, on: boolean): Promise<void> {
    return this.run(async () => {
      await this.mustGet(id);
      await this.patch(id, { remindersOn: on });
    });
  }

  /** A button tapped on a reminder. A subscription deleted since is ignored. "Remind me tomorrow" only clears it: the next one is set. */
  async answer({ subscriptionId, chargeOn, answer }: ReminderAnswer): Promise<void> {
    if (!(await this.repos.subscriptions.get(subscriptionId))) return;
    if (answer === 'keep') await this.keep(subscriptionId, chargeOn);
    if (answer === 'cancelled') await this.cancel(subscriptionId);
    if (answer === 'tomorrow') await this.repos.reminders.dismiss(subscriptionId);
  }

  /**
   * Runs on start, on foreground, after new entries and in each background wake. A run with nothing
   * new writes nothing. It moves each subscription past the charges that happened, writes expected
   * charges, and makes the phone's reminders and events follow. `rearm`: bapp started, so every
   * reminder is set again (ADR 0003).
   */
  async catchUp({ rearm = false } = {}): Promise<void> {
    return this.run(async () => {
      const [subscriptions, rows] = await Promise.all([this.repos.subscriptions.list(), this.repos.subscriptionDevice.list()]);
      if (subscriptions.length === 0 && rows.length === 0) return;
      const wallets = new Set<string>();
      let moved = false;
      for (const subscription of subscriptions) {
        if (subscription.state === 'cancelled') continue;
        if (await this.advance(subscription, wallets)) moved = true;
      }
      if (await this.reconcile(subscriptions, wallets)) moved = true;

      const alarms = await this.repos.reminders.alarmPermission();
      const rearmAll = rearm || (this.alarmState !== null && this.alarmState !== alarms);
      this.alarmState = alarms;
      const current = new Map((await this.repos.subscriptions.list()).map((s) => [s.id, s]));
      for (const id of new Set([...current.keys(), ...rows.map((r) => r.subscriptionId)])) await this.device.sync(id, current.get(id) ?? null, { rearm: rearmAll });
      await this.job.refresh();

      if (wallets.size > 0) this.deps.events.emit({ type: 'entries-changed', walletIds: [...wallets] });
      const before = JSON.stringify(rows);
      if (moved || JSON.stringify(await this.repos.subscriptionDevice.list()) !== before) this.deps.events.emit({ type: 'subscriptions-changed' });
    });
  }

  /**
   * After a save: Android's notification prompt for the first subscription, then its "Alarms &
   * reminders" page for the first one that rings. Each is asked once. Returns whether to ask about
   * the calendar.
   */
  async askPermissions(id: string): Promise<AfterSave> {
    const { reminders, calendar } = this.repos;
    const subscription = await this.repos.subscriptions.get(id);
    if (subscription?.remindersOn && subscription.reminders.length > 0) {
      if ((await reminders.permission()) === 'undetermined') await reminders.requestPermission();
      if ((await this.rings(subscription)) && !(await this.deps.settings.get('alarmsAsked')) && isOff(await reminders.alarmPermission())) {
        await this.deps.settings.set('alarmsAsked', true);
        await reminders.requestAlarmPermission();
      }
      await this.catchUp();
      this.deps.events.emit({ type: 'subscriptions-changed' });
    }
    const [asked, on, access] = await Promise.all([this.deps.settings.get('calendarAsked'), this.deps.settings.get('calendarBackup'), calendar.permission()]);
    return { askCalendar: !asked && !on && access !== 'unavailable' };
  }

  /** Settings > Subscriptions > Reminder health. */
  async health(): Promise<ReminderHealth> {
    const [notifications, alarms] = await Promise.all([this.repos.reminders.permission(), this.repos.reminders.alarmPermission()]);
    const read = (state: PermissionState) => (state === 'granted' ? 'ok' : state === 'unavailable' ? 'unavailable' : 'off');
    return { notifications: read(notifications), alarms: read(alarms) };
  }

  /** The Fix button. Opens the Android page when the prompt is no longer allowed, then sets the reminders again. */
  async fixHealth(kind: ReminderHealthFix): Promise<ReminderHealth> {
    const { reminders, deviceSettings } = this.repos;
    if (kind === 'battery') await deviceSettings.openBatterySettings();
    if (kind === 'alarms') await reminders.requestAlarmPermission();
    if (kind === 'notifications') {
      const before = await reminders.permission();
      if (before === 'denied') await deviceSettings.openAppInfo();
      else await reminders.requestPermission();
    }
    await this.catchUp({ rearm: true });
    this.deps.events.emit({ type: 'subscriptions-changed' });
    return this.health();
  }

  /** Why reminders may not come, for the warning on Home and on the tab. */
  async warning(): Promise<ReminderWarning | null> {
    return this.warningFor(await this.repos.subscriptions.list());
  }

  /** Asks for calendar access, then lists the calendars bapp can add to. Throws `SubscriptionError('not-allowed')`. */
  async calendars(): Promise<DeviceCalendar[]> {
    if ((await this.repos.calendar.requestPermission()) !== 'granted') throw new SubscriptionError('not-allowed', 'Allow calendar access for bapp in Android settings.');
    return this.repos.calendar.listWritable();
  }

  /** Turns the calendar backup on in `calendarId`, or off with null. Moves the events when the calendar changes. */
  async setCalendar(calendarId: string | null): Promise<void> {
    const { settings } = this.deps;
    return this.run(async () => {
      await settings.set('calendarAsked', true);
      if (calendarId !== (await settings.get('calendarId')) || !(await settings.get('calendarBackup'))) {
        await settings.set('calendarBackup', false);
        await this.syncAll();
      }
      await settings.set('calendarId', calendarId);
      await settings.set('calendarBackup', calendarId !== null);
      await this.syncAll();
      this.deps.events.emit({ type: 'subscriptions-changed' });
    });
  }

  /** "Not now" on the calendar question. The switch stays in Settings. */
  skipCalendar(): Promise<void> {
    return this.deps.settings.set('calendarAsked', true);
  }

  /** Settings: the reminders a new subscription starts with. Those already added keep theirs. */
  async setDefaultReminders(reminders: ReminderOffset[]): Promise<void> {
    checkReminders(reminders);
    await this.deps.settings.set('subscriptionReminders', reminders);
  }

  /** Settings: a charge of this much or more rings as an alarm. */
  async setAlarmThreshold(amount: Paise): Promise<void> {
    if (!Number.isSafeInteger(amount) || amount < 0) throw new SubscriptionError('invalid', 'Enter an amount.');
    return this.run(async () => {
      await this.deps.settings.set('alarmThreshold', amount);
      await this.syncAll();
      this.deps.events.emit({ type: 'subscriptions-changed' });
    });
  }

  /** Reset app: drops every subscription with its reminders and events. Settings go back with the others. */
  async reset(): Promise<void> {
    return this.run(async () => {
      for (const { id } of await this.repos.subscriptions.list()) {
        await this.repos.subscriptions.softDelete(id, this.deps.clock.now());
        await this.changed(id);
      }
      await this.repos.subscriptionDevice.clear();
    });
  }

  private today(): LocalDate {
    return dayKeyOf(this.deps.clock.now());
  }

  /** One change at a time: a tap on a reminder and a catch-up never interleave. */
  private run<T>(step: () => Promise<T>): Promise<T> {
    const next = this.steps.then(step, step);
    this.steps = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async mustGet(id: string): Promise<Subscription> {
    const subscription = await this.repos.subscriptions.get(id);
    if (!subscription) throw new SubscriptionError('not-found', NOT_FOUND);
    return subscription;
  }

  /** The columns the form sets, the same for add and edit. */
  private async fields(input: SubscriptionInput) {
    return {
      name: input.name.trim(),
      serviceKey: input.serviceKey,
      state: input.trial ? ('trial' as const) : ('active' as const),
      price: input.price,
      cycle: input.cycle,
      nextChargeOn: input.nextChargeOn,
      trialEndsOn: input.trial ? input.nextChargeOn : null,
      payMethod: input.payMethod,
      upiApp: input.payMethod === 'upi_autopay' ? input.upiApp : null,
      walletId: (await this.walletFor(input.walletId)).id,
    };
  }

  /** The wallet itself, or "Other" when none was picked or it is archived. */
  private async walletFor(id: string | null): Promise<Wallet> {
    const wallet = id === null ? null : await this.repos.wallets.get(id);
    if (wallet && wallet.archivedAt === null) return wallet;
    const other = (await this.repos.wallets.list()).find((w) => w.isSystem);
    if (!other) throw new SubscriptionError('not-found', 'Pick a wallet.');
    return other;
  }

  private async patch(id: string, patch: SubscriptionPatch): Promise<void> {
    await this.repos.subscriptions.update(id, patch, this.deps.clock.now());
    await this.changed(id);
  }

  /**
   * The subscription is saved: the phone follows. A reminder or calendar that could not be set does
   * not undo the save, so it is reported on its own (`reminders-failed`) and catch-up tries again.
   */
  private async changed(id: string): Promise<void> {
    try {
      const subscription = await this.repos.subscriptions.get(id);
      await this.device.sync(id, subscription);
      const answered = !subscription || subscription.state === 'cancelled' || !subscription.remindersOn || subscription.keptChargeOn !== null;
      if (answered) await this.repos.reminders.dismiss(id);
      await this.job.refresh();
    } catch (error) {
      this.deps.events.emit({ type: 'reminders-failed', error: error instanceof Error ? error : new Error(String(error)) });
    }
    this.deps.events.emit({ type: 'subscriptions-changed' });
  }

  private async syncAll(): Promise<void> {
    for (const subscription of await this.repos.subscriptions.list()) await this.device.sync(subscription.id, subscription);
  }

  /**
   * Moves one subscription past each charge that is over: a debit bapp has for it is linked, and
   * after 3 days without one an expected charge is written. Returns whether it changed.
   */
  private async advance(saved: Subscription, wallets: Set<string>): Promise<boolean> {
    const today = this.today();
    let current = saved;
    let changed = false;
    const recorded = new Set((await this.repos.entries.listCharges(saved.id)).map((e) => e.subscription!.chargeOn));
    if (current.state === 'trial' && current.trialEndsOn !== null && current.trialEndsOn < today) {
      await this.repos.subscriptions.update(saved.id, { state: 'active' }, this.deps.clock.now());
      current = { ...current, state: 'active' };
      changed = true;
    }
    for (;;) {
      const on = current.nextChargeOn;
      const next: SubscriptionPatch = { nextChargeOn: nextChargeDate(on, current.cycle, current.chargeDay) };
      const late = daysBetween(on, today);
      if (recorded.has(on)) await this.repos.subscriptions.update(saved.id, next, this.deps.clock.now());
      else {
        // A trial has no charge before its end, and a small debit then only sets up the AutoPay.
        const debit = late < (current.state === 'trial' ? 0 : -EXPECTED_AFTER_DAYS) ? null : await this.debitFor(current, on);
        if (debit) {
          await this.writes.linkCharge(saved.id, next, debit.id, on);
          wallets.add(debit.walletId);
        } else if (late >= EXPECTED_AFTER_DAYS) wallets.add(await this.writeExpected(current, on, next));
        else return changed;
      }
      current = { ...current, nextChargeOn: next.nextChargeOn! };
      changed = true;
    }
  }

  private async debitFor(subscription: Subscription, chargeOn: LocalDate): Promise<Entry | null> {
    const debits: Entry[] = [];
    let cursor: string | null = null;
    do {
      const page = await this.repos.entries.list({ direction: 'out', ...chargeWindow(chargeOn), limit: ENTRY_PAGE_SIZE, cursor });
      debits.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return chargeDebit(subscription, chargeOn, debits);
  }

  /** Returns the wallet it went to. */
  private async writeExpected(subscription: Subscription, chargeOn: LocalDate, next: SubscriptionPatch): Promise<string> {
    const wallet = await this.walletFor(subscription.walletId);
    const occurredAt = atTime(chargeOn, '12:00');
    const periodKey = periodKeyOf(occurredAt);
    const { overspend } = await this.writes.checkSpend(wallet, subscription.price, periodKey);
    try {
      await this.writes.addExpectedCharge(subscription.id, next, {
        walletId: wallet.id, status: 'confirmed', amount: subscription.price, periodKey, occurredAt, resolvedAt: this.deps.clock.now(),
        source: 'subscription', verification: 'auto', merchantName: subscription.name, overspend, subscription: { id: subscription.id, chargeOn },
      });
    } catch (error) {
      // It was written before, then deleted by you: move on without it.
      if (!(error instanceof DuplicateExpectedChargeError)) throw error;
      await this.repos.subscriptions.update(subscription.id, next, this.deps.clock.now());
    }
    return wallet.id;
  }

  /**
   * A debit that reached bapp after its expected charge was written (a late SMS, or one you just
   * placed from To review) takes its place, so one charge makes one entry. The link comes first: if
   * bapp stops in between, the next run sees both and removes the expected one.
   */
  private async reconcile(subscriptions: Subscription[], wallets: Set<string>): Promise<boolean> {
    const since = addDays(this.today(), -RECONCILE_DAYS);
    const charges = await this.repos.entries.listCharges();
    let changed = false;
    for (const expected of charges) {
      const link = expected.subscription!;
      const subscription = subscriptions.find((s) => s.id === link.id);
      if (!subscription || expected.source !== 'subscription' || expected.verification !== 'auto' || expected.status !== 'confirmed' || link.chargeOn < since) continue;
      const linked = charges.find((e) => e.source !== 'subscription' && e.subscription?.id === link.id && e.subscription.chargeOn === link.chargeOn);
      const debit = linked ?? (await this.debitFor({ ...subscription, price: expected.amount }, link.chargeOn));
      if (!debit) continue;
      if (!linked) await this.repos.entries.update(debit.id, { subscription: link }, this.deps.clock.now());
      await this.writes.remove(expected.id);
      wallets.add(debit.walletId).add(expected.walletId);
      changed = true;
    }
    return changed;
  }

  private async rings(subscription: Subscription): Promise<boolean> {
    const alarmThreshold = await this.deps.settings.get('alarmThreshold');
    return planReminders(subscription, { alarmThreshold }, this.deps.clock.now()).some((r) => r.alarm);
  }

  private async warningFor(subscriptions: Subscription[]): Promise<ReminderWarning | null> {
    const reminding = subscriptions.filter((s) => s.state !== 'cancelled' && s.remindersOn && s.reminders.length > 0);
    if (reminding.length === 0) return null;
    const { notifications, alarms } = await this.health();
    if (notifications === 'off') return 'notifications';
    if (alarms !== 'off') return null;
    for (const subscription of reminding) if (await this.rings(subscription)) return 'alarms';
    return null;
  }

  private async calendarName(): Promise<string | null> {
    const [on, id] = await Promise.all([this.deps.settings.get('calendarBackup'), this.deps.settings.get('calendarId')]);
    if (!on || id === null) return null;
    if ((await this.repos.calendar.permission()) !== 'granted') return 'No calendar access';
    return (await this.repos.calendar.listWritable()).find((c) => c.id === id)?.name ?? 'Calendar removed';
  }
}

const isOff = (state: PermissionState) => state !== 'granted' && state !== 'unavailable';

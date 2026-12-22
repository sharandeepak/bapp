// SPEC.md section 15. Runs in India (UTC+5:30). The memory reminders and calendar hold what the
// phone would hold, and the tests read that.
import { MemoryCalendarRepository } from '@/repositories/calendar/memory';
import { entry } from '@/repositories/entries/contract';
import { MemoryRemindersRepository } from '@/repositories/reminders/memory';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { memoryRepositories } from '@/testing/services';
import type { Entry, Wallet } from '@/types/ledger';
import type { PermissionState } from '@/types/device';
import type { SubscriptionInput } from '@/types/subscriptions';

import { movableClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';

const RUPEE = 100;
const ist = (day: string, time = '10:00') => new Date(`${day}T${time}:00+05:30`).toISOString();
const START = ist('2026-12-01');
const wallet = (id: string, over: Partial<Wallet> = {}): Wallet => ({
  id, name: id, icon: '*', colorKey: 'lavender', categoryTag: null, monthlyAmount: 0, unusedMoney: 'expire', period: 'monthly', isSystem: false, sortOrder: 0, archivedAt: null, ...over,
});
const NETFLIX: SubscriptionInput = { name: 'Netflix', serviceKey: 'netflix', price: 149 * RUPEE, cycle: 'monthly', nextChargeOn: '2026-12-16', trial: false, payMethod: 'card', upiApp: null, walletId: 'fun', reminders: null };
const AUTOPAY: Partial<SubscriptionInput> = { payMethod: 'upi_autopay', upiApp: 'gpay' };
const debit = (id: string, day: string, over: Partial<Entry> = {}): Entry =>
  entry(id, { walletId: 'food', amount: 149 * RUPEE, occurredAt: ist(day), periodKey: day.slice(0, 7), merchantName: 'NETFLIX', source: 'sms', verification: 'sms', ...over });

async function setup({ now = START, reminders = new MemoryRemindersRepository('granted', 'granted'), calendar = new MemoryCalendarRepository('granted'), smsInbox = new MemorySmsInboxRepository() } = {}) {
  const clock = movableClock(now);
  const repos = { ...memoryRepositories(), reminders, calendar, smsInbox };
  for (const w of [wallet('fun'), wallet('food', { sortOrder: 1 }), wallet('old', { archivedAt: START }), wallet('other', { name: 'Other', isSystem: true, sortOrder: 9 })]) await repos.wallets.insert(w, START);
  const ids = sequentialIds();
  /** A new JS process on the same phone. */
  const build = () => createServices(repos, { clock, ids });
  const services = build();
  const events: AppEvent[] = [];
  services.events.subscribe((e) => events.push(e));
  const subs = services.subscriptions;
  const add = (over: Partial<SubscriptionInput> = {}) => subs.add({ ...NETFLIX, ...over });
  const get = async (id: string) => (await repos.subscriptions.get(id))!;
  /** "12-13 09:00" for each reminder still to come, "!" when it rings. The fake keeps those that fired. */
  const set = (id: string) =>
    (reminders.scheduled.get(id) ?? []).filter((r) => r.at > clock.now()).map((r) => {
      const local = new Date(Date.parse(r.at) + 5.5 * 3_600_000).toISOString();
      return `${local.slice(5, 10)} ${local.slice(11, 16)}${r.alarm ? '!' : ''}`;
    });
  const eventList = () => [...calendar.events.values()].map((e) => `${e.day} ${e.title} [${e.alertMinutes.join(' ')}]`).sort();
  const charges = async (id: string) => (await repos.entries.listCharges(id)).map((e) => `${e.subscription!.chargeOn} ${e.source} ${e.walletId} ${e.amount / RUPEE}`);
  return { clock, repos, reminders, calendar, services, subs, build, events, add, get, set, eventList, charges };
}

const DEC = ['12-13 09:00', '12-14 09:00', '12-15 20:00'];
const JAN = ['01-13 09:00', '01-14 09:00', '01-15 20:00'];

describe('SubscriptionService: add and edit', () => {
  it('saves the form, with the default reminders, and sets both charges on the phone', async () => {
    const s = await setup();
    const id = await s.add({ name: '  Netflix ' });
    expect(await s.get(id)).toMatchObject({
      name: 'Netflix', state: 'active', chargeDay: 16, trialEndsOn: null, walletId: 'fun', remindersOn: true, source: 'manual',
      reminders: [{ daysBefore: 3, time: '09:00' }, { daysBefore: 1, time: '20:00' }],
    });
    expect(s.set(id)).toEqual([...DEC, ...JAN]);
    expect(s.reminders.scheduled.get(id)![0]).toMatchObject({ title: 'Netflix renews in 3 days', body: '₹149 on 16 Dec by card. Keep it?' });
    expect(s.repos.backgroundJobs.repeatMs).toBe(12 * 3_600_000);
    expect(s.events.map((e) => e.type)).toEqual(['subscriptions-changed']);
  });

  it("marks each charge's last reminder, which has no \"Remind me tomorrow\"", async () => {
    const s = await setup();
    const id = await s.add();
    expect(s.reminders.scheduled.get(id)!.map((r) => r.final)).toEqual([false, false, true, false, false, true]);
  });

  it('a trial ends on its date, and its last reminder rings', async () => {
    const s = await setup();
    const id = await s.add({ ...AUTOPAY, trial: true });
    expect(await s.get(id)).toMatchObject({ state: 'trial', trialEndsOn: '2026-12-16', upiApp: 'gpay' });
    expect(s.set(id)).toEqual(['12-13 09:00', '12-14 09:00', '12-15 20:00!', ...JAN]);
    expect(s.reminders.scheduled.get(id)!.map((r) => r.title)).toEqual(expect.arrayContaining(['Netflix trial ends tomorrow', 'Netflix renews tomorrow']));
    expect(s.reminders.scheduled.get(id)![2].body).toBe('Then ₹149 a month from 16 Dec through AutoPay in GPay. Keep it?');
  });

  it.each<{ case: string; walletId: string | null; expected: string }>([
    { case: 'no wallet picked: Other', walletId: null, expected: 'other' },
    { case: 'an archived wallet: Other', walletId: 'old', expected: 'other' },
    { case: 'a wallet since deleted: Other', walletId: 'nope', expected: 'other' },
  ])('$case', async ({ walletId, expected }) => {
    const s = await setup();
    expect((await s.get(await s.add({ walletId }))).walletId).toBe(expected);
  });

  it('a UPI app is kept only for UPI AutoPay', async () => {
    const s = await setup();
    expect((await s.get(await s.add({ payMethod: 'card', upiApp: 'gpay' }))).upiApp).toBeNull();
  });

  it.each<{ case: string; over: Partial<SubscriptionInput>; message: string }>([
    { case: 'no name', over: { name: '  ' }, message: 'Enter a name.' },
    { case: 'a name over 40 characters', over: { name: 'x'.repeat(41) }, message: 'Keep the name to 40 characters.' },
    { case: 'no price', over: { price: 0 }, message: 'Enter a price.' },
    { case: 'a part of a paisa', over: { price: 1.5 }, message: 'Enter a price.' },
    { case: 'no charge date', over: { nextChargeOn: '' }, message: 'Pick the next charge date.' },
    { case: 'a trial with no end', over: { nextChargeOn: '', trial: true }, message: 'Pick the day the trial ends.' },
    { case: 'a day that does not exist', over: { nextChargeOn: '2027-02-30' }, message: 'Pick the next charge date.' },
    { case: 'yesterday', over: { nextChargeOn: '2026-11-30' }, message: 'Pick today or a later day.' },
    { case: '6 reminders', over: { reminders: Array(6).fill({ daysBefore: 1, time: '09:00' }) }, message: 'Set up to 5 reminders.' },
    { case: '31 days before', over: { reminders: [{ daysBefore: 31, time: '09:00' }] }, message: 'Pick a time, and a day up to 30 days before.' },
    { case: 'no such time', over: { reminders: [{ daysBefore: 1, time: '24:00' }] }, message: 'Pick a time, and a day up to 30 days before.' },
  ])('refuses $case and saves nothing', async ({ over, message }) => {
    const s = await setup();
    await expect(s.add(over)).rejects.toThrow(message);
    expect(await s.repos.subscriptions.list()).toEqual([]);
  });

  it('a charge today is allowed', async () => {
    const s = await setup();
    await expect(s.add({ nextChargeOn: '2026-12-01' })).resolves.toEqual(expect.any(String));
  });

  it('a new date moves the reminders and drops "Keep it"', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.keep(id);
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2026-12-31' });
    expect(await s.get(id)).toMatchObject({ chargeDay: 31, keptChargeOn: null });
    expect(s.set(id)).toEqual(['12-28 09:00', '12-29 09:00', '12-30 20:00', '01-28 09:00', '01-29 09:00', '01-30 20:00']);
  });

  it('an edit the day after a charge, on the date shown, still records that charge', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-17'));
    await s.subs.catchUp();
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2027-01-16', price: 199 * RUPEE });
    s.clock.set(ist('2026-12-19'));
    await s.subs.catchUp();
    expect([await s.charges(id), (await s.get(id)).nextChargeOn]).toEqual([['2026-12-16 subscription fun 199'], '2027-01-16']);
  });

  it('a new date removes the reminder showing for the old one; a new price does not', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.edit(id, { ...NETFLIX, price: 199 * RUPEE });
    expect(s.reminders.dismissed).toEqual([]);
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2026-12-10' });
    expect(s.reminders.dismissed).toEqual([id]);
  });

  it('a new cycle on the same date keeps the 31st', async () => {
    const s = await setup({ now: ist('2027-02-04') });
    const id = await s.add({ nextChargeOn: '2027-02-28' });
    await s.repos.subscriptions.update(id, { chargeDay: 31 }, START);
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2027-02-28', cycle: 'quarterly' });
    expect((await s.get(id)).chargeDay).toBe(31);
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2027-02-28', cycle: 'weekly' });
    expect((await s.get(id)).chargeDay).toBe(7);
  });

  it('an edit that leaves the date keeps the 31st through a short month, and "Keep it"', async () => {
    const s = await setup({ now: ist('2027-01-20') });
    const id = await s.add({ nextChargeOn: '2027-01-31' });
    s.clock.set(ist('2027-02-04'));
    await s.subs.catchUp();
    await s.subs.keep(id);
    await s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2027-02-28', price: 199 * RUPEE });
    expect(await s.get(id)).toMatchObject({ nextChargeOn: '2027-02-28', chargeDay: 31, keptChargeOn: '2027-02-28', price: 199 * RUPEE });
  });

  it('editing a cancelled one leaves it cancelled; a missing one is refused', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.cancel(id);
    await s.subs.edit(id, { ...NETFLIX, name: 'Netflix Basic' });
    expect(await s.get(id)).toMatchObject({ name: 'Netflix Basic', state: 'cancelled' });
    expect(s.set(id)).toEqual([]);
    await expect(s.subs.edit('nope', NETFLIX)).rejects.toThrow("This subscription doesn't exist any more.");
  });

  it('delete drops its reminders, events and job, and leaves its charges', async () => {
    const s = await setup();
    await s.subs.setCalendar('cal-google');
    const id = await s.add();
    await s.repos.entries.insert(debit('d', '2026-12-01', { subscription: { id, chargeOn: '2026-12-01' } }), START);
    await s.subs.remove(id);
    expect([await s.repos.subscriptions.get(id), s.set(id), s.eventList(), await s.repos.subscriptionDevice.list(), s.repos.backgroundJobs.repeatMs]).toEqual([null, [], [], [], null]);
    expect(await s.repos.entries.get('d')).not.toBeNull();
  });
});

describe('SubscriptionService: answers', () => {
  it('"Keep it" clears this charge only and removes the reminder showing', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.answer({ subscriptionId: id, chargeOn: '2026-12-16', answer: 'keep' });
    expect(s.set(id)).toEqual(JAN);
    expect(s.reminders.dismissed).toEqual([id]);
  });

  it('"I cancelled it" clears both charges and opens the two steps for UPI AutoPay', async () => {
    const s = await setup();
    const id = await s.add(AUTOPAY);
    await s.subs.answer({ subscriptionId: id, chargeOn: '2026-12-16', answer: 'cancelled' });
    expect(await s.get(id)).toMatchObject({ state: 'cancelled', cancelledAt: START, cancelChecks: { merchant: false, autopay: false } });
    expect([s.set(id), s.repos.backgroundJobs.repeatMs]).toEqual([[], null]);
  });

  it('"Remind me tomorrow" changes nothing: the next one is already set', async () => {
    const s = await setup();
    const id = await s.add();
    const before = await s.get(id);
    await s.subs.answer({ subscriptionId: id, chargeOn: '2026-12-16', answer: 'tomorrow' });
    expect([await s.get(id), s.set(id), s.reminders.dismissed]).toEqual([before, [...DEC, ...JAN], [id]]);
  });

  it('taps are saved, and "open" and "I cancelled it" show the subscription', async () => {
    const s = await setup();
    const id = await s.add();
    const opened: string[] = [];
    const failed: string[] = [];
    const stop = s.subs.listenForAnswers((subscriptionId) => opened.push(subscriptionId), (error) => failed.push(error.message));
    const tap = async (answer: 'keep' | 'open' | 'tomorrow' | 'cancelled') => {
      s.reminders.tap({ subscriptionId: id, chargeOn: '2026-12-16', answer });
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    await tap('tomorrow');
    await tap('keep');
    expect([(await s.get(id)).keptChargeOn, opened]).toEqual(['2026-12-16', []]);
    await tap('open');
    await tap('cancelled');
    expect([(await s.get(id)).state, opened]).toEqual(['cancelled', [id, id]]);
    s.repos.subscriptions.get = async () => {
      throw new Error('disk full');
    };
    await tap('keep');
    stop();
    await tap('keep');
    expect(failed).toEqual(['disk full']);
  });

  it.each<{ case: string; chargeOn: string }>([
    { case: 'an old reminder answered after its charge', chargeOn: '2026-11-16' },
    { case: 'a deleted subscription', chargeOn: '2026-12-16' },
    { case: 'a reminder for a date the plan no longer charges on', chargeOn: '2026-12-20' },
  ])('$case changes nothing', async ({ case: name, chargeOn }) => {
    const s = await setup();
    const id = await s.add();
    await s.subs.answer({ subscriptionId: name.startsWith('a deleted') ? 'nope' : id, chargeOn, answer: 'keep' });
    expect(s.set(id)).toEqual([...DEC, ...JAN]);
  });

  it('ticked steps are saved; a card plan has none; a second cancel keeps the first time', async () => {
    const s = await setup();
    const upi = await s.add(AUTOPAY);
    await s.subs.cancel(upi, { merchant: true, autopay: false });
    await s.subs.setChecks(upi, { merchant: true, autopay: true });
    s.clock.set(ist('2026-12-02'));
    await s.subs.cancel(upi);
    expect(await s.get(upi)).toMatchObject({ cancelledAt: START, cancelChecks: { merchant: true, autopay: true } });
    const card = await s.add();
    await expect(s.subs.setChecks(card, { merchant: true, autopay: true })).rejects.toThrow('Only a cancelled subscription has these steps.');
    await s.subs.cancel(card);
    expect((await s.get(card)).cancelChecks).toBeNull();
  });

  it.each<{ case: string; over: Partial<SubscriptionInput>; now: string; state: string; next: string }>([
    { case: 'active, months later: from today, with no charge for the gap', over: {}, now: ist('2027-03-20'), state: 'active', next: '2027-04-16' },
    { case: 'a trial still running', over: { trial: true }, now: ist('2026-12-10'), state: 'trial', next: '2026-12-16' },
    { case: 'a trial that ended meanwhile', over: { trial: true }, now: ist('2026-12-20'), state: 'active', next: '2027-01-16' },
  ])('restart: $case', async ({ over, now, state, next }) => {
    const s = await setup();
    const id = await s.add(over);
    await s.subs.cancel(id);
    s.clock.set(now);
    await s.subs.catchUp();
    await s.subs.restart(id);
    expect(await s.get(id)).toMatchObject({ state, nextChargeOn: next, cancelledAt: null, cancelChecks: null });
    expect(await s.charges(id)).toEqual([]);
    expect(s.set(id).length).toBeGreaterThan(0);
  });

  it('restarted before the next charge: one that passed just before the cancel is still recorded', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-17'));
    await s.subs.catchUp();
    await s.subs.cancel(id);
    await s.subs.restart(id);
    s.clock.set(ist('2026-12-19'));
    await s.subs.catchUp();
    expect([await s.charges(id), (await s.get(id)).nextChargeOn]).toEqual([['2026-12-16 subscription fun 149'], '2027-01-16']);
  });

  it('"Remind me" off drops the reminders and the job, on brings them back', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.setReminders(id, false);
    expect([s.set(id), s.repos.backgroundJobs.repeatMs]).toEqual([[], null]);
    await s.subs.setReminders(id, true);
    expect([s.set(id), s.repos.backgroundJobs.repeatMs]).toEqual([[...DEC, ...JAN], 12 * 3_600_000]);
  });
});

describe('SubscriptionService: catch-up', () => {
  it('bapp closed for 45 days: background wakes keep both charges ahead set', async () => {
    const s = await setup();
    const id = await s.add();
    for (let day = 1; day <= 45; day++) {
      s.clock.set(new Date(Date.parse(START) + day * 86_400_000).toISOString());
      await s.build().subscriptions.catchUp();
    }
    // 15 Jan, 10:00: the evening one for 16 Jan, then all of February's.
    expect(s.set(id)).toEqual(['01-15 20:00', '02-13 09:00', '02-14 09:00', '02-15 20:00']);
  });

  it('a run with nothing new writes nothing', async () => {
    const s = await setup();
    await s.subs.setCalendar('cal-google');
    await s.add();
    await s.subs.catchUp();
    const { replaced } = s.reminders;
    const writes = s.calendar.writes.length;
    s.events.length = 0;
    await s.subs.catchUp();
    expect([s.reminders.replaced, s.calendar.writes.length, s.events, s.repos.backgroundJobs.intervals]).toEqual([replaced, writes, [], [12 * 3_600_000]]);
  });

  it('bapp starting, or the alarm permission changing, sets every reminder again', async () => {
    const s = await setup();
    await s.add();
    await s.subs.catchUp();
    const { replaced } = s.reminders;
    await s.subs.catchUp({ rearm: true });
    s.reminders.alarmState = 'denied';
    await s.subs.catchUp();
    await s.subs.catchUp();
    expect(s.reminders.replaced).toBe(replaced + 2);
  });

  it('a start that could not set the reminders again: the next run does, once', async () => {
    const s = await setup();
    await s.add();
    const subs = s.build().subscriptions;
    const { replaced } = s.reminders;
    const { replace } = s.reminders;
    s.reminders.replace = async () => {
      throw new Error('Android is busy');
    };
    await expect(subs.catchUp({ rearm: true })).rejects.toThrow('Android is busy');
    s.reminders.replace = replace;
    await subs.catchUp();
    await subs.catchUp();
    expect(s.reminders.replaced).toBe(replaced + 1);
  });

  it.each<{ case: string; now: string; state: string; next: string; charges: string[] }>([
    { case: 'on the last day it is a trial', now: ist('2026-12-16', '23:59'), state: 'trial', next: '2026-12-16', charges: [] },
    { case: 'the day after it is active', now: ist('2026-12-17', '00:00'), state: 'active', next: '2026-12-16', charges: [] },
    { case: '2 days after the charge: still waiting', now: ist('2026-12-18', '23:59'), state: 'active', next: '2026-12-16', charges: [] },
    { case: '3 days after: an expected charge', now: ist('2026-12-19', '00:00'), state: 'active', next: '2027-01-16', charges: ['2026-12-16 subscription fun 149'] },
    { case: 'months later: one for each charge that passed', now: ist('2027-02-25'), state: 'active', next: '2027-03-16', charges: ['2027-02-16 subscription fun 149', '2027-01-16 subscription fun 149', '2026-12-16 subscription fun 149'] },
  ])('a trial not cancelled: $case', async ({ now, state, next, charges }) => {
    const s = await setup();
    const id = await s.add({ trial: true });
    s.clock.set(now);
    await s.subs.catchUp();
    await s.subs.catchUp();
    expect(await s.get(id)).toMatchObject({ state, nextChargeOn: next });
    expect(await s.charges(id)).toEqual(charges);
  });

  it('an expected charge is Not verified, in the month it happened, and tells its wallet', async () => {
    const s = await setup();
    const id = await s.add({ nextChargeOn: '2026-12-30' });
    s.clock.set(ist('2027-01-03'));
    s.events.length = 0;
    await s.subs.catchUp();
    expect((await s.repos.entries.listCharges(id))[0]).toMatchObject({ kind: 'debit', status: 'confirmed', verification: 'auto', periodKey: '2026-12', merchantName: 'Netflix', occurredAt: ist('2026-12-30', '12:00') });
    expect(s.events).toEqual([{ type: 'entries-changed', walletIds: ['fun'] }, { type: 'subscriptions-changed' }]);
  });

  it('a wallet archived since: the charge goes to Other', async () => {
    const s = await setup();
    const id = await s.add();
    await s.repos.wallets.update('fun', { archivedAt: START }, START);
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2026-12-16 subscription other 149']);
  });

  it('an expected charge you deleted does not come back', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    await s.services.ledger.deleteManual((await s.repos.entries.listCharges(id))[0].id);
    // As if bapp stopped before it saved the new date.
    await s.repos.subscriptions.update(id, { nextChargeOn: '2026-12-16' }, START);
    await s.subs.catchUp();
    expect([await s.charges(id), (await s.get(id)).nextChargeOn]).toEqual([[], '2027-01-16']);
  });

  it.each<{ case: string; day: string; now: string }>([
    { case: 'the day before the charge', day: '2026-12-15', now: ist('2026-12-15', '12:00') },
    { case: 'found 5 days later', day: '2026-12-16', now: ist('2026-12-21') },
  ])('a debit bapp already has is the charge, in its own wallet: $case', async ({ day, now }) => {
    const s = await setup();
    const id = await s.add();
    await s.repos.entries.insert(debit('d', day), START);
    s.clock.set(now);
    await s.subs.catchUp();
    expect([await s.charges(id), (await s.get(id)).nextChargeOn]).toEqual([['2026-12-16 sms food 149'], '2027-01-16']);
  });

  it('a debit placed after the expected charge takes its place', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    await s.repos.entries.insert(debit('late', '2026-12-17'), START);
    s.events.length = 0;
    await s.subs.catchUp();
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2026-12-16 sms food 149']);
    expect(s.events).toEqual([{ type: 'entries-changed', walletIds: ['food', 'fun'] }, { type: 'subscriptions-changed' }]);
  });

  // SPEC.md section 15, Charges: a payment is not counted twice.
  it('bapp closed for 2 months: a debit read after the backlog was written still takes its place', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2027-02-10'));
    await s.subs.catchUp();
    await s.repos.entries.insert(debit('late', '2026-12-16'), START);
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2027-01-16 subscription fun 149', '2026-12-16 sms food 149']);
  });

  it('late bank SMS: the one that names the plan takes the place of its charge, another at noon does not', async () => {
    const smsInbox = new MemorySmsInboxRepository('granted');
    const s = await setup({ smsInbox });
    await s.repos.settings.set('onboardedAt', START, START);
    await s.repos.settings.set('smsEnabled', true, START);
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    const sms = (key: string, time: string, payee: string, ref: string) =>
      smsInbox.simulate({ id: key, sender: 'AX-HDFCBK', receivedAt: ist('2026-12-16', time), body: `Sent Rs.149.00\nFrom HDFC Bank A/C *1234\nTo ${payee}\nOn 16/12/26\nRef ${ref}\nNot You? SMS BLOCK UPI to 7308080808` });
    sms('tea', '12:05', 'SHARMA TEA', '612345678901');
    sms('plan', '10:00', 'NETFLIX', '612345678902');
    await s.services.sms.scanAndMatch();
    await s.subs.catchUp();
    expect((await s.services.review.listUnassigned()).map((r) => r.id)).toEqual(['tea', 'plan']);
    await s.services.review.assign('tea', 'food');
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2026-12-16 subscription fun 149']);
    await s.services.review.assign('plan', 'food');
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2026-12-16 sms food 149']);
  });

  it('the plan was deleted: a late debit still replaces its expected charge', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    await s.subs.remove(id);
    await s.repos.entries.insert(debit('late', '2026-12-17'), START);
    await s.subs.catchUp();
    expect((await s.repos.entries.list({ direction: 'out', limit: 50, cursor: null })).items.map((e) => e.id)).toEqual(['late']);
  });

  it('an expected charge refunded, then marked as paid, is still replaced', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    const [expected] = await s.repos.entries.listCharges(id);
    await s.services.ledger.markRefunded(expected.id);
    await s.services.ledger.markPaid(expected.id);
    await s.repos.entries.insert(debit('late', '2026-12-17'), START);
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual(['2026-12-16 sms food 149']);
  });

  it('two plans with one name and price, two debits: one each, and no expected charge', async () => {
    const s = await setup();
    const ids = [await s.add(), await s.add()];
    await s.repos.entries.insert(debit('a', '2026-12-16'), START);
    await s.repos.entries.insert(debit('b', '2026-12-17'), START);
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    expect([await s.charges(ids[0]), await s.charges(ids[1])]).toEqual([['2026-12-16 sms food 149'], ['2026-12-16 sms food 149']]);
  });

  it('a trial charged on its last day is active at once', async () => {
    const s = await setup();
    const id = await s.add({ trial: true });
    s.clock.set(ist('2026-12-16', '12:00'));
    await s.repos.entries.insert(debit('d', '2026-12-16'), START);
    await s.subs.catchUp();
    expect(await s.get(id)).toMatchObject({ state: 'active', nextChargeOn: '2027-01-16' });
  });

  it('a small debit during a trial is not its charge', async () => {
    const s = await setup();
    const id = await s.add({ trial: true, price: 2 * RUPEE });
    await s.repos.entries.insert(debit('setup', '2026-12-14', { amount: 2 * RUPEE }), START);
    s.clock.set(ist('2026-12-15'));
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual([]);
  });

  it('a cancelled one writes no charge', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.cancel(id);
    s.clock.set(ist('2027-03-01'));
    await s.subs.catchUp();
    expect(await s.charges(id)).toEqual([]);
  });

  it('the clock moved back changes nothing already recorded', async () => {
    const s = await setup();
    const id = await s.add();
    s.clock.set(ist('2026-12-20'));
    await s.subs.catchUp();
    s.clock.set(START);
    await s.subs.catchUp();
    expect([await s.charges(id), (await s.get(id)).nextChargeOn]).toEqual([['2026-12-16 subscription fun 149'], '2027-01-16']);
  });
});

describe('SubscriptionService: missed reminders', () => {
  async function missed(over: { answer?: 'keep' | 'cancelled'; all?: boolean } = {}) {
    const s = await setup();
    const id = await s.add();
    s.reminders.lost.add(s.reminders.scheduled.get(id)![0].id);
    s.clock.set(ist('2026-12-13', '11:00'));
    await s.subs.catchUp();
    if (over.answer) await s.subs.answer({ subscriptionId: id, chargeOn: '2026-12-16', answer: over.answer });
    return { s, id };
  }
  it('shows on Up next, and stays after another run', async () => {
    const { s } = await missed();
    await s.subs.catchUp();
    expect((await s.subs.overview()).missedAt).toBe(ist('2026-12-13', '09:00'));
  });
  it.each(['keep', 'cancelled'] as const)('"%s" clears it', async (answer) => {
    const { s, id } = await missed({ answer });
    expect((await s.subs.overview()).missedAt).toBeNull();
    expect((await s.repos.subscriptionDevice.list(id)).some((r) => r.missedAt !== null)).toBe(false);
  });
  it('one that fired is not missed', async () => {
    const s = await setup();
    await s.add();
    s.clock.set(ist('2026-12-13', '11:00'));
    await s.subs.catchUp();
    expect((await s.subs.overview()).missedAt).toBeNull();
  });
});

// SPEC.md section 15, calendar events table.
describe('SubscriptionService: calendar backup', () => {
  const BOTH = ['2026-12-16 Netflix, ₹149 [4320 780]', '2027-01-16 Netflix, ₹149 [4320 780]'];
  async function backed() {
    const s = await setup();
    const id = await s.add();
    await s.subs.setCalendar('cal-google');
    return { s, id };
  }

  it('turned on: one event for each of the two charges', async () => {
    const { s } = await backed();
    expect(s.eventList()).toEqual(BOTH);
  });

  type Backed = Awaited<ReturnType<typeof backed>>;
  it.each<{ case: string; act: (b: Backed) => Promise<unknown>; expected: string[]; writes: string[] }>([
    { case: '"Keep it": this one loses its alerts', act: ({ s, id }) => s.subs.keep(id), expected: ['2026-12-16 Netflix, ₹149 []', BOTH[1]], writes: ['change event-1'] },
    { case: '"I cancelled it": both go', act: ({ s, id }) => s.subs.cancel(id), expected: [], writes: ['delete event-1', 'delete event-2'] },
    { case: '"Remind me tomorrow": unchanged', act: ({ s, id }) => s.subs.answer({ subscriptionId: id, chargeOn: '2026-12-16', answer: 'tomorrow' }), expected: BOTH, writes: [] },
    { case: '"Remind me" off: both lose their alerts', act: ({ s, id }) => s.subs.setReminders(id, false), expected: ['2026-12-16 Netflix, ₹149 []', '2027-01-16 Netflix, ₹149 []'], writes: ['change event-1', 'change event-2'] },
    { case: 'a new price: changed in place', act: ({ s, id }) => s.subs.edit(id, { ...NETFLIX, price: 199 * RUPEE }), expected: ['2026-12-16 Netflix, ₹199 [4320 780]', '2027-01-16 Netflix, ₹199 [4320 780]'], writes: ['change event-1', 'change event-2'] },
    { case: 'a new date: moved in place', act: ({ s, id }) => s.subs.edit(id, { ...NETFLIX, nextChargeOn: '2026-12-20' }), expected: ['2026-12-20 Netflix, ₹149 [4320 780]', '2027-01-20 Netflix, ₹149 [4320 780]'], writes: ['change event-1', 'change event-2'] },
    { case: 'turned off: both go', act: ({ s }) => s.subs.setCalendar(null), expected: [], writes: ['delete event-1', 'delete event-2'] },
    { case: 'Reset app: both go', act: ({ s }) => s.subs.reset(), expected: [], writes: ['delete event-1', 'delete event-2'] },
  ])('$case', async ({ act, expected, writes }) => {
    const b = await backed();
    b.s.calendar.writes.length = 0;
    await act(b);
    expect([b.s.eventList(), b.s.calendar.writes]).toEqual([expected, writes]);
  });

  it('the charge date passes: its event stays, and a new one is added', async () => {
    const { s } = await backed();
    s.clock.set(ist('2026-12-17'));
    await s.subs.catchUp();
    expect(s.eventList()).toEqual([...BOTH, '2027-02-16 Netflix, ₹149 [4320 780]']);
    await s.subs.setCalendar(null);
    expect(s.eventList()).toEqual([BOTH[0]]);
  });

  it('an event you deleted is not added again for that charge', async () => {
    const { s, id } = await backed();
    s.calendar.events.delete('event-1');
    await s.subs.edit(id, { ...NETFLIX, price: 199 * RUPEE });
    await s.subs.catchUp();
    expect(s.eventList()).toEqual(['2027-01-16 Netflix, ₹199 [4320 780]']);
  });

  it('another calendar: the events move there', async () => {
    const { s } = await backed();
    await s.subs.setCalendar('cal-phone');
    expect([s.eventList(), [...s.calendar.events.values()].map((e) => e.calendarId)]).toEqual([BOTH, ['cal-phone', 'cal-phone']]);
  });

  it('a charge paid early: the event of a later charge is added, also when you had deleted the paid one', async () => {
    const { s } = await backed();
    s.calendar.events.delete('event-1');
    await s.repos.subscriptionDevice.save((await s.repos.subscriptionDevice.list()).map((r) => (r.chargeOn === '2026-12-16' ? { ...r, eventId: null, event: null, eventGone: true } : r)), START);
    await s.repos.entries.insert(debit('early', '2026-12-14'), START);
    s.clock.set(ist('2026-12-14', '12:00'));
    await s.subs.catchUp();
    expect(s.eventList()).toEqual([BOTH[1], '2027-02-16 Netflix, ₹149 [4320 780]']);
  });

  it('cancelled while access was taken back: the events go once it is allowed again', async () => {
    const { s, id } = await backed();
    s.calendar.state = 'denied';
    await s.subs.cancel(id);
    await s.subs.catchUp();
    const { replaced } = s.reminders;
    await s.subs.catchUp();
    expect(s.reminders.replaced).toBe(replaced);
    s.calendar.state = 'granted';
    await s.subs.catchUp();
    expect([s.eventList(), await s.repos.subscriptionDevice.list()]).toEqual([[], []]);
  });

  it('the calendar was removed from the phone: the backup turns off, and reminders go on', async () => {
    const { s } = await backed();
    s.calendar.calendars = [];
    s.calendar.events.clear();
    const id = await s.add({ name: 'Spotify' });
    expect([s.set(id), s.events.filter((e) => e.type === 'reminders-failed')]).toEqual([[...DEC, ...JAN], []]);
    expect((await s.subs.settings()).calendar).toEqual({ available: true, name: null });
    await s.subs.catchUp();
    expect((await s.repos.subscriptionDevice.list()).filter((r) => r.eventId !== null || r.eventGone)).toEqual([]);
    await expect(s.subs.setCalendar('cal-google')).rejects.toThrow('That calendar is no longer on this phone. Pick another one.');
  });

  it('one plan that fails never costs the next one its reminders', async () => {
    const { s, id } = await backed();
    const other = await s.add({ name: 'Spotify', nextChargeOn: '2026-12-20' });
    s.calendar.upsertEvent = async () => {
      throw new Error('calendar is busy');
    };
    s.clock.set(ist('2026-12-17'));
    await expect(s.subs.catchUp()).rejects.toThrow('calendar is busy');
    s.clock.set(ist('2026-12-21'));
    s.events.length = 0;
    await expect(s.subs.catchUp()).rejects.toThrow('calendar is busy');
    expect(s.set(other)).toEqual(['01-17 09:00', '01-18 09:00', '01-19 20:00', '02-17 09:00', '02-18 09:00', '02-19 20:00']);
    expect(s.events.map((e) => e.type)).toEqual(['entries-changed', 'subscriptions-changed']);
    await expect(s.subs.setAlarmThreshold(100 * RUPEE)).resolves.toBeUndefined();
    expect([s.set(id).filter((r) => r.endsWith('!')).length, s.set(other).filter((r) => r.endsWith('!')).length]).toEqual([2, 2]);
    expect(s.events).toContainEqual({ type: 'reminders-failed', error: new Error('calendar is busy') });
  });

  it('access taken back in Android settings: reminders still follow, with no error', async () => {
    const { s, id } = await backed();
    s.calendar.state = 'denied';
    await s.subs.keep(id);
    expect([s.set(id), s.events.filter((e) => e.type === 'reminders-failed')]).toEqual([JAN, []]);
  });

  it('a calendar that fails: the subscription is saved, its reminders are set, and the failure is reported', async () => {
    const { s } = await backed();
    s.calendar.upsertEvent = async () => {
      throw new Error('calendar is busy');
    };
    const id = await s.add({ name: 'Spotify' });
    expect([(await s.get(id)).name, s.set(id)]).toEqual(['Spotify', [...DEC, ...JAN]]);
    expect(s.events).toContainEqual({ type: 'reminders-failed', error: new Error('calendar is busy') });
    await expect(s.subs.catchUp()).rejects.toThrow('calendar is busy');
  });
});

describe('SubscriptionService: permissions', () => {
  const ask = async (over: Partial<SubscriptionInput>, reminders: MemoryRemindersRepository, calendar?: MemoryCalendarRepository) => {
    const s = await setup({ reminders, calendar });
    const first = await s.subs.askPermissions(await s.add(over));
    return { s, first };
  };
  it('asks for notifications once, and for alarms only when one rings', async () => {
    const { s, first } = await ask({}, new MemoryRemindersRepository());
    expect([s.reminders.requests, first]).toEqual([{ notifications: 1, alarms: 0 }, { askCalendar: true }]);
    await s.subs.askPermissions(await s.add({ price: 500 * RUPEE }));
    await s.subs.askPermissions(await s.add({ price: 900 * RUPEE }));
    expect(s.reminders.requests).toEqual({ notifications: 1, alarms: 1 });
  });
  it('alarms allowed on that page: the reminders are set again, now as alarms', async () => {
    const s = await setup({ reminders: new MemoryRemindersRepository('granted', 'denied') });
    const id = await s.add({ trial: true });
    const { replaced } = s.reminders;
    await s.subs.askPermissions(id);
    expect(s.reminders.replaced).toBe(replaced + 1);
  });
  it('a refused alarm page is not opened again on its own', async () => {
    const { s } = await ask({ trial: true }, new MemoryRemindersRepository('granted', 'denied', { notifications: 'granted', alarms: 'denied' }));
    await s.subs.askPermissions(await s.add({ trial: true }));
    expect(s.reminders.requests.alarms).toBe(1);
    expect((await s.subs.overview()).warning).toBe('alarms');
  });
  it('asks about the calendar once, answered or not, and never where there is none', async () => {
    const { s } = await ask({}, new MemoryRemindersRepository());
    expect(await s.subs.askPermissions(await s.add())).toEqual({ askCalendar: false });
    expect((await ask({}, new MemoryRemindersRepository(), new MemoryCalendarRepository('unavailable'))).first).toEqual({ askCalendar: false });
  });
  it('calendar access refused: says where to allow it', async () => {
    const s = await setup({ calendar: new MemoryCalendarRepository('undetermined', [], 'denied') });
    await expect(s.subs.calendars()).rejects.toThrow('Allow calendar access for bapp in Android settings.');
  });

  it.each<{ case: string; reminders: MemoryRemindersRepository; over?: Partial<SubscriptionInput> | null; expected: string | null }>([
    { case: 'all on', reminders: new MemoryRemindersRepository('granted', 'granted'), over: { trial: true }, expected: null },
    { case: 'notifications off', reminders: new MemoryRemindersRepository('denied', 'denied'), over: {}, expected: 'notifications' },
    { case: 'alarms off and one rings', reminders: new MemoryRemindersRepository('granted', 'denied'), over: { trial: true }, expected: 'alarms' },
    { case: 'alarms off and none rings', reminders: new MemoryRemindersRepository('granted', 'denied'), over: {}, expected: null },
    { case: 'no subscription', reminders: new MemoryRemindersRepository('denied', 'denied'), over: null, expected: null },
    { case: 'web', reminders: new MemoryRemindersRepository('unavailable', 'unavailable'), over: { trial: true }, expected: null },
  ])('warning: $case', async ({ reminders, over = {}, expected }) => {
    const s = await setup({ reminders });
    if (over) await s.add(over);
    expect(await s.subs.warning()).toBe(expected);
  });

  it.each<{ case: string; state: PermissionState; answer: PermissionState; prompts: number; opened: string[] }>([
    { case: 'allowed on the prompt', state: 'undetermined', answer: 'granted', prompts: 1, opened: [] },
    { case: 'refused on the prompt: App info opens', state: 'undetermined', answer: 'denied', prompts: 1, opened: ['app-info'] },
    { case: 'refused before: App info opens', state: 'denied', answer: 'denied', prompts: 0, opened: ['app-info'] },
  ])('Fix notifications: $case', async ({ state, answer, prompts, opened }) => {
    const s = await setup({ reminders: new MemoryRemindersRepository(state, 'granted', { notifications: answer, alarms: 'granted' }) });
    await s.subs.fixHealth('notifications');
    expect([s.reminders.requests.notifications, s.repos.deviceSettings.opened]).toEqual([prompts, opened]);
  });

  it('Fix alarms sets the reminders again', async () => {
    const s = await setup({ reminders: new MemoryRemindersRepository('granted', 'denied') });
    await s.add({ trial: true });
    const { replaced } = s.reminders;
    expect(await s.subs.fixHealth('alarms')).toEqual({ notifications: 'ok', alarms: 'ok' });
    expect(s.reminders.replaced).toBe(replaced + 1);
  });
});

describe('SubscriptionService: settings and screens', () => {
  it('a lower alarm threshold makes the final reminder ring', async () => {
    const s = await setup();
    const id = await s.add();
    await s.subs.setAlarmThreshold(149 * RUPEE);
    expect(s.set(id)).toEqual(['12-13 09:00', '12-14 09:00', '12-15 20:00!', '01-13 09:00', '01-14 09:00', '01-15 20:00!']);
    await expect(s.subs.setAlarmThreshold(-1)).rejects.toThrow('Enter an amount.');
  });

  it('new default reminders are for new subscriptions only', async () => {
    const s = await setup();
    const old = await s.add();
    await s.subs.setDefaultReminders([{ daysBefore: 7, time: '08:00' }]);
    expect([(await s.get(old)).reminders.length, (await s.get(await s.add())).reminders]).toEqual([2, [{ daysBefore: 7, time: '08:00' }]]);
    await expect(s.subs.setDefaultReminders([{ daysBefore: -1, time: '08:00' }])).rejects.toThrow('Pick a time');
  });

  it('the tab: Up next is the soonest plan with no answer', async () => {
    const s = await setup();
    const first = await s.add();
    const second = await s.add({ name: 'Spotify', nextChargeOn: '2026-12-20', price: 119 * RUPEE });
    const gone = await s.add({ name: 'ZEE5' });
    await s.subs.cancel(gone);
    await s.subs.keep(first);
    const tab = await s.subs.overview();
    expect({ ...tab, live: tab.live.map((i) => i.id), stopped: tab.stopped.map((i) => i.id), upNext: tab.upNext?.id }).toMatchObject({
      today: '2026-12-01', live: [first, second], stopped: [gone], upNext: second, monthlyCost: 268 * RUPEE, warning: null, missedAt: null,
    });
  });

  it('the tab with nothing', async () => {
    const s = await setup();
    expect(await s.subs.overview()).toMatchObject({ live: [], stopped: [], upNext: null, monthlyCost: 0 });
  });

  it('the detail: charges newest first, how much one went up, and the total without a refund', async () => {
    const s = await setup();
    const id = await s.add();
    const rows: [string, number, Partial<Entry>][] = [['2026-11-16', 199, {}], ['2026-10-16', 149, {}], ['2026-09-16', 149, { status: 'cancelled' }]];
    for (const [on, rupees, over] of rows) await s.repos.entries.insert(debit(on, on, { amount: rupees * RUPEE, subscription: { id, chargeOn: on }, ...over }), START);
    const detail = await s.subs.get(id);
    expect(detail.charges.map((c) => [c.on, c.amount / RUPEE, c.up / RUPEE, c.refunded])).toEqual([['2026-11-16', 199, 50, false], ['2026-10-16', 149, 0, false], ['2026-09-16', 149, 0, true]]);
    expect(detail).toMatchObject({ total: 348 * RUPEE, wallet: { id: 'fun' }, calendarName: null, item: { daysLeft: 15, priceUp: true } });
    expect((await s.subs.overview()).live.map((i) => i.priceUp)).toEqual([true]);
    await s.subs.setCalendar('cal-google');
    expect((await s.subs.get(id)).calendarName).toBe('Google');
    await expect(s.subs.get('nope')).rejects.toThrow("This subscription doesn't exist any more.");
    await s.repos.wallets.update('fun', { archivedAt: START }, START);
    expect((await s.subs.get(id)).wallet?.id).toBe('other');
  });
});

describe('SubscriptionService.settings', () => {
  it.each<{ case: string; reminders?: MemoryRemindersRepository; calendar?: MemoryCalendarRepository; expected: object }>([
    { case: 'all allowed, calendar off', expected: { calendar: { available: true, name: null }, health: { notifications: 'ok', alarms: 'ok' } } },
    { case: 'alarms refused', reminders: new MemoryRemindersRepository('granted', 'denied'), expected: { calendar: { available: true, name: null }, health: { notifications: 'ok', alarms: 'off' } } },
    { case: 'web', reminders: new MemoryRemindersRepository('unavailable', 'unavailable'), calendar: new MemoryCalendarRepository('unavailable'), expected: { calendar: { available: false, name: null }, health: { notifications: 'unavailable', alarms: 'unavailable' } } },
  ])('$case', async ({ reminders, calendar, expected }) => {
    const s = await setup({ reminders, calendar });
    expect(await s.subs.settings()).toEqual({ reminders: [{ daysBefore: 3, time: '09:00' }, { daysBefore: 1, time: '20:00' }], alarmThreshold: 500 * RUPEE, ...expected });
  });
  it('names the calendar in use', async () => {
    const s = await setup();
    const [calendar] = await s.subs.calendars();
    await s.subs.setCalendar(calendar.id);
    expect((await s.subs.settings()).calendar).toEqual({ available: true, name: calendar.name });
  });
});

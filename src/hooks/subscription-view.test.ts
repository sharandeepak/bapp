import type { SubscriptionCharge, SubscriptionSettings, SubscriptionsOverview } from '@/services/subscription-service';
import { subscriptionItem } from '@/services/subscription-view';
import type { Subscription } from '@/types/subscriptions';

import { detailView, settingsWords, subscriptionsView } from './subscription-view';
import { calendarPreview, findServices } from './use-subscription-editor';

const subscription = (id: string, over: Partial<Subscription> = {}): Subscription => ({
  id, name: id, serviceKey: null, state: 'active', price: 14900, cycle: 'monthly', chargeDay: 16, nextChargeOn: '2026-12-16', trialEndsOn: null,
  payMethod: 'card', upiApp: null, walletId: 'food', remindersOn: true, reminders: [{ daysBefore: 3, time: '09:00' }], keptChargeOn: null,
  cancelledAt: null, cancelChecks: null, source: 'manual', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', ...over,
});
const overview = (over: Partial<SubscriptionsOverview>): SubscriptionsOverview => ({ today: '2026-12-13', live: [], stopped: [], upNext: null, missedAt: null, monthlyCost: 0, warning: null, subscriptions: [], charges: [], ...over });

// SPEC.md section 15, Reminders: a missed reminder says why it did not show.
describe('subscriptionsView: missed', () => {
  const missedAt = '2026-12-13T03:30:00.000Z';
  it.each<{ case: string; over: Partial<SubscriptionsOverview>; expected: string | null }>([
    { case: 'none', over: {}, expected: null },
    { case: 'the phone was off', over: { missedAt }, expected: 'Missed the 9:00 am reminder. Your phone may have been off.' },
    { case: 'notifications are off', over: { missedAt, warning: 'notifications' }, expected: 'Missed the 9:00 am reminder. Notifications are off.' },
  ])('$case', ({ over, expected }) => {
    expect(subscriptionsView(overview(over)).missed).toBe(expected);
  });
});

// SPEC.md section 15, Subscriptions tab: the header rounds to whole rupees.
describe('subscriptionsView: headline', () => {
  const live = (n: number) => Array.from({ length: n }, (_, i) => subscriptionItem(subscription(`s${i}`, {}), '2026-12-10', []));
  it.each<{ case: string; over: Partial<SubscriptionsOverview>; expected: string }>([
    { case: 'rounds up', over: { live: live(5), monthlyCost: 64992 }, expected: '₹650 a month across 5 plans' },
    { case: 'rounds down', over: { live: live(1), monthlyCost: 9949 }, expected: '₹99 a month across 1 plan' },
    { case: 'half a rupee rounds up', over: { live: live(1), monthlyCost: 9950 }, expected: '₹100 a month across 1 plan' },
    { case: 'whole already', over: { live: live(2), monthlyCost: 14900 }, expected: '₹149 a month across 2 plans' },
    { case: 'none', over: {}, expected: 'Nothing tracked yet' },
    { case: 'only stopped plans', over: { stopped: live(1) }, expected: 'Nothing coming up' },
  ])('$case', ({ over, expected }) => {
    expect(subscriptionsView(overview(over)).headline).toBe(expected);
  });
});

// SPEC.md F4 row tags: a debit seen in an SMS or email is Verified, an expected one Not verified.
describe('detailView: charge tags', () => {
  const saved = subscription('a', {});
  const charge = (over: Partial<SubscriptionCharge>): SubscriptionCharge => ({ entryId: 'e', on: '2026-11-16', amount: 14900, verification: null, refunded: false, up: 0, ...over });
  it.each<{ case: string; over: Partial<SubscriptionCharge>; expected: string | null }>([
    { case: 'SMS', over: { verification: 'sms' }, expected: 'verified' },
    { case: 'email', over: { verification: 'email' }, expected: 'verified' },
    { case: 'UPI app notification', over: { verification: 'notification' }, expected: null },
    { case: 'marked as paid by hand', over: { verification: 'manual' }, expected: null },
    { case: 'expected by bapp', over: { verification: 'auto' }, expected: 'notVerified' },
    { case: 'added by hand', over: {}, expected: null },
    { case: 'refunded', over: { verification: 'sms', refunded: true }, expected: 'cancelled' },
  ])('$case', ({ over, expected }) => {
    const view = detailView({ subscription: saved, item: subscriptionItem(saved, '2026-12-10', []), wallet: null, charges: [charge(over)], calendarName: null, track: null, total: 0 });
    expect(view.charges[0].tag).toBe(expected);
  });
});

// design `settings-subs`.
describe('settingsWords', () => {
  const settings = (over: Partial<SubscriptionSettings>): SubscriptionSettings => ({ reminders: [{ daysBefore: 3, time: '09:00' }, { daysBefore: 1, time: '20:00' }], alarmThreshold: 50000, calendar: { available: true, name: null }, health: { notifications: 'ok', alarms: 'ok' }, ...over });
  it.each<{ case: string; over: Partial<SubscriptionSettings>; expected: object }>([
    { case: 'as shipped', over: {}, expected: { reminders: '3 days before, and the evening before', alarm: 'Trials, and charges of ₹500 or more', calendar: 'Off', health: 'All on', healthy: true } },
    { case: 'alarms off', over: { health: { notifications: 'ok', alarms: 'off' } }, expected: { health: 'Alarms off', healthy: false } },
    { case: 'both off', over: { health: { notifications: 'off', alarms: 'off' } }, expected: { health: 'Notifications off', healthy: false } },
    { case: 'no reminders, calendar in use', over: { reminders: [], calendar: { available: true, name: 'Google' } }, expected: { reminders: 'None', calendar: 'Google' } },
    { case: 'web', over: { calendar: { available: false, name: null }, health: { notifications: 'unavailable', alarms: 'unavailable' } }, expected: { calendar: 'Android app only', health: 'Android app only', healthy: true } },
  ])('$case', ({ over, expected }) => {
    expect(settingsWords(settings(over))).toMatchObject(expected);
  });
});

describe('calendarPreview: reminders', () => {
  it.each([
    { reminders: '3 days and evening before', expected: 'Reminds you 3 days and evening before' },
    { reminders: 'None', expected: 'No reminders' },
  ])('$reminders', ({ reminders, expected }) => {
    expect(calendarPreview({ name: 'Netflix', price: 14900, chargeOn: '2026-12-16', state: 'active' }, reminders).reminders).toBe(expected);
  });
});

// design `subs-add`: eight common services lead, and a search looks through all of them.
describe('findServices', () => {
  it.each<{ case: string; query: string; first: string[]; more: number }>([
    { case: 'nothing typed', query: ' ', first: ['Netflix', 'Spotify', 'YouTube Premium', 'JioHotstar', 'Amazon Prime', 'Swiggy One', 'Zomato Gold', 'Google One'], more: 23 },
    { case: 'one of the first eight', query: 'spot', first: ['Spotify'], more: 0 },
    { case: 'one from the rest', query: 'Kindle', first: ['Kindle Unlimited'], more: 0 },
    { case: 'one from each part, with spaces around', query: ' google ', first: ['Google One', 'Google AI Pro'], more: 0 },
    { case: 'no match', query: 'gym', first: [], more: 0 },
  ])('$case', ({ query, first, more }) => {
    const found = findServices(query);
    expect({ first: found.first.map((s) => s.name), more: found.more.length }).toEqual({ first, more });
  });
});

import type { SubscriptionsOverview } from '@/services/subscription-service';

import { subscriptionsView } from './subscription-view';
import { calendarPreview } from './use-subscription-editor';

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

describe('calendarPreview: reminders', () => {
  it.each([
    { reminders: '3 days and 1 day before', expected: 'Reminds you 3 days and 1 day before' },
    { reminders: 'None', expected: 'No reminders' },
  ])('$reminders', ({ reminders, expected }) => {
    expect(calendarPreview({ name: 'Netflix', price: 14900, chargeOn: '2026-12-16', state: 'active' }, reminders).reminders).toBe(expected);
  });
});

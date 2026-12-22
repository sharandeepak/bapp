import { reminderAnswer, unfiredIds } from './answer';

const DATA = { kind: 'subscription-reminder', subscriptionId: 's1', chargeOn: '2026-12-16' };
const charge = { subscriptionId: 's1', chargeOn: '2026-12-16' };

// SPEC.md section 15: the buttons on a reminder.
describe('reminderAnswer', () => {
  it.each<{ case: string; action: string; data: Record<string, unknown> | null; expected: unknown }>([
    { case: 'Keep it', action: 'keep', data: DATA, expected: { ...charge, answer: 'keep' } },
    { case: 'I cancelled it', action: 'cancelled', data: DATA, expected: { ...charge, answer: 'cancelled' } },
    { case: 'Remind me tomorrow', action: 'tomorrow', data: DATA, expected: { ...charge, answer: 'tomorrow' } },
    { case: 'the notification itself', action: 'expo.modules.notifications.actions.DEFAULT', data: DATA, expected: { ...charge, answer: 'open' } },
    { case: 'an unknown button', action: 'toString', data: DATA, expected: null },
    { case: 'another notification', action: 'keep', data: { ...DATA, kind: 'new-account' }, expected: null },
    { case: 'no charge date', action: 'keep', data: { kind: DATA.kind, subscriptionId: 's1' }, expected: null },
    { case: 'no data', action: 'keep', data: null, expected: null },
  ])('$case', ({ action, data, expected }) => {
    expect(reminderAnswer(action, data)).toEqual(expected);
  });
});

// SPEC.md section 15: missed reminder.
describe('unfiredIds', () => {
  const AT = '2026-12-13T03:30:00.000Z';
  const reminders = [{ id: 'r1', at: AT }];
  it.each<{ case: string; phone: Parameters<typeof unfiredIds>[1]; expected: string[] }>([
    { case: 'shown and dismissed, phone never restarted', phone: { scheduled: [], showing: [], bootedAt: '2026-12-01T00:00:00.000Z' }, expected: [] },
    { case: 'phone started after it: missed', phone: { scheduled: [], showing: [], bootedAt: '2026-12-13T05:00:00.000Z' }, expected: ['r1'] },
    { case: 'phone started at the same moment: shown', phone: { scheduled: [], showing: [], bootedAt: AT }, expected: [] },
    { case: 'started after it, but it is showing', phone: { scheduled: [], showing: ['r1'], bootedAt: '2026-12-13T05:00:00.000Z' }, expected: [] },
    { case: 'still scheduled after a force stop: missed', phone: { scheduled: ['r1'], showing: [], bootedAt: null }, expected: ['r1'] },
    { case: 'start time not known: shown', phone: { scheduled: [], showing: [], bootedAt: null }, expected: [] },
  ])('$case', ({ phone, expected }) => {
    expect(unfiredIds(reminders, phone)).toEqual(expected);
  });
});

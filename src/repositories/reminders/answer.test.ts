import { notificationData, reminderAnswer, unfiredIds } from './answer';

const DATA = { kind: 'subscription_reminder', subscriptionId: 's1', chargeOn: '2026-12-16' };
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

// SPEC.md section 15: "The answer works with bapp closed". A background task gets the raw native content.
describe('notificationData', () => {
  it.each<{ case: string; content: object; expected: unknown }>([
    { case: 'mapped content', content: { data: DATA }, expected: DATA },
    { case: 'raw content: JSON text in dataString', content: { dataString: JSON.stringify(DATA) }, expected: DATA },
    { case: 'neither', content: {}, expected: null },
    { case: 'text that is not JSON', content: { dataString: 'oops' }, expected: null },
    { case: 'JSON that is not an object', content: { dataString: '5' }, expected: null },
  ])('$case', ({ content, expected }) => {
    expect(notificationData(content)).toEqual(expected);
  });
});

// SPEC.md section 15: "A reminder whose time passed while notifications were off shows as missed".
describe('unfiredIds', () => {
  const AT = '2026-12-13T03:30:00.000Z';
  const reminders = [{ id: 'r1', at: AT }];
  it.each<{ case: string; phone: Parameters<typeof unfiredIds>[1]; expected: string[] }>([
    { case: 'shown and dismissed, phone never restarted', phone: { allowed: true, scheduled: [], showing: [], bootedAt: '2026-12-01T00:00:00.000Z' }, expected: [] },
    { case: 'phone started after it: missed', phone: { allowed: true, scheduled: [], showing: [], bootedAt: '2026-12-13T05:00:00.000Z' }, expected: ['r1'] },
    { case: 'phone started at the same moment: shown', phone: { allowed: true, scheduled: [], showing: [], bootedAt: AT }, expected: [] },
    { case: 'started after it, but it is showing', phone: { allowed: true, scheduled: [], showing: ['r1'], bootedAt: '2026-12-13T05:00:00.000Z' }, expected: [] },
    { case: 'still scheduled after a force stop: missed', phone: { allowed: true, scheduled: ['r1'], showing: [], bootedAt: null }, expected: ['r1'] },
    { case: 'notifications off: missed', phone: { allowed: false, scheduled: [], showing: [], bootedAt: null }, expected: ['r1'] },
    { case: 'notifications off, but it was showing already', phone: { allowed: false, scheduled: [], showing: ['r1'], bootedAt: null }, expected: [] },
    { case: 'start time not known: shown', phone: { allowed: true, scheduled: [], showing: [], bootedAt: null }, expected: [] },
  ])('$case', ({ phone, expected }) => {
    expect(unfiredIds(reminders, phone)).toEqual(expected);
  });
});

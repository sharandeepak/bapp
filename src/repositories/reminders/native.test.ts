// SPEC.md section 15 and ADR 0003: the calls bapp makes to expo-notifications. What Android does with them is checked on the phone.
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import type { PermissionState } from '@/types/device';
import type { ReminderAnswer } from '@/types/subscriptions';

import { NativeRemindersRepository } from './native';

jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-notifications', () => ({
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: {},
  AndroidAudioUsage: {},
  AndroidAudioContentType: {},
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationCategoryAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  getExactAlarmPermissionsAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  scheduleNotificationAsync: jest.fn(async () => ''),
  dismissNotificationAsync: jest.fn(async () => undefined),
  addNotificationResponseReceivedListener: jest.fn(),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  registerTaskAsync: jest.fn(async () => null),
}));

const phone = jest.mocked(Notifications);
const DATA = { kind: 'subscription_reminder', subscriptionId: 's1', chargeOn: '2026-12-16' };
const answer = (kind: ReminderAnswer['answer']): ReminderAnswer => ({ subscriptionId: 's1', chargeOn: '2026-12-16', answer: kind });

type Tap = { actionIdentifier: string; notification: { date: number; request: { identifier: string; content: object } } };
const tap = (actionIdentifier: string, { id = 'r1', content = { data: DATA } as object } = {}): Tap => ({ actionIdentifier, notification: { date: 1, request: { identifier: id, content } } });
/** The same tap as Android hands it to a background task: the data is JSON text. */
const raw = (t: Tap): Tap => tap(t.actionIdentifier, { id: t.notification.request.identifier, content: { dataString: JSON.stringify(DATA) } });

/** `task` and `event` deliver a tap; `last` is what a cold start reads. */
function listen({ last = null as Tap | null, handler = async (_answer: ReminderAnswer): Promise<void> => undefined } = {}) {
  phone.getLastNotificationResponse.mockImplementation(() => last as never);
  phone.clearLastNotificationResponse.mockImplementation(() => {
    last = null;
  });
  const repo = new NativeRemindersRepository(null);
  const inBackground: ReminderAnswer[] = [];
  const inApp: ReminderAnswer[] = [];
  repo.onBackgroundAnswer(async (a) => {
    await handler(a);
    inBackground.push(a);
  });
  const run = jest.mocked(TaskManager.defineTask).mock.calls.at(-1)![1] as unknown as (body: { data: unknown }) => Promise<void>;
  return {
    inBackground,
    inApp,
    open: () => repo.onAnswer((a) => inApp.push(a)),
    task: (t: Tap) => run({ data: raw(t) }),
    event: (t: Tap) => phone.addNotificationResponseReceivedListener.mock.calls.at(-1)![0](t as never),
    last: () => last,
  };
}

beforeEach(() => jest.clearAllMocks());

describe('NativeRemindersRepository.permission', () => {
  it.each<{ case: string; response: object; expected: PermissionState }>([
    { case: 'allowed', response: { status: 'granted', canAskAgain: true }, expected: 'granted' },
    // Android 13 has notifications off until you allow them, and expo-notifications reports that as denied.
    { case: 'never asked on Android 13', response: { status: 'denied', canAskAgain: true }, expected: 'undetermined' },
    { case: 'never asked, status undetermined', response: { status: 'undetermined', canAskAgain: true }, expected: 'undetermined' },
    { case: 'refused for good, or turned off on Android 12', response: { status: 'denied', canAskAgain: false }, expected: 'denied' },
  ])('$case', async ({ response, expected }) => {
    phone.getPermissionsAsync.mockResolvedValue(response as never);
    expect(await new NativeRemindersRepository(null).permission()).toBe(expected);
  });
});

describe('NativeRemindersRepository.replace', () => {
  it.each<{ case: string; alarm: boolean; allowed: boolean; channelId: string; delivery: string }>([
    { case: 'an alarm, allowed', alarm: true, allowed: true, channelId: 'subscription-alarms', delivery: 'alarmClock' },
    { case: 'an alarm without "Alarms & reminders" is a normal reminder', alarm: true, allowed: false, channelId: 'subscription-reminders', delivery: 'bestEffort' },
    { case: 'not an alarm', alarm: false, allowed: true, channelId: 'subscription-reminders', delivery: 'bestEffort' },
  ])('$case', async ({ alarm, allowed, channelId, delivery }) => {
    phone.getExactAlarmPermissionsAsync.mockResolvedValue({ status: allowed ? 'granted' : 'denied' } as never);
    await new NativeRemindersRepository(null).replace('s1', [{ id: 'r1', chargeOn: '2026-12-16', at: '2026-12-15T14:30:00.000Z', alarm, final: alarm, title: 't', body: 'b' }]);
    expect(phone.scheduleNotificationAsync.mock.calls[0][0]).toMatchObject({ identifier: 'r1', trigger: { channelId, delivery } });
  });

  it.each([
    { case: 'a reminder with more to come has "Remind me tomorrow"', final: false, category: 'subscription_reminder' },
    { case: 'the last one does not', final: true, category: 'subscription_final_reminder' },
  ])('$case', async ({ final, category }) => {
    phone.getExactAlarmPermissionsAsync.mockResolvedValue({ status: 'granted' } as never);
    await new NativeRemindersRepository(null).replace('s1', [{ id: 'r1', chargeOn: '2026-12-16', at: '2026-12-15T14:30:00.000Z', alarm: false, final, title: 't', body: 'b' }]);
    expect(phone.scheduleNotificationAsync.mock.calls[0][0]).toMatchObject({ content: { categoryIdentifier: category } });
  });
});

describe('NativeRemindersRepository: one tap, one answer', () => {
  it('bapp closed: the background task answers, from the raw data, and clears the reminder', async () => {
    const t = listen();
    await t.task(tap('keep'));
    expect(t.inBackground).toEqual([answer('keep')]);
    expect(phone.dismissNotificationAsync).toHaveBeenCalledWith('r1');
  });

  it.each<{ case: string; order: ('task' | 'event')[] }>([
    { case: 'task first', order: ['task', 'event'] },
    { case: 'event first', order: ['event', 'task'] },
  ])('bapp in the background gets the tap twice, $case: answered once', async ({ order }) => {
    const t = listen();
    t.open();
    for (const way of order) await t[way](tap('tomorrow'));
    expect([...t.inBackground, ...t.inApp]).toEqual([answer('tomorrow')]);
  });

  it('answered by the task, then bapp opens in the same process: not answered again', async () => {
    const t = listen({ last: tap('tomorrow') });
    await t.task(tap('tomorrow'));
    t.open();
    expect([t.inBackground, t.inApp, t.last()]).toEqual([[answer('tomorrow')], [], null]);
  });

  it('the task leaves a later tap on another reminder for bapp', async () => {
    const later = tap('cancelled', { id: 'r2' });
    const t = listen({ last: later });
    await t.task(tap('keep'));
    expect(t.last()).toBe(later);
  });

  it('a save that fails in the task: the reminder stays, nothing is thrown (it would be logged), and bapp answers when it opens', async () => {
    const t = listen({
      last: tap('keep'),
      handler: async () => {
        throw new Error('insert failed: Netflix, 14900');
      },
    });
    await expect(t.task(tap('keep'))).resolves.toBeUndefined();
    expect(phone.dismissNotificationAsync).not.toHaveBeenCalled();
    t.open();
    expect(t.inApp).toEqual([answer('keep')]);
  });

  it('"I cancelled it" opens bapp, so only bapp answers it', async () => {
    const t = listen({ last: tap('cancelled') });
    await t.task(tap('cancelled'));
    t.open();
    expect([t.inBackground, t.inApp]).toEqual([[], [answer('cancelled')]]);
  });

  it('a tap that opened bapp arrives once, as the last response and as an event', () => {
    const t = listen({ last: tap('expo.modules.notifications.actions.DEFAULT') });
    t.open();
    t.event(tap('expo.modules.notifications.actions.DEFAULT'));
    expect(t.inApp).toEqual([answer('open')]);
  });
});

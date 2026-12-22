// One foreground handler serves every notification of bapp, subscription reminders included (SPEC.md section 15).
import * as Notifications from 'expo-notifications';

import { NativePhoneNotificationsRepository } from './native';

jest.mock('expo-modules-core', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-notifications', () => ({
  PermissionStatus: {},
  AndroidImportance: {},
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  setNotificationCategoryAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async () => ''),
}));

describe('a notification that comes while bapp is open', () => {
  it.each<{ case: string; data: object; sound: boolean }>([
    { case: 'a subscription reminder keeps its sound', data: { kind: 'subscription_reminder', subscriptionId: 's1', chargeOn: '2026-12-16' }, sound: true },
    { case: 'a new account question is silent', data: { kind: 'new-account', bankId: 'hdfc', last4: '5678' }, sound: false },
  ])('$case', async ({ data, sound }) => {
    await new NativePhoneNotificationsRepository().postAccountQuestion({ bankId: 'hdfc', last4: '5678' }, { title: 't', body: 'b' });
    const handler = jest.mocked(Notifications.setNotificationHandler).mock.calls.at(-1)![0]!;
    expect(await handler.handleNotification({ request: { content: { data } } } as never)).toMatchObject({ shouldShowBanner: true, shouldPlaySound: sound });
  });
});

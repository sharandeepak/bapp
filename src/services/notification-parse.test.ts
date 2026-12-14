import type { UpiAppId } from '@/types/settings';

import { appOfSignal, maskDigits, notificationSignalId } from './notification-parse';

// parseUpiNotification and payeeNameKey run on the rows of modules/sms-inbox/contract/card-rules.json
// (card-contract.test.ts), which UpiNotification.kt and OutsideCard.kt run too.

// Story 28: samples keep the wording, never the numbers.
describe('maskDigits', () => {
  it.each<{ case: string; text: string; expected: string }>([
    { case: 'amount and reference', text: '₹1,250 paid. UPI Ref 612345678901', expected: '₹#,### paid. UPI Ref ############' },
    { case: 'phone number in a UPI ID', text: 'Paid to 9876543210@ybl', expected: 'Paid to ##########@ybl' },
    { case: 'no digits', text: 'Payment successful', expected: 'Payment successful' },
    { case: 'empty', text: '', expected: '' },
  ])('$case', ({ text, expected }) => {
    expect(maskDigits(text)).toBe(expected);
  });
});

// Story 30: a notification signal id names its app, so Entry detail can say "From GPay notification".
describe('notificationSignalId and appOfSignal', () => {
  it.each<{ case: string; id: string | null; expected: UpiAppId | null }>([
    { case: 'an id made for GPay', id: notificationSignalId('gpay', '9f1c'), expected: 'gpay' },
    { case: 'an id made for PhonePe', id: notificationSignalId('phonepe', 'sim-3'), expected: 'phonepe' },
    { case: 'an Android SMS id', id: '1234', expected: null },
    { case: 'a simulated SMS id', id: 'sim-7', expected: null },
    { case: 'an unknown app', id: 'n-amazonpay-1', expected: null },
    { case: 'no id', id: null, expected: null },
  ])('$case', ({ id, expected }) => {
    expect(appOfSignal(id)).toBe(expected);
  });

  it('starts with n-, so it never clashes with an Android SMS id', () => {
    expect(notificationSignalId('cred', 'x')).toBe('n-cred-x');
  });
});

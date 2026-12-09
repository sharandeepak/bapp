import type { ParsedDebitSms } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import { appOfSignal, maskDigits, notificationSignalId, parseUpiNotification, payeeNameKey } from './notification-parse';

const AT = '2026-12-20T04:31:00.000Z';
const REF = '612345678901';

const debit = (over: Partial<ParsedDebitSms>): ParsedDebitSms => ({ amount: 12000, payeeUpiId: null, payeeName: null, upiRef: null, ...over });

// .scratch/payment-signals/spec.md, parsing notifications. The exact wording per app is not known
// yet: rows marked "assumed" use the patterns known so far. Real samples from sample capture
// (story 28) become rows here before the parser is called done.
describe('parseUpiNotification', () => {
  it.each<{ case: string; app: UpiAppId; title: string; body: string; expected: ParsedDebitSms | null }>([
    // Success words: paid, sent, payment successful, debited.
    { case: 'assumed GPay: amount and payee in the title', app: 'gpay', title: '₹120 paid to Sharma Tea Stall', body: '', expected: debit({ payeeName: 'Sharma Tea Stall' }) },
    { case: 'assumed GPay: payee as the title, amount in the body', app: 'gpay', title: 'Sharma Tea Stall', body: 'You paid ₹120.00', expected: debit({ payeeName: 'Sharma Tea Stall' }) },
    { case: 'assumed PhonePe: "Payment Successful" title, "Paid ... to" body', app: 'phonepe', title: 'Payment Successful', body: 'Paid ₹120 to Sharma Tea Stall.', expected: debit({ payeeName: 'Sharma Tea Stall' }) },
    { case: 'sent with a thousands separator and a reference', app: 'phonepe', title: '₹1,250 sent to Ravi Kumar', body: 'UPI Ref: 612345678901', expected: debit({ amount: 125000, payeeName: 'Ravi Kumar', upiRef: REF }) },
    { case: 'assumed Paytm: Rs. amount, name ends before "using"', app: 'paytm', title: 'Paid Successfully', body: 'Rs.120 paid to SHARMA TEA STALL using Paytm UPI. UPI Ref No 612345678901', expected: debit({ payeeName: 'SHARMA TEA STALL', upiRef: REF }) },
    { case: 'payment successful to a UPI ID: ID kept, no name', app: 'cred', title: 'payment successful', body: '₹499 paid to swiggy@icici', expected: debit({ amount: 49900, payeeUpiId: 'swiggy@icici' }) },
    { case: 'debited with an RRN reference', app: 'bhim', title: 'BHIM', body: 'Debited ₹40 to chai@ybl. RRN 612345678901', expected: debit({ amount: 4000, payeeUpiId: 'chai@ybl', upiRef: REF }) },
    { case: 'amount with paise', app: 'gpay', title: '₹99.50 paid to Chai Point', body: '', expected: debit({ amount: 9950, payeeName: 'Chai Point' }) },
    { case: 'INR amount, name ends before "on"', app: 'phonepe', title: 'Money sent', body: 'INR 500 sent to Ravi Kumar on 20 Dec', expected: debit({ amount: 50000, payeeName: 'Ravi Kumar' }) },
    { case: 'UPI Lite payment counts like any other', app: 'gpay', title: '₹20 paid to Auto Stand', body: 'Paid with UPI Lite', expected: debit({ amount: 2000, payeeName: 'Auto Stand' }) },
    { case: 'payee name and UPI ID together', app: 'phonepe', title: 'Paid ₹120 to Sharma Tea Stall', body: 'sharmatea@ybl', expected: debit({ payeeName: 'Sharma Tea Stall', payeeUpiId: 'sharmatea@ybl' }) },
    { case: 'the app name as title is not a payee', app: 'gpay', title: 'Google Pay', body: 'You paid ₹120', expected: debit({}) },
    // Rejects: money in, requests, failures, waiting states and promotions.
    { case: 'money received', app: 'gpay', title: '₹500 received from Ravi Kumar', body: 'Paid to your bank account', expected: null },
    { case: 'payment request', app: 'gpay', title: 'Payment request', body: 'Ravi Kumar requested ₹200. Paid by 21 Dec?', expected: null },
    { case: 'request to pay', app: 'phonepe', title: 'Ravi has sent you a request', body: 'Pay ₹200', expected: null },
    { case: 'failed payment', app: 'phonepe', title: 'Payment failed', body: '₹120 to Sharma Tea Stall could not be paid', expected: null },
    { case: 'declined payment', app: 'paytm', title: 'Payment declined', body: '₹120 to Sharma Tea Stall was not sent', expected: null },
    { case: 'pending payment', app: 'gpay', title: 'Payment pending', body: '₹120 to Sharma Tea Stall. Money will be sent soon', expected: null },
    { case: 'processing payment, before the update to paid', app: 'gpay', title: 'Processing', body: '₹120 to Sharma Tea Stall is being sent', expected: null },
    { case: 'cashback', app: 'gpay', title: 'You won ₹10 cashback', body: 'Paid to your bank account', expected: null },
    { case: 'reward', app: 'phonepe', title: 'Reward unlocked', body: '₹25 sent to your wallet', expected: null },
    { case: 'offer', app: 'paytm', title: 'Offer for you', body: 'Get ₹100 off when you pay ₹500 or more', expected: null },
    { case: 'reminder', app: 'cred', title: 'Reminder', body: 'Pay ₹1,200 electricity bill. Last time you paid on time', expected: null },
    { case: 'bill due', app: 'cred', title: 'Electricity bill due', body: '₹1,200 due on 25 Dec. You paid ₹1,100 last month', expected: null },
    { case: 'refund', app: 'phonepe', title: 'Refund sent', body: '₹120 refunded to your account', expected: null },
    { case: 'credited', app: 'paytm', title: 'Payment successful', body: '₹120 credited to your bank account', expected: null },
    { case: 'reversed', app: 'gpay', title: '₹120 paid to Sharma Tea Stall', body: 'The payment was reversed', expected: null },
    { case: 'won', app: 'gpay', title: 'You won ₹50', body: 'Sent to your bank account', expected: null },
    // Story 31: an amount that cannot be read is skipped, not guessed.
    { case: 'success word with no amount', app: 'gpay', title: 'Payment successful', body: 'Paid to Sharma Tea Stall', expected: null },
    { case: 'zero amount', app: 'gpay', title: '₹0 paid to Sharma Tea Stall', body: '', expected: null },
    { case: 'amount with three decimals is not read', app: 'gpay', title: '₹1.234 paid to Sharma Tea Stall', body: '', expected: null },
    { case: 'three decimals that are zeros are not read either', app: 'gpay', title: '₹1.000 paid to Sharma Tea Stall', body: '', expected: null },
    { case: 'no success word', app: 'gpay', title: 'Sharma Tea Stall', body: '₹120', expected: null },
    { case: 'empty notification', app: 'gpay', title: '', body: '', expected: null },
  ])('$case', ({ app, title, body, expected }) => {
    expect(parseUpiNotification(app, title, body, AT)).toEqual(expected);
  });
});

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

// .scratch/payment-signals/spec.md, scan pipeline: memory learns and looks up by normalised payee name.
describe('payeeNameKey', () => {
  it.each<{ case: string; name: string | null; expected: string | null }>([
    { case: 'lower-case, single spaces', name: 'Sharma  Tea Stall', expected: 'sharma tea stall' },
    { case: 'bank capitals match app title case', name: 'SHARMA TEA STALL', expected: 'sharma tea stall' },
    { case: 'punctuation is a space', name: 'Sharma Tea-Stall.', expected: 'sharma tea stall' },
    { case: 'surrounding spaces', name: '  Chai Point ', expected: 'chai point' },
    { case: 'digits only is no name', name: '12345', expected: null },
    { case: 'empty is no name', name: '', expected: null },
    { case: 'null is no name', name: null, expected: null },
  ])('$case', ({ name, expected }) => {
    expect(payeeNameKey(name)).toBe(expected);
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

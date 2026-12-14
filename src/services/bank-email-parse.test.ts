import type { BankEmailParse, EmailDebit, PrintedTime } from '@/types/mail';

import { bankForSender, emailSignalTime, parseBankEmail } from './bank-email-parse';
import { BANK_PROFILES, HDFC } from './bank-profiles';

// HDFC samples built from the template in .scratch/bank-email/spec.md ("What the known templates
// carry": date only, account last four, 12-digit UPI reference, masked VPA and name). They are
// not real emails: real masked samples must replace them before HDFC counts as a supported bank.
const HDFC_SUBJECT = '❗  You have done a UPI txn. Check details!';
const hdfcBody = (sentence: string) =>
  `Dear Customer,\n\n${sentence}\n\nIf you did not authorize this transaction, please report it immediately by calling 18002586161 Or SMS BLOCK UPI to 7308080808.\n\nWarm Regards,\nHDFC Bank`;
const FROM = 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>';

const debit = (over: Partial<EmailDebit>): BankEmailParse => ({
  kind: 'debit',
  debit: { amount: 20000, accountLast4: '4321', payeeUpiId: null, payeeName: null, upiRef: null, printed: null, ...over },
});
const DATE_ONLY: PrintedTime = { date: '2026-12-14', time: null };

// .scratch/bank-email/spec.md, bank profiles and parsers; SPEC.md section 5, bank email parsing.
describe('parseBankEmail: HDFC', () => {
  it.each<{ case: string; subject?: string; body: string; expected: BankEmailParse }>([
    {
      case: 'UPI debit to a full VPA with a name',
      body: hdfcBody('Rs.200.00 has been debited from account 4321 to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26. Your UPI transaction reference number is 634812345678.'),
      expected: debit({ payeeUpiId: 'sharmatea@ybl', payeeName: 'SHARMA TEA STALL', upiRef: '634812345678', printed: DATE_ONLY }),
    },
    {
      case: 'masked VPA: no payee UPI ID, the name is kept',
      body: hdfcBody('Rs.45.00 has been debited from account **4321 to VPA ra******@okicici RAVI KUMAR on 14-12-26. Your UPI transaction reference number is 634899990001.'),
      expected: debit({ amount: 4500, payeeName: 'RAVI KUMAR', upiRef: '634899990001', printed: DATE_ONLY }),
    },
    {
      case: 'VPA masked with X: no payee UPI ID',
      body: hdfcBody('Rs.1,250.50 has been debited from account XX4321 to VPA XXXXXXXX45@ybl on 14-12-26. Your UPI transaction reference number is 634899990002.'),
      expected: debit({ amount: 125050, upiRef: '634899990002', printed: DATE_ONLY }),
    },
    {
      case: 'line breaks and extra spaces from the HTML part',
      body: hdfcBody('Rs.200.00  has been debited\nfrom account 4321 to VPA\nsharmatea@ybl SHARMA TEA STALL on\n14-12-26. Your UPI transaction reference number is\n634812345678.'),
      expected: debit({ payeeUpiId: 'sharmatea@ybl', payeeName: 'SHARMA TEA STALL', upiRef: '634812345678', printed: DATE_ONLY }),
    },
    {
      case: 'credit: not a debit',
      body: hdfcBody('Rs.500.00 is successfully credited to your account **4321 by VPA friend@okaxis ASHA RAO on 14-12-26. Your UPI transaction reference number is 634800000002.'),
      expected: { kind: 'not-debit' },
    },
    {
      case: 'statement: not a debit',
      subject: 'Your HDFC Bank e-Statement for November 2026',
      body: 'Dear Customer,\n\nYour account statement for account XX4321 for the period 01-11-26 to 30-11-26 is attached. The total debited this month was Rs.12,400.00.\n\nWarm Regards,\nHDFC Bank',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'OTP: not a debit',
      subject: 'OTP for your transaction',
      body: '123456 is the OTP for your UPI transaction of Rs.200.00 from account XX4321. Do not share it with anyone.',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'reversal: not a debit',
      body: hdfcBody('Rs.200.00 debited from account 4321 on 14-12-26 has been reversed to your account. UPI transaction reference number 634812345678.'),
      expected: { kind: 'not-debit' },
    },
    {
      case: 'offer email: not a debit',
      subject: 'Get 10% cashback on UPI payments this weekend',
      body: 'Pay with HDFC Bank UPI and get cashback up to Rs.100. T&C apply.',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'debit alert with the amount missing: unreadable',
      body: hdfcBody('Rs. has been debited from account 4321 to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26. Your UPI transaction reference number is 634812345678.'),
      expected: { kind: 'unreadable' },
    },
    {
      case: 'debit alert in a new wording with no amount: unreadable',
      body: hdfcBody('Your UPI payment has been debited. View the details in the HDFC Bank app.'),
      expected: { kind: 'unreadable' },
    },
    {
      case: 'zero amount: unreadable',
      body: hdfcBody('Rs.0.00 has been debited from account 4321 to VPA sharmatea@ybl on 14-12-26.'),
      expected: { kind: 'unreadable' },
    },
  ])('$case', ({ subject = HDFC_SUBJECT, body, expected }) => {
    expect(parseBankEmail(HDFC, { from: FROM, subject, body })).toEqual(expected);
  });
});

// Spec, shared extractor: amount in Rs, Rs., INR or ₹; account as XX1234 or **1234; printed date and time.
describe('parseBankEmail: shared extractor', () => {
  const bank = { id: 'test', name: 'Test Bank', senders: ['alerts@test.bank.in'], subjectWords: ['debit'] };
  it.each<{ case: string; body: string; expected: BankEmailParse }>([
    {
      case: 'INR with date and time, reference and name in the UPI narration',
      body: 'INR 99.00 debited from A/c no. XX9876 on 14-12-26 10:42:11 IST. Info: UPI/P2M/634800000004/SWIGGY. Not you? Call us.',
      expected: debit({ amount: 9900, accountLast4: '9876', payeeName: 'SWIGGY', upiRef: '634800000004', printed: { date: '2026-12-14', time: '10:42:11' } }),
    },
    {
      case: '₹, month name and a 12-hour time',
      body: '₹120 was debited from your account ending 9876 on 14-Dec-2026 at 09:05 PM. UPI Ref: 634800000005.',
      expected: debit({ amount: 12000, accountLast4: '9876', upiRef: '634800000005', printed: { date: '2026-12-14', time: '21:05:00' } }),
    },
    {
      case: 'no date and no account',
      body: 'Rs 75 sent via UPI to swiggy@icici. Ref No 634800000006.',
      expected: debit({ amount: 7500, accountLast4: null, payeeUpiId: 'swiggy@icici', upiRef: '634800000006' }),
    },
    {
      case: 'a support email address is not a payee UPI ID',
      body: 'Rs.200 debited from A/c **9876 via UPI. Write to support@test.bank.in if not you.',
      expected: debit({ accountLast4: '9876' }),
    },
    {
      case: 'a printed time with second 60 is no time: the date only',
      body: 'Rs.200 debited from A/c **9876 on 14-12-26 10:42:60 via UPI.',
      expected: debit({ accountLast4: '9876', printed: { date: '2026-12-14', time: null } }),
    },
    {
      case: 'a printed day the month does not have is no date',
      body: 'Rs.200 debited from A/c **9876 on 31-02-26 10:42:11 via UPI.',
      expected: debit({ accountLast4: '9876' }),
    },
    {
      case: '29 February in a leap year is a date',
      body: 'Rs.200 debited from A/c **9876 on 29-02-28 10:42:11 via UPI.',
      expected: debit({ accountLast4: '9876', printed: { date: '2028-02-29', time: '10:42:11' } }),
    },
    {
      case: 'a 12-digit phone number is not the reference',
      body: 'Rs.200 debited from A/c **9876 via UPI. Call 180025861612 if not you.',
      expected: debit({ accountLast4: '9876' }),
    },
  ])('$case', ({ body, expected }) => {
    expect(parseBankEmail(bank, { from: 'alerts@test.bank.in', subject: 'Debit alert', body })).toEqual(expected);
  });
});

// Spec, bank profiles: each bank lists every alert sender, old and `.bank.in`.
describe('bankForSender', () => {
  it.each<{ case: string; from: string; expected: string | null }>([
    { case: 'new .bank.in address', from: 'alerts@hdfcbank.bank.in', expected: 'hdfc' },
    { case: 'old address', from: 'alerts@hdfcbank.net', expected: 'hdfc' },
    { case: 'display name and angle brackets, any case', from: 'HDFC Bank InstaAlerts <Alerts@HDFCBank.net>', expected: 'hdfc' },
    { case: 'another sender at the bank', from: 'offers@hdfcbank.net', expected: null },
    { case: 'not a bank', from: 'friend@example.com', expected: null },
    { case: 'empty', from: '', expected: null },
  ])('$case', ({ from, expected }) => {
    expect(bankForSender(from, BANK_PROFILES)?.id ?? null).toBe(expected);
  });
});

// Spec, signal time: the printed transaction time, else the sent-date header. Never the fetch time.
describe('emailSignalTime', () => {
  const SENT = '2026-12-14T05:13:07.000Z';
  const RECEIVED = '2026-12-14T05:13:09.000Z';
  it.each<{ case: string; printed: PrintedTime | null; sentAt: string | null; expected: string }>([
    { case: 'printed date and time, read as India time', printed: { date: '2026-12-14', time: '10:42:11' }, sentAt: SENT, expected: '2026-12-14T05:12:11.000Z' },
    { case: 'printed time just after midnight India time is the previous UTC day', printed: { date: '2026-12-15', time: '00:10:00' }, sentAt: SENT, expected: '2026-12-14T18:40:00.000Z' },
    { case: 'date only: the sent-date header', printed: { date: '2026-12-14', time: null }, sentAt: SENT, expected: SENT },
    { case: 'no printed date: the sent-date header', printed: null, sentAt: SENT, expected: SENT },
    { case: 'no printed date and no sent-date header: when the provider received it', printed: null, sentAt: null, expected: RECEIVED },
    { case: 'date only and no sent-date header: when the provider received it', printed: { date: '2026-12-14', time: null }, sentAt: null, expected: RECEIVED },
  ])('$case', ({ printed, sentAt, expected }) => {
    expect(emailSignalTime(printed, sentAt, RECEIVED)).toBe(expected);
  });
});

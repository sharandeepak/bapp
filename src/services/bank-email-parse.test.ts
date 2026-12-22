import type { BankEmailParse, EmailDebit, PrintedTime } from '@/types/mail';

import { bankForSender, emailSignalTime, parseBankEmail } from './bank-email-parse';
import { BANK_DIRECTORY } from './bank-directory';
import { BANK_PROFILES, HDFC, isBetaEmail } from './bank-profiles';
import { BANKS } from './banks';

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
      case: 'an OTP email whose own sentence says not to share it: not a debit',
      body: 'Your OTP to approve the UPI txn, do not share it with anyone: 482913. Rs.500.00 to be paid to swiggy@ybl.',
      expected: { kind: 'not-debit' },
    },
    {
      case: '"Do not share this OTP" names a real OTP: not a debit',
      body: '482913 approves Rs.500.00 to be paid to swiggy@ybl. Do not share this OTP with anyone.',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'notice of a scheduled debit: not a debit yet',
      body: 'A debit of Rs.649.00 towards Netflix is scheduled on 20-12-26 from A/c XX4321.',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'auto debit reminder: not a debit',
      body: 'Pay your bill of Rs.5,000.00 with auto debit by 20-12-26 from A/c XX4321.',
      expected: { kind: 'not-debit' },
    },
    {
      case: 'an offer for an account that "has a debit card": not a debit',
      body: 'If your account has a debit card, get Rs.500.00 cashback.',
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
    { case: 'a beta bank by its listed address', from: 'Axis Bank <alerts@axis.bank.in>', expected: 'axis' },
    { case: 'a beta bank with a listed address: another sender there is not read', from: 'offers@axis.bank.in', expected: null },
    { case: 'a beta bank with no known address: any sender at its domain', from: 'Canara Bank <canaraalerts@canarabank.bank.in>', expected: 'canara' },
    { case: 'a beta bank with no known address: a subdomain, any case', from: 'x@Alerts.PNB.bank.in', expected: 'pnb' },
    { case: 'a domain that only ends like the bank domain', from: 'x@notcanarabank.bank.in', expected: null },
    { case: 'the bank domain inside another domain', from: 'x@canarabank.bank.in.example.com', expected: null },
    { case: 'a bank with no profile', from: 'alerts@uco.bank.in', expected: null },
    { case: 'not a bank', from: 'friend@example.com', expected: null },
    { case: 'a bank address in the display name of another sender', from: '"Canara <alerts@canarabank.bank.in>" <x@example.com>', expected: null },
    { case: 'a second @ after the bank domain', from: 'x@canarabank.bank.in@example.com', expected: null },
    { case: 'empty', from: '', expected: null },
  ])('$case', ({ from, expected }) => {
    expect(bankForSender(from, BANK_PROFILES)?.id ?? null).toBe(expected);
  });
});

// SPEC.md section 5, beta banks: 14 banks whose alerts bapp reads before a real sample proved them.
describe('beta bank profiles', () => {
  it('HDFC is supported; the other 14 banks bapp knows by SMS are in beta, in the same order', () => {
    expect(BANK_PROFILES.map((p) => p.id)).toEqual(BANKS.map((b) => b.id));
    expect(BANK_PROFILES.filter((p) => !p.beta).map((p) => p.id)).toEqual(['hdfc']);
  });

  it('only the four with no known address match by domain, and every bank can be searched', () => {
    expect(BANK_PROFILES.filter((p) => p.senderDomains).map((p) => p.id)).toEqual(['pnb', 'canara', 'indian', 'federal']);
    for (const p of BANK_PROFILES) expect(p.senders.length + (p.senderDomains?.length ?? 0)).toBeGreaterThan(0);
    for (const p of BANK_PROFILES) for (const d of p.senderDomains ?? []) expect(BANK_DIRECTORY.find((b) => b.id === p.id)?.domains).toContain(d);
  });

  it.each<{ case: string; source: 'sms' | 'email' | 'notification'; bankId: string | null; expected: boolean }>([
    { case: 'an email from a beta bank', source: 'email', bankId: 'canara', expected: true },
    { case: 'an email from a supported bank', source: 'email', bankId: 'hdfc', expected: false },
    { case: 'an SMS from the same bank is not beta', source: 'sms', bankId: 'canara', expected: false },
    { case: 'a notification names no bank', source: 'notification', bankId: null, expected: false },
  ])('isBetaEmail: $case', ({ source, bankId, expected }) => {
    expect(isBetaEmail({ source, bankId })).toBe(expected);
  });
});

// SPEC.md section 5, beta banks. These wordings are made up from public descriptions, not real
// emails: a real masked sample must replace a bank's rows before it leaves beta.
describe('parseBankEmail: beta bank wordings (not real samples)', () => {
  const on = (time: string | null = null): PrintedTime => ({ date: '2026-12-14', time });
  it.each<{ case: string; subject?: string; body: string; expected: BankEmailParse }>([
    { case: 'SBI: "has a debit by transfer", account masked down to six digits', body: 'Dear Customer, Your A/C XXXXX654321 has a debit by transfer of Rs 200.00 on 14/12/26. Avl Bal Rs 1,000.00.', expected: debit({ printed: on() }) },
    { case: 'SBI: "has a credit by transfer" is not a debit', body: 'Dear Customer, Your A/C XXXXX654321 has a credit by transfer of Rs 200.00 on 14/12/26. If you see a debit of Rs 1 you did not make, call us.', expected: { kind: 'not-debit' } },
    { case: 'Canara: three account digits name no account', body: 'An amount of INR 200.00 has been DEBITED to your account XXX321 on 14/12/2026. Total Avail.bal INR 1,000.00.', expected: debit({ accountLast4: null, printed: on() }) },
    { case: 'three account digits, then the payee account in full: the payee account is not yours', body: 'Your ICICI Bank Acct XX321 debited for Rs 200.00 on 14-Dec-26; credited to Acct XX8888.', expected: debit({ accountLast4: null, printed: on() }) },
    { case: 'a footer that warns about a 4-digit PIN and OTP does not hide the debit', body: 'INR 200.00 debited from A/c XX4321. Do not share your 4-digit PIN or OTP with anyone.', expected: debit({}) },
    { case: 'ICICI: UPI narration without P2A or P2M', body: 'Your ICICI Bank Account XX321 has been debited with INR 200.00 on 14-Dec-26. Info: UPI/634812345678/SHARMA TEA.', expected: debit({ accountLast4: null, payeeName: 'SHARMA TEA', upiRef: '634812345678', printed: on() }) },
    { case: 'Axis: labelled fields with a time', body: 'Amount Debited: INR 200.00 Account Number: XX4321 Date & Time: 14-12-26, 10:42:11 IST Transaction Info: UPI/P2M/634812345678/SHARMA TEA', expected: debit({ payeeName: 'SHARMA TEA', upiRef: '634812345678', printed: on('10:42:11') }) },
    { case: 'Kotak: payee UPI ID and "UPI Reference Number"', body: 'Rs. 200.00 is debited from your Account XXXXXX4321 for UPI payment to sharmatea@ybl on 14/12/2026. UPI Reference Number: 634812345678', expected: debit({ payeeUpiId: 'sharmatea@ybl', upiRef: '634812345678', printed: on() }) },
    { case: 'the balance printed first is not the amount', body: 'Avl Bal: INR 1,000.00. INR 200.00 debited from A/c XX4321.', expected: debit({}) },
    { case: 'only a balance: unreadable, not a spend of the balance', body: 'Your A/c XX4321 is debited. Available balance is INR 1,000.00.', expected: { kind: 'unreadable' } },
    { case: 'a footer that warns about OTPs does not hide the debit', body: 'INR 200.00 debited from A/c XX4321.\nNever share your OTP, PIN or CVV with anyone.', expected: debit({}) },
    { case: 'a footer "the bank never asks for your OTP"', body: 'INR 200.00 debited from A/c XX4321. Test Bank never asks for your OTP or password.', expected: debit({}) },
    { case: 'an OTP email with the same footer is still not a debit', body: '123456 is the OTP for a debit of Rs.200.00 from A/c XX4321. Never share your OTP with anyone.', expected: { kind: 'not-debit' } },
    { case: 'an OTP warning on one line with an OTP: not a debit', body: 'Do not share OTP 123456 for paying Rs.200.00', expected: { kind: 'not-debit' } },
    { case: 'a debit card offer has no debit', subject: 'Your new debit card', body: 'Get 10% off up to Rs.500 with your debit card.', expected: { kind: 'not-debit' } },
    { case: 'an unmasked long account number names no account', body: 'INR 200.00 debited from A/c 12345678901234.', expected: debit({ accountLast4: null }) },
  ])('$case', ({ subject = 'Transaction alert', body, expected }) => {
    expect(parseBankEmail({ id: 'test', name: 'Test Bank', senders: [], subjectWords: [] }, { from: 'alerts@test.bank.in', subject, body })).toEqual(expected);
  });
});

// The parser runs on the JS thread for every email a fetch reads: a long body must not hang bapp.
describe('parseBankEmail: long bodies', () => {
  it.each<{ case: string; filler: string }>([
    { case: 'one line with no full stop', filler: 'word ' },
    { case: 'the first word of an OTP warning, repeated', filler: 'never ' },
    { case: 'an OTP warning with a code, repeated', filler: 'never share 1234 ' },
    { case: 'a balance, repeated', filler: 'Avl bal: Rs 1 ' },
  ])('200,000 characters under a second: $case', ({ filler }) => {
    const body = `INR 200.00 debited from A/c XX4321 ${filler.repeat(Math.ceil(200_000 / filler.length))}`;
    const started = performance.now();
    expect(parseBankEmail(HDFC, { from: FROM, subject: HDFC_SUBJECT, body })).toEqual(debit({}));
    expect(performance.now() - started).toBeLessThan(1000);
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

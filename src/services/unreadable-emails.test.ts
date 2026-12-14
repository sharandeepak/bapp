import type { MailMessage, UnreadableEmails, UnreadableSample } from '@/types/mail';

import { HDFC } from './bank-profiles';
import { maskedSample, recordUnreadable, SEEN_KEEP, unreadableSampleText, unreadableView } from './unreadable-emails';

const message = (over: Partial<MailMessage> = {}): MailMessage => ({
  id: 'm1',
  from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>',
  subject: 'UPI txn on 14-12-26',
  body: 'Dear Customer, account 4321 was debited. Ref 634812345678. Call 18002586161.',
  receivedAt: '2026-12-14T05:00:00.000Z',
  sentAt: '2026-12-14T05:00:00.000Z',
  ...over,
});
const sample = (body = 'Dear Customer, account #### was debited.'): UnreadableSample => ({ from: 'alerts@hdfcbank.bank.in', subject: 'UPI txn', body });

// SPEC.md section 5, bank email privacy: Share sample sends one alert with digits masked, and bapp
// keeps nothing else from the email.
describe('maskedSample', () => {
  it.each<{ case: string; message: MailMessage; expected: UnreadableSample }>([
    {
      case: 'every digit in subject and body is masked, the sender is the address only',
      message: message(),
      expected: { from: 'alerts@hdfcbank.bank.in', subject: 'UPI txn on ##-##-##', body: 'Dear Customer, account #### was debited. Ref ############. Call ###########.' },
    },
    { case: 'a bare sender address is lower-cased', message: message({ from: 'Alerts@HDFCBank.net', subject: 'Alert', body: 'No digits' }), expected: { from: 'alerts@hdfcbank.net', subject: 'Alert', body: 'No digits' } },
    { case: 'digits in other scripts are masked too', message: message({ subject: '', body: 'Rs. ४५६ debited' }), expected: { from: 'alerts@hdfcbank.bank.in', subject: '', body: 'Rs. ### debited' } },
    { case: 'an empty email', message: message({ subject: '', body: '' }), expected: { from: 'alerts@hdfcbank.bank.in', subject: '', body: '' } },
  ])('$case', ({ message: m, expected }) => {
    expect(maskedSample(m)).toEqual(expected);
  });

  it('keeps no time, id or other field of the email', () => {
    expect(Object.keys(maskedSample(message())).sort()).toEqual(['body', 'from', 'subject']);
  });
});

// .scratch/bank-email/spec.md, mail sync step 5: count unreadable alerts per bank.
describe('recordUnreadable', () => {
  const found = (key: string, bankId = 'hdfc', body?: string) => ({ bankId, key, sample: sample(body) });
  it.each<{ case: string; store: UnreadableEmails; found: ReturnType<typeof found>[]; expected: UnreadableEmails }>([
    { case: 'nothing found: unchanged', store: {}, found: [], expected: {} },
    { case: 'the first unreadable alert', store: {}, found: [found('mb1/m1')], expected: { hdfc: { count: 1, seen: ['mb1/m1'], sample: sample() } } },
    {
      case: 'two alerts in one fetch: counted twice, the later sample kept',
      store: {},
      found: [found('mb1/m1', 'hdfc', 'first'), found('mb1/m2', 'hdfc', 'second')],
      expected: { hdfc: { count: 2, seen: ['mb1/m1', 'mb1/m2'], sample: sample('second') } },
    },
    {
      case: 'an alert read again (overlap window, restart) is not counted twice',
      store: { hdfc: { count: 1, seen: ['mb1/m1'], sample: sample('first') } },
      found: [found('mb1/m1', 'hdfc', 'first')],
      expected: { hdfc: { count: 1, seen: ['mb1/m1'], sample: sample('first') } },
    },
    {
      case: 'the same message id in the other mailbox counts',
      store: { hdfc: { count: 1, seen: ['mb1/m1'], sample: sample() } },
      found: [found('mb2/m1')],
      expected: { hdfc: { count: 2, seen: ['mb1/m1', 'mb2/m1'], sample: sample() } },
    },
    {
      case: 'banks are counted apart',
      store: { hdfc: { count: 3, seen: ['mb1/m1'], sample: sample() } },
      found: [found('mb1/m9', 'axis')],
      expected: { hdfc: { count: 3, seen: ['mb1/m1'], sample: sample() }, axis: { count: 1, seen: ['mb1/m9'], sample: sample() } },
    },
  ])('$case', ({ store, found: f, expected }) => {
    expect(recordUnreadable(store, f)).toEqual(expected);
  });

  it(`keeps only the newest ${SEEN_KEEP} keys, and the count keeps growing`, () => {
    const keys = Array.from({ length: SEEN_KEEP + 1 }, (_, i) => `mb1/m${i}`);
    const result = recordUnreadable({}, keys.map((k) => found(k)));
    expect(result.hdfc.count).toBe(SEEN_KEEP + 1);
    expect(result.hdfc.seen).toEqual(keys.slice(1));
  });

  it('does not change the store it was given', () => {
    const store: UnreadableEmails = { hdfc: { count: 1, seen: ['mb1/m1'], sample: sample() } };
    recordUnreadable(store, [found('mb1/m2')]);
    expect(store).toEqual({ hdfc: { count: 1, seen: ['mb1/m1'], sample: sample() } });
  });
});

// SPEC.md section 8, Payment detection screen: "3 bank emails couldn't be read" with Share sample,
// when the count is above zero.
describe('unreadableView', () => {
  const bank = (count: number) => ({ count, seen: [], sample: sample() });
  it.each<{ case: string; store: UnreadableEmails; expected: ReturnType<typeof unreadableView> }>([
    { case: 'none: no row', store: {}, expected: null },
    { case: 'a bank with zero: no row', store: { hdfc: bank(0) }, expected: null },
    { case: 'one', store: { hdfc: bank(1) }, expected: { count: 1, line: "1 bank email couldn't be read" } },
    { case: 'three', store: { hdfc: bank(3) }, expected: { count: 3, line: "3 bank emails couldn't be read" } },
    { case: 'summed across banks', store: { hdfc: bank(2), axis: bank(1) }, expected: { count: 3, line: "3 bank emails couldn't be read" } },
  ])('$case', ({ store, expected }) => {
    expect(unreadableView(store)).toEqual(expected);
  });
});

// Story 59: the shared text holds the masked sample, and which bank and how many, nothing else.
describe('unreadableSampleText', () => {
  it.each<{ case: string; store: UnreadableEmails; expected: string | null }>([
    { case: 'nothing to share', store: {}, expected: null },
    {
      case: 'a known bank: its name, the count and the masked sample',
      store: { hdfc: { count: 3, seen: ['mb1/m1'], sample: sample() } },
      expected: "HDFC Bank: 3 couldn't be read\nFrom: alerts@hdfcbank.bank.in\nSubject: UPI txn\n\nDear Customer, account #### was debited.\n",
    },
    {
      case: 'a bank id with no profile shows the id; banks are in id order',
      store: { zeta: { count: 1, seen: [], sample: sample('z') }, hdfc: { count: 1, seen: [], sample: sample('h') } },
      expected: "HDFC Bank: 1 couldn't be read\nFrom: alerts@hdfcbank.bank.in\nSubject: UPI txn\n\nh\n\nzeta: 1 couldn't be read\nFrom: alerts@hdfcbank.bank.in\nSubject: UPI txn\n\nz\n",
    },
  ])('$case', ({ store, expected }) => {
    expect(unreadableSampleText(store, [HDFC])).toBe(expected);
  });
});

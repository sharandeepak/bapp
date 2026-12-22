import type { BankProfile, DirectoryBank, UnsupportedBanks } from '@/types/mail';

import { BANK_DIRECTORY } from './bank-directory';
import { BANK_PROFILES } from './bank-profiles';
import { recordUnsupported, SEEN_KEEP, unsupportedBank, unsupportedSampleText, unsupportedView, type UnsupportedFound } from './unsupported-banks';

const HDFC: BankProfile = { id: 'hdfc', name: 'HDFC Bank', senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'], subjectWords: ['UPI'] };
const DIRECTORY: DirectoryBank[] = [
  { id: 'sbi', name: 'State Bank of India', domains: ['sbi.bank.in', 'sbi.co.in'], senders: ['cbsalerts.sbi@alerts.sbi.bank.in'] },
  { id: 'canara', name: 'Canara Bank', domains: ['canarabank.bank.in'], senders: [] },
  { id: 'hdfc', name: 'HDFC Bank', domains: ['hdfc.bank.in', 'hdfcbank.bank.in', 'hdfcbank.net'], senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'] },
];

// .scratch/bank-email/spec.md, "Finding banks with unknown senders": a discovery match is named from
// its sender alone. A supported bank's own mail is not an unsupported bank.
describe('unsupportedBank', () => {
  it.each<{ case: string; from: string; expected: { key: string; name: string } | null }>([
    { case: 'a known sender of a bank with no profile', from: 'cbsalerts.sbi@alerts.sbi.bank.in', expected: { key: 'sbi', name: 'State Bank of India' } },
    { case: 'a display name and capitals: the address decides', from: 'SBI Alerts <CBSAlerts.SBI@Alerts.SBI.bank.in>', expected: { key: 'sbi', name: 'State Bank of India' } },
    { case: 'an unknown sender at a subdomain of a listed bank', from: 'alerts@mail.canarabank.bank.in', expected: { key: 'canara', name: 'Canara Bank' } },
    { case: 'an unknown sender at a listed bank domain', from: 'noreply@canarabank.bank.in', expected: { key: 'canara', name: 'Canara Bank' } },
    { case: 'an old domain of a listed bank', from: 'onlinesbi@alerts.sbi.co.in', expected: { key: 'sbi', name: 'State Bank of India' } },
    { case: 'a supported bank sender: not unsupported', from: 'alerts@hdfcbank.bank.in', expected: null },
    { case: 'another address of a supported bank (offers): not unsupported', from: 'emailers@hdfcbank.bank.in', expected: null },
    { case: 'a .bank.in bank not on the table: named by its domain', from: 'alerts@saraswat.bank.in', expected: { key: 'saraswat.bank.in', name: 'saraswat.bank.in' } },
    { case: 'a subdomain of an unlisted .bank.in bank: named by the bank domain', from: 'x@alerts.saraswat.bank.in', expected: { key: 'saraswat.bank.in', name: 'saraswat.bank.in' } },
    { case: 'a domain that only looks like a listed one is not that bank', from: 'alerts@notcanarabank.bank.in', expected: { key: 'notcanarabank.bank.in', name: 'notcanarabank.bank.in' } },
    { case: 'not a bank domain (a loose provider match): ignored', from: 'news@bank.in.example.com', expected: null },
    { case: 'a lookalike outside .bank.in: ignored', from: 'alerts@canarabank-bank.in', expected: null },
    { case: 'no address', from: '', expected: null },
  ])('$case', ({ from, expected }) => {
    expect(unsupportedBank(from, [HDFC], DIRECTORY)).toEqual(expected);
  });

  // A beta bank's address is unconfirmed. If its alerts come from another one, they must not vanish.
  it.each<{ case: string; from: string; expected: { key: string; name: string } | null }>([
    { case: 'a beta bank at its listed address: read, so not counted', from: 'alerts@axis.bank.in', expected: null },
    { case: 'a beta bank at another address: counted apart', from: 'alerts2@axis.bank.in', expected: { key: 'axis-other', name: 'Axis Bank' } },
    { case: 'a bank address in the display name of another sender is not that bank', from: '"UCO <alerts@uco.bank.in>" <x@example.com>', expected: null },
    { case: 'a beta bank matched by domain: read, so not counted', from: 'anything@canarabank.bank.in', expected: null },
  ])('beta, $case', ({ from, expected }) => {
    expect(unsupportedBank(from, BANK_PROFILES, BANK_DIRECTORY)).toEqual(expected);
  });

  it('with the shipped tables, HDFC is supported and UCO is not', () => {
    expect(unsupportedBank('alerts@hdfcbank.bank.in', BANK_PROFILES, BANK_DIRECTORY)).toBeNull();
    expect(unsupportedBank('alerts@uco.bank.in', BANK_PROFILES, BANK_DIRECTORY)).toEqual({ key: 'uco', name: 'UCO Bank' });
  });
});

const found = (messageId: string, receivedAt: string, key = 'canara', name = 'Canara Bank', mailboxId = 'mb1'): UnsupportedFound => ({ key, name, mailboxId, messageId, receivedAt });
const T1 = '2026-12-14T05:00:00.000Z';
const T2 = '2026-12-14T06:00:00.000Z';
const latest = (messageId: string, receivedAt: string, mailboxId = 'mb1') => ({ mailboxId, messageId, receivedAt });

// Spec: alerts from a sender with no profile are counted without reading their bodies.
describe('recordUnsupported', () => {
  it.each<{ case: string; store: UnsupportedBanks; found: UnsupportedFound[]; expected: UnsupportedBanks }>([
    { case: 'nothing found: unchanged', store: {}, found: [], expected: {} },
    {
      case: 'two Canara alerts: counted twice, the newer one kept for Share sample',
      store: {},
      found: [found('m2', T2), found('m1', T1)],
      expected: { canara: { name: 'Canara Bank', count: 2, seen: ['mb1/m2', 'mb1/m1'], latest: latest('m2', T2) } },
    },
    {
      case: 'an alert counted before: not counted again',
      store: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/m1'], latest: latest('m1', T1) } },
      found: [found('m1', T1)],
      expected: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/m1'], latest: latest('m1', T1) } },
    },
    {
      case: 'the same message id in another mailbox: counted, it is another email',
      store: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/m1'], latest: latest('m1', T1) } },
      found: [found('m1', T1, 'canara', 'Canara Bank', 'mb2')],
      expected: { canara: { name: 'Canara Bank', count: 2, seen: ['mb1/m1', 'mb2/m1'], latest: latest('m1', T1) } },
    },
    {
      case: 'an older alert found later: counted, the newer sample stays',
      store: { canara: { name: 'Canara Bank', count: 1, seen: ['mb1/m2'], latest: latest('m2', T2) } },
      found: [found('m1', T1)],
      expected: { canara: { name: 'Canara Bank', count: 2, seen: ['mb1/m2', 'mb1/m1'], latest: latest('m2', T2) } },
    },
    {
      case: 'two banks: kept apart',
      store: {},
      found: [found('m1', T1), found('m2', T2, 'saraswat.bank.in', 'saraswat.bank.in')],
      expected: {
        canara: { name: 'Canara Bank', count: 1, seen: ['mb1/m1'], latest: latest('m1', T1) },
        'saraswat.bank.in': { name: 'saraswat.bank.in', count: 1, seen: ['mb1/m2'], latest: latest('m2', T2) },
      },
    },
  ])('$case', ({ store, found: f, expected }) => {
    expect(recordUnsupported(store, f)).toEqual(expected);
  });

  it(`keeps only the newest ${SEEN_KEEP} keys per bank, and the count goes on`, () => {
    const many = Array.from({ length: SEEN_KEEP + 5 }, (_, i) => found(`m${i}`, T1));
    const store = recordUnsupported({}, many);
    expect(store.canara.count).toBe(SEEN_KEEP + 5);
    expect(store.canara.seen).toHaveLength(SEEN_KEEP);
    expect(store.canara.seen[0]).toBe('mb1/m5');
  });
});

// Settings > Payment detection: "Found alerts from Canara Bank. Not supported yet", one row per bank.
describe('unsupportedView', () => {
  it.each<{ case: string; store: UnsupportedBanks; expected: unknown }>([
    { case: 'none: no rows', store: {}, expected: [] },
    {
      case: 'one alert',
      store: { canara: { name: 'Canara Bank', count: 1, seen: [], latest: latest('m1', T1) } },
      expected: [{ key: 'canara', name: 'Canara Bank', line: 'Found alerts from Canara Bank. Not supported yet', detail: '1 alert' }],
    },
    {
      case: 'two banks, sorted by name',
      store: {
        sbi: { name: 'State Bank of India', count: 3, seen: [], latest: latest('m1', T1) },
        canara: { name: 'Canara Bank', count: 2, seen: [], latest: latest('m2', T1) },
      },
      expected: [
        { key: 'canara', name: 'Canara Bank', line: 'Found alerts from Canara Bank. Not supported yet', detail: '2 alerts' },
        { key: 'sbi', name: 'State Bank of India', line: 'Found alerts from State Bank of India. Not supported yet', detail: '3 alerts' },
      ],
    },
    { case: 'a count of zero: no row', store: { canara: { name: 'Canara Bank', count: 0, seen: [], latest: latest('m1', T1) } }, expected: [] },
    {
      case: 'counted before the bank got a profile: no row, bapp reads it now',
      store: { hdfc: { name: 'HDFC Bank', count: 4, seen: [], latest: latest('m1', T1) } },
      expected: [],
    },
    {
      case: 'a beta bank at an address bapp does not read',
      store: { 'axis-other': { name: 'Axis Bank', count: 1, seen: [], latest: latest('m1', T1) } },
      expected: [{ key: 'axis-other', name: 'Axis Bank', line: "Found alerts from Axis Bank at an address bapp doesn't read yet", detail: '1 alert' }],
    },
  ])('$case', ({ store, expected }) => {
    expect(unsupportedView(store, [HDFC])).toEqual(expected);
  });
});

// Share sample: the one alert, digits masked, with the bank and the count.
describe('unsupportedSampleText', () => {
  it('names the bank and count, then the masked sender, subject and body', () => {
    const text = unsupportedSampleText(
      { name: 'Canara Bank', count: 2, seen: [], latest: latest('m1', T1) },
      { from: 'Canara Bank <alerts@canarabank.bank.in>', subject: 'Debit alert 14-12-26', body: 'A/c 1234 debited Rs 50.00' },
    );
    expect(text).toBe('Canara Bank: 2 alerts, not supported yet\nFrom: alerts@canarabank.bank.in\nSubject: Debit alert ##-##-##\n\nA/c #### debited Rs ##.##\n');
  });
});

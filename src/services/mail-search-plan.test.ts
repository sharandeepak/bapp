// Runs with TZ=Asia/Kolkata (jest setup): local midnight is 18:30 UTC.
import type { TrackedAccount } from '@/types/accounts';
import type { BankProfile, DirectoryBank, MailQuery } from '@/types/mail';

import { BANK_DIRECTORY } from './bank-directory';
import { BANK_PROFILES } from './bank-profiles';
import { DISCOVERY, planSearch, type SearchPlan, type SearchPlanInput } from './mail-search-plan';

const T0 = Date.parse('2026-12-14T05:00:00.000Z'); // 10:30 in India
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0 + ms).toISOString();
const CONNECTED = '2026-12-01T00:00:00.000Z';
const MONTH_START = '2026-11-30T18:30:00.000Z';
/** Local midnight that starts 14 December. */
const TODAY_START = '2026-12-13T18:30:00.000Z';
/** The regular window: the last successful fetch (30 minutes ago) minus 10 minutes. */
const REGULAR = at(-40 * MIN);

const HDFC: BankProfile = { id: 'hdfc', name: 'HDFC Bank', senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'], subjectWords: ['UPI', 'txn', 'debited'] };
const AXIS: BankProfile = { id: 'axis', name: 'Axis Bank', senders: ['alerts@axis.bank.in'], subjectWords: ['debited', 'Debit'] };
const DIRECTORY: DirectoryBank[] = [
  { id: 'sbi', name: 'State Bank of India', domains: ['sbi.bank.in'], senders: ['cbsalerts.sbi@alerts.sbi.bank.in'] },
  { id: 'canara', name: 'Canara Bank', domains: ['canarabank.bank.in'], senders: [] },
  { id: 'hdfc', name: 'HDFC Bank', domains: ['hdfcbank.bank.in'], senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'] },
  { id: 'axis', name: 'Axis Bank', domains: ['axis.bank.in'], senders: ['alerts@axis.bank.in'] },
];

const account = (bankId: string, state: TrackedAccount['state']) => ({ bankId, state });

const input = (over: Partial<SearchPlanInput> = {}): SearchPlanInput => ({
  now: at(0),
  connectedAt: CONNECTED,
  receivedAfter: REGULAR,
  firstSync: false,
  discoveredAt: at(-2 * HOUR),
  unitsToday: 0,
  accounts: [account('hdfc', 'tracked')],
  profiles: [HDFC, AXIS],
  directory: DIRECTORY,
  senderDomainSearch: true,
  unnamedBanks: [],
  ...over,
});

const read = (profiles: BankProfile[], receivedAfter: string): MailQuery => ({
  senders: profiles.flatMap((p) => p.senders),
  subjectWords: [...new Set(profiles.flatMap((p) => p.subjectWords))],
  receivedAfter,
});
const BOTH_WORDS = ['UPI', 'txn', 'debited', 'Debit'];
/** The count search: senders of banks with no profile, every `.bank.in` sender, debit subject words. */
const count = (receivedAfter: string, senderDomains = ['bank.in']): MailQuery => ({
  senders: ['cbsalerts.sbi@alerts.sbi.bank.in'],
  senderDomains,
  subjectWords: [...DISCOVERY.subjectWords],
  receivedAfter,
});
const REGULAR_ONLY = (q: MailQuery | null): SearchPlan => ({ discovery: false, read: q, count: null });
const DISCOVER = (from: string): SearchPlan => ({ discovery: true, read: { ...read([HDFC, AXIS], from), subjectWords: BOTH_WORDS }, count: count(from) });

// .scratch/bank-email/spec.md, mail sync step 3 and "Finding banks with unknown senders"; SPEC.md
// section 5, what a fetch reads. Regular fetches search only banks with tracked or undecided
// accounts; once a local day a discovery search covers every supported bank and counts the rest.
describe('planSearch', () => {
  it.each<{ case: string; input: SearchPlanInput; expected: SearchPlan }>([
    // Regular fetch: only banks with tracked or undecided accounts.
    { case: 'HDFC tracked, Axis none: HDFC only', input: input(), expected: REGULAR_ONLY(read([HDFC], REGULAR)) },
    { case: 'HDFC undecided: searched, so its held debits are found', input: input({ accounts: [account('hdfc', 'undecided')] }), expected: REGULAR_ONLY(read([HDFC], REGULAR)) },
    { case: 'HDFC ignored only: no search', input: input({ accounts: [account('hdfc', 'ignored')] }), expected: REGULAR_ONLY(null) },
    {
      case: 'one HDFC account ignored, another tracked: HDFC searched',
      input: input({ accounts: [account('hdfc', 'ignored'), account('hdfc', 'tracked')] }),
      expected: REGULAR_ONLY(read([HDFC], REGULAR)),
    },
    {
      case: 'HDFC and Axis tracked: both banks, subject words once each',
      input: input({ accounts: [account('axis', 'tracked'), account('hdfc', 'undecided')] }),
      expected: REGULAR_ONLY({ ...read([HDFC, AXIS], REGULAR), subjectWords: BOTH_WORDS }),
    },
    // Until an account at a supported bank is known, bapp cannot tell which banks you use: a pending
    // payment's follow-ups must still find its email, so every supported bank is searched.
    {
      case: 'no accounts at all: every supported bank',
      input: input({ accounts: [] }),
      expected: REGULAR_ONLY({ ...read([HDFC, AXIS], REGULAR), subjectWords: BOTH_WORDS }),
    },
    {
      case: 'only an account at a bank with no profile (SBI from SMS): every supported bank',
      input: input({ accounts: [account('sbi', 'tracked')] }),
      expected: REGULAR_ONLY({ ...read([HDFC, AXIS], REGULAR), subjectWords: BOTH_WORDS }),
    },

    // First sync: the budget month, every supported bank, and the count. It is the day's discovery.
    {
      case: 'first sync: every supported bank and the count search, from the budget month',
      input: input({ firstSync: true, receivedAfter: MONTH_START, discoveredAt: null, accounts: [] }),
      expected: DISCOVER(MONTH_START),
    },
    {
      case: 'first sync at 75% of the fuse: still a discovery, the month must be listed',
      input: input({ firstSync: true, receivedAfter: MONTH_START, discoveredAt: null, accounts: [], unitsToday: 7500 }),
      expected: DISCOVER(MONTH_START),
    },
    {
      case: 'first sync, the provider cannot search by domain: known senders only',
      input: input({ firstSync: true, receivedAfter: MONTH_START, discoveredAt: null, senderDomainSearch: false }),
      expected: { ...DISCOVER(MONTH_START), count: { ...count(MONTH_START), senderDomains: [] } },
    },

    // Daily discovery: once per local day.
    { case: 'discovered earlier today: regular', input: input({ discoveredAt: TODAY_START }), expected: REGULAR_ONLY(read([HDFC], REGULAR)) },
    {
      case: 'discovered yesterday at 23:59 local, now 00:01 local: discovery, from 10 minutes before it',
      input: input({ now: '2026-12-13T18:31:00.000Z', receivedAfter: '2026-12-13T18:20:00.000Z', discoveredAt: '2026-12-13T18:29:00.000Z' }),
      expected: DISCOVER('2026-12-13T18:19:00.000Z'),
    },
    {
      case: 'discovered one millisecond before local midnight, now exactly midnight: discovery',
      input: input({ now: TODAY_START, receivedAfter: '2026-12-13T18:00:00.000Z', discoveredAt: '2026-12-13T18:29:59.999Z' }),
      expected: DISCOVER('2026-12-13T18:00:00.000Z'),
    },
    {
      case: 'discovered yesterday morning: the window reaches back to it, before the regular one',
      input: input({ discoveredAt: at(-24 * HOUR) }),
      expected: DISCOVER(at(-24 * HOUR - 10 * MIN)),
    },
    {
      case: 'never discovered (fetch state from before discovery): the last day',
      input: input({ discoveredAt: null }),
      expected: DISCOVER(at(-24 * HOUR)),
    },
    {
      case: 'never discovered, connected two hours ago: from the connection',
      input: input({ discoveredAt: null, connectedAt: at(-2 * HOUR) }),
      expected: DISCOVER(at(-2 * HOUR)),
    },
    {
      case: 'discovered three days ago, connected yesterday: never before the connection',
      input: input({ discoveredAt: at(-72 * HOUR), connectedAt: at(-20 * HOUR) }),
      expected: DISCOVER(at(-20 * HOUR)),
    },
    {
      case: 'discovered tomorrow (the clock moved back): due, from 10 minutes before now',
      input: input({ discoveredAt: at(24 * HOUR), receivedAfter: at(-5 * MIN) }),
      expected: DISCOVER(at(-10 * MIN)),
    },

    // The fuse: discovery is the costly search, so it waits for a day under 75% of the fuse.
    { case: 'due at 7,499 units: discovery', input: input({ discoveredAt: null, unitsToday: 7499 }), expected: DISCOVER(at(-24 * HOUR)) },
    { case: 'due at exactly 75% (7,500 units): regular only', input: input({ discoveredAt: null, unitsToday: 7500 }), expected: REGULAR_ONLY(read([HDFC], REGULAR)) },
    { case: 'due at 100%: regular only (the fetch policy stops every call anyway)', input: input({ discoveredAt: null, unitsToday: 10_000 }), expected: REGULAR_ONLY(read([HDFC], REGULAR)) },

    // The count search.
    {
      case: 'no bank without a profile has a known sender, and no domain search: no count',
      input: input({ discoveredAt: null, senderDomainSearch: false, directory: DIRECTORY.filter((b) => b.id !== 'sbi') }),
      expected: { ...DISCOVER(at(-24 * HOUR)), count: null },
    },
    {
      case: 'no bank without a profile has a known sender: the domain search alone',
      input: input({ discoveredAt: null, directory: DIRECTORY.filter((b) => b.id !== 'sbi') }),
      expected: { ...DISCOVER(at(-24 * HOUR)), count: { ...count(at(-24 * HOUR)), senders: [] } },
    },
  ])('$case', ({ input: i, expected }) => {
    expect(planSearch(i)).toEqual(expected);
  });

  it('the shipped directory: the count search holds every known sender of a bank with no profile, and none of a supported bank', () => {
    const plan = planSearch(input({ firstSync: true, receivedAfter: MONTH_START, discoveredAt: null, profiles: BANK_PROFILES, directory: BANK_DIRECTORY }));
    const supported = new Set(BANK_PROFILES.flatMap((p) => p.senders));
    const unsupported = BANK_DIRECTORY.filter((b) => !BANK_PROFILES.some((p) => p.id === b.id)).flatMap((b) => b.senders);
    expect(plan.count?.senders).toEqual(unsupported);
    expect(plan.count?.senders.some((s) => supported.has(s))).toBe(false);
    expect(plan.count?.senders).toContain('alerts@rbl.bank.in');
  });
});

// SPEC.md section 5, beta banks: one with no known address is searched by its domain, and one whose
// alerts name no account (three digits) keeps being searched between discoveries.
describe('planSearch: beta banks', () => {
  const CANARA: BankProfile = { id: 'canara', name: 'Canara Bank', senders: [], senderDomains: ['canarabank.bank.in'], subjectWords: ['debited'], beta: true };
  const both = (receivedAfter: string): MailQuery => ({ ...read([HDFC, CANARA], receivedAfter), senderDomains: ['canarabank.bank.in'] });
  it.each<{ case: string; input: Partial<SearchPlanInput>; expected: MailQuery | null }>([
    { case: 'Canara tracked: its domain alone', input: { accounts: [account('canara', 'tracked')] }, expected: { ...read([CANARA], REGULAR), senderDomains: ['canarabank.bank.in'] } },
    { case: 'HDFC tracked only: no domain in the search', input: {}, expected: read([HDFC], REGULAR) },
    { case: 'no accounts: both banks', input: { accounts: [] }, expected: both(REGULAR) },
    { case: 'HDFC tracked, Canara alerts that named no account: both banks', input: { unnamedBanks: ['canara'] }, expected: both(REGULAR) },
    { case: 'Canara alerts that named no account, no account known at any bank: still both banks', input: { accounts: [], unnamedBanks: ['canara'] }, expected: both(REGULAR) },
    { case: 'every known Canara account ignored: not searched, though an alert named no account', input: { accounts: [account('hdfc', 'tracked'), account('canara', 'ignored')], unnamedBanks: ['canara'] }, expected: read([HDFC], REGULAR) },
    { case: 'an unnamed bank with no profile is not searched', input: { unnamedBanks: ['uco'] }, expected: read([HDFC], REGULAR) },
    { case: 'the provider cannot search by domain: known addresses only', input: { accounts: [], senderDomainSearch: false }, expected: read([HDFC, CANARA], REGULAR) },
    { case: 'only a domain bank, no domain search: no search', input: { accounts: [account('canara', 'tracked')], senderDomainSearch: false }, expected: null },
  ])('$case', ({ input: over, expected }) => {
    expect(planSearch(input({ profiles: [HDFC, CANARA], ...over })).read).toEqual(expected);
  });
});

// The coverage table and the profiles agree: every profile is a bank on the table, so its id names it.
describe('BANK_DIRECTORY', () => {
  it('has the 53 banks of the coverage table, each id once', () => {
    expect(BANK_DIRECTORY).toHaveLength(53);
    expect(new Set(BANK_DIRECTORY.map((b) => b.id)).size).toBe(53);
  });

  it('every profile has a directory entry with the same id, holding its senders', () => {
    for (const profile of BANK_PROFILES) {
      expect(BANK_DIRECTORY.find((b) => b.id === profile.id)?.senders).toEqual(expect.arrayContaining([...profile.senders]));
    }
  });
});

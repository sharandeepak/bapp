// .scratch/bank-email/spec.md, mail sync step 3 and "Finding banks with unknown senders"; SPEC.md
// section 5, what a fetch reads. Pure: which searches one mailbox's fetch runs. A regular fetch
// searches only banks with tracked or undecided accounts, so it stays small (every supported bank
// until an account at one is known). Once per local day, a
// discovery search covers every supported bank (an account at a new bank is found), and a count
// search finds alerts from banks bapp cannot read yet: only their senders are checked, never bodies.
import { dayKeyOf } from '@/lib/period';
import type { TrackedAccount } from '@/types/accounts';
import type { BankProfile, DirectoryBank, MailQuery } from '@/types/mail';

import { FETCH_LIMITS } from './fetch-policy';

const HOUR = 60 * 60_000;

export const DISCOVERY = {
  /** Debit words in an alert's subject, for the count search. Not "UPI": banks use it in offers too. */
  subjectWords: ['debited', 'debit', 'spent', 'withdrawn'] as readonly string[],
  /** RBI/2025-26/28 moved banks to `.bank.in`, so any sender there is a bank. */
  senderDomains: ['bank.in'] as readonly string[],
  /** A mailbox never discovered before (fetch state from before discovery) looks back this far. */
  firstLookBackMs: 24 * HOUR,
  /** Senders checked per discovery per mailbox: a provider whose domain match is looser than expected cannot spend the fuse on it. */
  maxSenderChecks: 50,
} as const;

export type SearchPlanInput = {
  now: string;
  /** When the mailbox was connected: no search reaches before it, except a first sync's budget month. */
  connectedAt: string;
  /** Start of the regular window, from mail sync: the last successful fetch minus the overlap, the connection, or a first sync's budget month. */
  receivedAfter: string;
  /** The mailbox has never been fetched in full: it lists the budget month's accounts. */
  firstSync: boolean;
  /** Start of the last fetch that ran this mailbox's discovery in full, or null. */
  discoveredAt: string | null;
  /** Units the device spent today, for the fuse. */
  unitsToday: number;
  accounts: readonly Pick<TrackedAccount, 'bankId' | 'state'>[];
  /** Supported banks. */
  profiles: readonly BankProfile[];
  /** Every bank on the coverage table. */
  directory: readonly DirectoryBank[];
  /** Whether the provider can search by sender domain (`MailRepository.senderDomainSearch`). */
  senderDomainSearch: boolean;
  /** Banks whose alerts in this mailbox named no account (`MailboxFetchState.unnamedBanks`). */
  unnamedBanks: readonly string[];
};

/**
 * `read`: banks whose alerts are read and parsed, or null when no bank needs searching. `count`:
 * senders bapp cannot read yet, whose matches are counted from the sender alone; only on a
 * discovery. `discovery`: this fetch is the mailbox's discovery for the day.
 */
export type SearchPlan = { discovery: boolean; read: MailQuery | null; count: MailQuery | null };

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
const min = (a: string, b: string) => (a <= b ? a : b);
const max = (a: string, b: string) => (a >= b ? a : b);

/**
 * Whether the day's discovery is due: a first sync always is. Otherwise once per local day, while
 * the device is under 75% of the daily fuse; a day over it waits for the next. A discovery time on
 * another day, the clock moved back included, is due.
 */
function discoveryDue(i: SearchPlanInput): boolean {
  if (i.firstSync) return true;
  if (i.discoveredAt !== null && dayKeyOf(i.discoveredAt) === dayKeyOf(i.now)) return false;
  return i.unitsToday < FETCH_LIMITS.dailyFuseUnits * FETCH_LIMITS.softFuseShare;
}

/** The discovery window: from 10 minutes before the last discovery, else the last day, never before the connection. */
function discoveryFrom(i: SearchPlanInput): string {
  if (i.firstSync) return i.receivedAfter;
  const from = i.discoveredAt === null ? shift(i.now, -DISCOVERY.firstLookBackMs) : shift(min(i.discoveredAt, i.now), -FETCH_LIMITS.searchOverlapMs);
  return min(i.receivedAfter, max(from, i.connectedAt));
}

/**
 * Banks a regular fetch searches: those with a tracked or undecided account. Until any account at a
 * supported bank is known, every supported bank: bapp cannot yet tell which you use, and a pending
 * payment's follow-ups must find its email the same day. After that, a bank whose alerts name no
 * account counts as one you use while bapp knows no account there.
 */
function regularBanks(i: SearchPlanInput): readonly BankProfile[] {
  const supported = new Set(i.profiles.map((p) => p.id));
  if (!i.accounts.some((a) => supported.has(a.bankId))) return i.profiles;
  const unnamed = i.unnamedBanks.filter((id) => !i.accounts.some((a) => a.bankId === id));
  const banks = new Set([...unnamed, ...i.accounts.filter((a) => a.state !== 'ignored').map((a) => a.bankId)]);
  return i.profiles.filter((p) => banks.has(p.id));
}

/** Null with no sender to search. A bank with no known address is searched by its domain, when the provider can. */
function readQuery(profiles: readonly BankProfile[], receivedAfter: string, domainSearch: boolean): MailQuery | null {
  const senders = profiles.flatMap((p) => p.senders);
  const senderDomains = domainSearch ? profiles.flatMap((p) => p.senderDomains ?? []) : [];
  if (senders.length === 0 && senderDomains.length === 0) return null;
  return { senders, ...(senderDomains.length > 0 ? { senderDomains } : {}), subjectWords: [...new Set(profiles.flatMap((p) => p.subjectWords))], receivedAfter };
}

export function planSearch(i: SearchPlanInput): SearchPlan {
  if (!discoveryDue(i)) return { discovery: false, read: readQuery(regularBanks(i), i.receivedAfter, i.senderDomainSearch), count: null };
  const from = discoveryFrom(i);
  const supported = new Set(i.profiles.map((p) => p.id));
  const senders = i.directory.filter((b) => !supported.has(b.id)).flatMap((b) => b.senders);
  const senderDomains = i.senderDomainSearch ? [...DISCOVERY.senderDomains] : [];
  const count = senders.length === 0 && senderDomains.length === 0 ? null : { senders, senderDomains, subjectWords: [...DISCOVERY.subjectWords], receivedAfter: from };
  return { discovery: true, read: readQuery(i.profiles, from, i.senderDomainSearch), count };
}

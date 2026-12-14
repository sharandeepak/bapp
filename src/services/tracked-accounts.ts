// SPEC.md section 5, tracked accounts: only debits from accounts you chose count, for every source
// that names an account. .scratch/bank-email/spec.md, tracked accounts.
import { periodKeyOf, periodStart } from '@/lib/period';
import type { AccountKey, AccountVerdict, TrackedAccount, TrackedAccountState } from '@/types/accounts';
import type { SignalOrigin } from '@/types/payments';

import { accountLabel } from './banks';
import type { Repositories, ServiceDeps } from './index';
import { parseBankSms, parseSmsAccount } from './sms-parse';

/**
 * The tracked-account rule for one signal. A signal with no bank (a UPI notification, an unknown
 * SMS header) counts. Before the first pick every account counts. A named account counts when
 * tracked, is dropped when ignored, and is held when undecided or never seen. A signal with no
 * account counts when exactly one account at its bank is tracked, else it goes to To review.
 */
export function accountVerdict(signal: Pick<SignalOrigin, 'bankId' | 'accountLast4'>, accounts: readonly TrackedAccount[], picked: boolean): AccountVerdict {
  const { bankId, accountLast4 } = signal;
  if (bankId === null || !picked) return 'count';
  if (accountLast4 === null) {
    const tracked = accounts.filter((a) => a.bankId === bankId && a.state === 'tracked');
    return tracked.length === 1 ? 'count' : 'review';
  }
  const account = accounts.find((a) => a.bankId === bankId && a.last4 === accountLast4);
  if (account?.state === 'tracked') return 'count';
  if (account?.state === 'ignored') return 'drop';
  return 'hold';
}

/** An account as the pick list and Settings show it: "HDFC Bank XX1234". */
export type AccountRow = TrackedAccount & { label: string };

/** Settings > Payment detection, tracked accounts. */
export type TrackedAccountsView = { picked: boolean; accounts: AccountRow[] };

/** The line under an account in Settings, after the pick. */
const STATE_LINE: Record<TrackedAccountState, string> = {
  tracked: 'Tracked: its debits count',
  ignored: 'Ignored: its debits are dropped',
  undecided: 'Not answered: its debits wait',
};

/** One account in Settings: its line, and the states you can move it to (none before the pick). */
export type TrackedAccountRowView = AccountRow & { line: string; actions: ('tracked' | 'ignored')[] };

/** Settings > Payment detection, tracked accounts. `askPick`: the pick row shows. `empty`: picked, no account seen. */
export type TrackedAccountsSectionView = { askPick: boolean; empty: boolean; accounts: TrackedAccountRowView[] };

/**
 * Settings > Payment detection, tracked accounts (story 22). Before the first pick every account
 * counts, so the rows offer no Track or Ignore: the pick row asks instead. After it, each account
 * offers the states it is not in.
 */
export function trackedAccountsSection({ picked, accounts }: TrackedAccountsView): TrackedAccountsSectionView {
  return {
    askPick: !picked,
    empty: picked && accounts.length === 0,
    accounts: accounts.map((a) => ({
      ...a,
      line: picked ? STATE_LINE[a.state] : 'Counts until you pick',
      actions: picked ? (['tracked', 'ignored'] as const).filter((s) => s !== a.state) : [],
    })),
  };
}

const sameAccount = (a: AccountKey, b: AccountKey) => a.bankId === b.bankId && a.last4 === b.last4;
const toRow = (a: TrackedAccount): AccountRow => ({ ...a, label: accountLabel(a) });

/**
 * The tracked-account choices: the first pick ("Pick the accounts to track"), and Track or Ignore
 * in Settings. The scan applies them (scan-planner.ts); a mailbox's first sync and the scan note
 * every account they see.
 */
export class TrackedAccountsService {
  constructor(
    private readonly repos: Pick<Repositories, 'trackedAccounts' | 'smsInbox'>,
    private readonly deps: ServiceDeps,
  ) {}

  /** Every account, with whether you have picked yet. */
  async view(): Promise<TrackedAccountsView> {
    const [picked, accounts] = await Promise.all([this.deps.settings.get('trackedAccountsPicked'), this.repos.trackedAccounts.list()]);
    return { picked, accounts: accounts.map(toRow) };
  }

  /** Accounts waiting for "Track its debits?": their debits are held. Empty before the first pick. */
  async undecided(): Promise<AccountRow[]> {
    const { picked, accounts } = await this.view();
    return picked ? accounts.filter((a) => a.state === 'undecided') : [];
  }

  /**
   * "Pick the accounts to track": every account seen so far, after reading the current budget
   * month of bank SMS when "Read bank SMS" is on and permitted (story 24). A mailbox's first sync
   * adds its accounts (mail-sync.ts).
   */
  async pickList(): Promise<AccountRow[]> {
    await this.readMonthOfSms();
    return (await this.repos.trackedAccounts.list()).map(toRow);
  }

  /** Home asks you to pick once: not picked yet, and at least one account found. */
  async pickNeeded(): Promise<boolean> {
    if (await this.deps.settings.get('trackedAccountsPicked')) return false;
    return (await this.pickList()).length > 0;
  }

  /**
   * The first pick. Of the accounts `shown` (default: every account now), those in `tracked`
   * count and the rest are ignored. An account found after the list was shown stays undecided.
   * From now on the rule applies (story 25).
   */
  async pick(tracked: AccountKey[], shown?: AccountKey[]): Promise<void> {
    const listed = shown ?? (await this.repos.trackedAccounts.list());
    const now = this.deps.clock.now();
    await this.repos.trackedAccounts.setStates(
      listed.map((a) => ({ bankId: a.bankId, last4: a.last4, state: tracked.some((t) => sameAccount(t, a)) ? 'tracked' : 'ignored' })),
      now,
    );
    await this.deps.settings.set('trackedAccountsPicked', true);
    this.deps.events.emit({ type: 'accounts-changed' });
  }

  /** Settings: Track or Ignore one account. Debits held for it stay held (ticket 10 places or drops them). */
  async setState(account: AccountKey, state: 'tracked' | 'ignored'): Promise<void> {
    await this.repos.trackedAccounts.setStates([{ bankId: account.bankId, last4: account.last4, state }], this.deps.clock.now());
    this.deps.events.emit({ type: 'accounts-changed' });
  }

  private async readMonthOfSms(): Promise<void> {
    if (!(await this.deps.settings.get('smsEnabled')) || (await this.repos.smsInbox.permission()) !== 'granted') return;
    const now = this.deps.clock.now();
    const inbox = await this.repos.smsInbox.readSince(periodStart(periodKeyOf(now)));
    const seen = inbox.flatMap((m) => {
      if (!parseBankSms(m.sender, m.body, m.receivedAt)) return [];
      const { bankId, accountLast4 } = parseSmsAccount(m.sender, m.body);
      return bankId !== null && accountLast4 !== null ? [{ bankId, last4: accountLast4 }] : [];
    });
    await this.repos.trackedAccounts.noteSeen(seen, now);
  }
}

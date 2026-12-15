// SPEC.md section 5, tracked accounts: only debits from accounts you chose count, for every source
// that names an account. .scratch/bank-email/spec.md, tracked accounts.
import { periodKeyOf, periodStart } from '@/lib/period';
import type { AccountAnswer, NotificationText } from '@/repositories/phone-notifications';
import type { AccountKey, AccountVerdict, TrackedAccount, TrackedAccountState } from '@/types/accounts';
import type { SignalOrigin } from '@/types/payments';

import { accountLabel } from './banks';
import type { Repositories, ServiceDeps } from './index';
import type { SmsService } from './sms-service';
import { parseBankSms, parseSmsAccount } from './sms-parse';

/**
 * The tracked-account rule for one signal. A signal with no bank (a UPI notification, an unknown
 * SMS header) counts. Before the first pick every account counts. A named account counts when
 * tracked, is dropped when ignored, and is held when undecided or never seen. A signal with no
 * account counts when exactly one account at its bank is tracked, else it goes to To review.
 */
export function accountVerdict(signal: Pick<SignalOrigin, 'bankId' | 'accountLast4'>, accounts: readonly (AccountKey & Pick<TrackedAccount, 'state'>)[], picked: boolean): AccountVerdict {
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

export type { AccountAnswer } from '@/repositories/phone-notifications';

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

/** SPEC.md section 5, new account found: the phone notification's words. */
export function accountQuestionText(account: AccountKey): NotificationText {
  return { title: `New account found: ${accountLabel(account)}`, body: 'Track its debits?' };
}

const accountKey = (a: AccountKey) => `${a.bankId}:${a.last4}`;

/**
 * SPEC.md section 5, new account found (story 17): after a scan, one phone notification per
 * undecided account bapp has not asked about. The notification permission is asked the first time
 * one is needed (SPEC.md section 10). Without it nothing is posted and the question waits in
 * Settings. Before the first pick every account counts, so there is nothing to ask.
 */
export class AccountQuestions {
  /** One ask at a time, so two scans in a row never post or prompt twice. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly repos: Pick<Repositories, 'trackedAccounts' | 'phoneNotifications'>,
    private readonly deps: ServiceDeps,
  ) {}

  ask(): Promise<void> {
    const next = this.queue.then(() => this.askNow(), () => this.askNow());
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async askNow(): Promise<void> {
    const { settings } = this.deps;
    if (!(await settings.get('trackedAccountsPicked'))) return;
    const asked = await settings.get('accountsAsked');
    const fresh = (await this.repos.trackedAccounts.list()).filter((a) => a.state === 'undecided' && !asked.includes(accountKey(a)));
    if (fresh.length === 0) return;
    const phone = this.repos.phoneNotifications;
    let permission = await phone.permission();
    if (permission === 'undetermined') permission = await phone.requestPermission();
    if (permission === 'granted') {
      for (const account of fresh) await phone.postAccountQuestion({ bankId: account.bankId, last4: account.last4 }, accountQuestionText(account));
      // The ask runs outside the scan queue, so an answer can land while the prompt is open or a
      // question posts. That answer's dismiss may have run first: remove what is answered now.
      const now = await this.repos.trackedAccounts.list();
      const answered = fresh.filter((a) => now.some((b) => sameAccount(a, b) && b.state !== 'undecided'));
      for (const account of answered) await phone.dismissAccountQuestion({ bankId: account.bankId, last4: account.last4 });
    }
    await settings.set('accountsAsked', [...asked, ...fresh.map(accountKey)]);
  }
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
    private readonly repos: Pick<Repositories, 'trackedAccounts' | 'smsInbox' | 'phoneNotifications'>,
    private readonly deps: ServiceDeps,
    private readonly scan: Pick<SmsService, 'settleHeld' | 'publishCardState'>,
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
    // Card rule 6: the card stops opening for the accounts you did not tick.
    await this.scan.publishCardState();
    this.deps.events.emit({ type: 'accounts-changed' });
  }

  /**
   * Track or Ignore one account, in Settings or on the new-account notification (stories 19 to 22).
   * Debits held for it are placed (Track) or dropped (Ignore) first, then its notification is removed.
   */
  async setState(account: AccountKey, state: 'tracked' | 'ignored'): Promise<void> {
    const key = { bankId: account.bankId, last4: account.last4 };
    await this.scan.settleHeld(key, state);
    await this.repos.phoneNotifications.dismissAccountQuestion(key);
  }

  /**
   * Answers Track or Ignore tapped on a new-account notification, including the tap that opened
   * bapp. A failed answer goes to `onError` with the answer; the question then stays. Returns the
   * unsubscribe function.
   */
  listenForAnswers(onError: (error: Error, answer: AccountAnswer) => void): () => void {
    return this.repos.phoneNotifications.onAccountAnswer((answer) => {
      this.setState({ bankId: answer.bankId, last4: answer.last4 }, answer.state).catch((error: unknown) => onError(error instanceof Error ? error : new Error(String(error)), answer));
    });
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

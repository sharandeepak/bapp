// .scratch/bank-email/spec.md, mail sync: one fetch of every connected mailbox, which queues parsed
// bank email debits for the scan. Mail sync never writes entries: the scan reads the queue through
// the email signal reader (signal-readers.ts). SPEC.md section 5, bank email.
//
// Each fetch asks the fetch policy first (fetch-policy.ts). Foreground triggers: app open, Refresh
// and a pending payment's follow-ups. The schedule (ticket 15) and Gmail notifications (ticket 17)
// come later. Fetch state is kept in the `mailFetch` setting, on the device. Tracked accounts apply in
// the scan (scan-planner.ts); a mailbox's first sync lists the accounts of the budget month. What
// each fetch searches is the search plan (mail-search-plan.ts): banks with tracked or undecided
// accounts, and once a local day a discovery of every supported bank plus a count of banks bapp
// cannot read yet, from their senders alone.
import { periodKeyOf, periodStart } from '@/lib/period';
import { MailboxNotConnectedError, MailConnectCancelledError, MailMessageGoneError, MailRateLimitError, type MailSenderRead } from '@/repositories/mail';
import type { AccountKey } from '@/types/accounts';
import type { FetchSkipReason, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';
import type { BankEmailParse, BankProfile, Mailbox, MailMessage, MailQuery } from '@/types/mail';
import type { ReadSignal } from '@/types/signals';

import { bankForSender, emailSignalTime, parseBankEmail } from './bank-email-parse';
import { BANK_DIRECTORY } from './bank-directory';
import { BANK_PROFILES } from './bank-profiles';
import { callGate, decideFetch, EMPTY_MAILBOX_STATE, FETCH_LIMITS, followUpTimes, nextBackoff, recordUnits, unitsToday } from './fetch-policy';
import type { Repositories, ServiceDeps } from './index';
import { MAILBOX_LIMIT, mailStatusView, pausedText, type MailStatusView } from './mail-status-view';
import type { ScanResult, SmsService } from './sms-service';
import { DISCOVERY, planSearch } from './mail-search-plan';
import { maskedSample, recordUnreadable, type UnreadableFound } from './unreadable-emails';
import { recordUnsupported, unsupportedBank, type UnsupportedFound } from './unsupported-banks';

/** Queued signals are read by every scan within a day; the scan skips ones it saved before. */
export const QUEUE_KEEP_MS = 24 * 60 * 60_000;

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** Spec, signal identity: namespaced by mailbox and message, so it never clashes with an SMS or notification id. */
export const emailSignalId = (mailboxId: string, messageId: string) => `e-${mailboxId}-${messageId}`;

/**
 * Email signals a fetch found, waiting for the scan. Each keeps the time it was queued; the scan
 * reads those queued since its cursor (`lastSmsScanAt` minus the overlap), so a scan that fails
 * reads them again. Kept in memory: a fetch and the scan that follows run in one JS process.
 */
export class EmailSignalQueue {
  private items: { signal: ReadSignal; queuedAt: string }[] = [];

  /** Adds `signals`, replacing a queued one with the same id, and drops ones older than a day. */
  push(signals: ReadSignal[], queuedAt: string): void {
    const ids = new Set(signals.map((s) => s.id));
    const cutoff = shift(queuedAt, -QUEUE_KEEP_MS);
    this.items = [...this.items.filter((i) => !ids.has(i.signal.id) && i.queuedAt >= cutoff), ...signals.map((signal) => ({ signal, queuedAt }))];
  }

  /** Signals queued at or after `from`. */
  since(from: string): ReadSignal[] {
    return this.items.filter((i) => i.queuedAt >= from).map((i) => ({ ...i.signal }));
  }

  /** Reset app: drops every queued signal. */
  clear(): void {
    this.items = [];
  }

  get size(): number {
    return this.items.length;
  }
}

export type MailFetchResult = {
  /** Emails read this fetch. */
  read: number;
  /** Debits queued for the scan. */
  queued: number;
  /** Alerts from a bank sender that looked like a debit but could not be read, per bank id. */
  unreadable: Record<string, number>;
  /** Units every search and read cost. */
  units: number;
  /** Mailboxes that lost consent: not searched until you reconnect them. */
  needsReconnect: string[];
  /** Mailboxes the fetch policy skipped or stopped, with the reason. */
  skipped: Record<string, FetchSkipReason>;
  /** The earliest time a mailbox that hit its pace can go on, or null. */
  waitUntil: string | null;
};

export type RefreshResult = {
  fetch: MailFetchResult;
  scan: ScanResult;
  /** "Paused: daily limit reached" or "Paused: Gmail asked bapp to slow down" when Refresh could not fetch, else null. */
  paused: string | null;
};

/** Connect Gmail while the limit is already reached. The screen hides Connect then, so this is a guard. */
export class MailboxLimitError extends Error {
  constructor() {
    super(`You can connect up to ${MAILBOX_LIMIT} Gmail accounts. Remove one to add another.`);
    this.name = 'MailboxLimitError';
  }
}

/** Add Gmail account: the account picked is one bapp already reads. Nothing changed. */
export class MailboxAlreadyConnectedError extends Error {
  constructor(readonly address: string) {
    super(`${address} is already connected. Pick another account.`);
    this.name = 'MailboxAlreadyConnectedError';
  }
}

/** SPEC.md section 5, connected mailboxes: the one phone notification when a mailbox loses consent. */
export const disconnectedText = (address: string) => ({ title: 'Gmail disconnected', body: `Reconnect ${address} in bapp to keep counting bank email payments.` });

const earliest = (a: string | null, b: string | null) => (a === null ? b : b === null || a <= b ? a : b);

export class MailSyncService {
  private running: { trigger: FetchTrigger; promise: Promise<MailFetchResult>; generation: number } | null = null;
  /** Counts Connects and Reconnects. A fetch that started before the latest one listed stale mailboxes. */
  private generation = 0;
  /** A pending payment's follow-up times still to run while bapp is open. */
  private followUps: string[] = [];
  /** Triggers that hit a mailbox's pace, and when to run them again. */
  private waiting: Partial<Record<FetchTrigger, string>> = {};
  private readonly dueListeners = new Set<() => void>();

  constructor(
    private readonly repos: Pick<Repositories, 'mail' | 'trackedAccounts' | 'phoneNotifications'>,
    private readonly deps: ServiceDeps,
    private readonly queue: EmailSignalQueue,
    private readonly scanner: Pick<SmsService, 'scanAndMatch' | 'hasPending'>,
  ) {}

  /**
   * SPEC.md section 5, Refresh: fetches once unless the daily fuse is spent or back-off is on,
   * then scans, so what the fetch found reaches wallets and To review. A mailbox that hit its pace
   * goes on at `nextDue()`.
   */
  async refresh(): Promise<RefreshResult> {
    const fetch = await this.scanAfter(() => this.fetch('refresh'));
    this.wait('refresh', fetch.waitUntil);
    const reasons = Object.values(fetch.skipped);
    const nothingFetched = fetch.units === 0 && reasons.length > 0;
    return { fetch, scan: await this.scanner.scanAndMatch(), paused: nothingFetched ? pausedText(reasons) : null };
  }

  /**
   * Runs `fetch`. When it fails (one mailbox failed after the others fetched), the scan still runs,
   * so what the other mailbox queued reaches wallets and To review, then the error is thrown.
   */
  private async scanAfter<T>(fetch: () => Promise<T>): Promise<T> {
    try {
      return await fetch();
    } catch (error) {
      await this.scanner.scanAndMatch();
      throw error;
    }
  }

  /**
   * Spec, fetch triggers: bapp opened or came back to the foreground. With a pending payment, its
   * follow-ups start: now, +2, +5 and +10 minutes while bapp stays open. Then app open, which
   * fetches only when the last successful fetch is over 10 minutes old.
   */
  async opened(): Promise<void> {
    const pending = await this.scanner.hasPending();
    // One clock reading for the follow-up times and the return fetch's stamp, so +2 lands exactly
    // on the end of the merge gap the return fetch starts.
    const now = this.deps.clock.now();
    this.followUps = pending ? followUpTimes(now) : [];
    this.notifyDue();
    await this.runDue(['app-open'], now);
  }

  /** Runs the follow-ups and paced triggers due now. The foreground hook calls it at `nextDue()`. */
  due(): Promise<void> {
    return this.runDue([], this.deps.clock.now());
  }

  /** bapp left the foreground: follow-ups and waits stop. The background schedule (ticket 15) takes over. */
  left(): void {
    this.followUps = [];
    this.waiting = {};
    this.notifyDue();
  }

  /** When `due()` has work next, or null. */
  nextDue(): string | null {
    return [...this.followUps, ...Object.values(this.waiting)].reduce<string | null>(earliest, null);
  }

  /** Reset app: waits for running fetches to end. Their results or errors stay with their callers. */
  async settle(): Promise<void> {
    while (this.running) await this.running.promise.catch(() => undefined);
  }

  /**
   * Reset app: waits for running fetches to end, then forgets the queued signals no scan has read,
   * the follow-ups and the waits. Fetch state is the `mailFetch` setting, which the reset writes back
   * to its default.
   */
  async forget(): Promise<void> {
    await this.settle();
    this.queue.clear();
    this.followUps = [];
    this.waiting = {};
    this.notifyDue();
  }

  /**
   * Settings > Payment detection and onboarding: each mailbox's last successful fetch or
   * "Gmail disconnected", why fetching is paused, whether Connect Gmail shows, and the supported banks.
   */
  async status(): Promise<MailStatusView> {
    const [mailboxes, state] = await Promise.all([this.repos.mail.listMailboxes(), this.deps.settings.get('mailFetch')]);
    return mailStatusView(mailboxes, state, this.deps.clock.now(), BANK_PROFILES);
  }

  /**
   * Connect Gmail (SPEC.md section 5, connected mailboxes): Google's account picker and consent, in
   * the foreground. Null when you close them. Refused before any screen once the limit is reached.
   * Then the mailbox's first sync is due at once (`due()`), so its accounts are listed for "Pick
   * the accounts to track". A first sync that fails leaves the mailbox connected; `due()` throws it.
   */
  async connect(): Promise<Mailbox | null> {
    const { mail } = this.repos;
    const listed = (await mail.listMailboxes()).filter((m) => m.state !== 'removed');
    if (listed.length >= MAILBOX_LIMIT) throw new MailboxLimitError();
    const mailbox = await cancelledAsNull(mail.connect());
    // Add Gmail account picked the account already connected: it keeps its id, state and connection time.
    if (mailbox && listed.some((m) => m.id === mailbox.id && m.state === 'connected')) throw new MailboxAlreadyConnectedError(mailbox.address);
    if (mailbox) await this.connected(mailbox.id);
    return mailbox;
  }

  /**
   * "Gmail disconnected. Reconnect": consent again for that account. Null when you close the screen.
   * Then a fetch is due at once, for what arrived while it was disconnected.
   */
  async reconnect(mailboxId: string): Promise<Mailbox | null> {
    const mailbox = await cancelledAsNull(this.repos.mail.reconnect(mailboxId));
    if (mailbox) await this.connected(mailbox.id);
    return mailbox;
  }

  /**
   * Remove (stories 7 and 8): revokes bapp's access and forgets the mailbox's fetch state, so
   * connecting it again starts with a first sync. Entries made from it stay. If revoking fails,
   * nothing changes. A fetch already running ends first: it finds the mailbox removed, and its own
   * save of the fetch state can no longer bring the forgotten state back.
   */
  async remove(mailboxId: string): Promise<void> {
    await this.repos.mail.disconnect(mailboxId);
    await this.settle();
    const state = await this.deps.settings.get('mailFetch');
    if (state.mailboxes[mailboxId]) {
      const { [mailboxId]: _removed, ...rest } = state.mailboxes;
      await this.deps.settings.set('mailFetch', { ...state, mailboxes: rest });
    }
    await this.repos.phoneNotifications.dismissMailboxDisconnected(mailboxId);
    this.deps.events.emit({ type: 'mailboxes-changed' });
  }

  private async connected(mailboxId: string): Promise<void> {
    await this.repos.phoneNotifications.dismissMailboxDisconnected(mailboxId);
    this.deps.events.emit({ type: 'mailboxes-changed' });
    this.generation += 1;
    // Spec: Connect and Reconnect fetch at once, as Refresh does (even right after a good fetch). It
    // runs from the due timer (useMailFetchTriggers), so the consent screen's caller returns now
    // and a failure reaches the error banner. Before onboarding ends, it runs when bapp opens Home.
    this.wait('refresh', this.deps.clock.now());
  }

  /**
   * Spec, mail sync step 2: a mailbox found without consent. Its state is saved as needs-reconnect
   * by the mail repository, so the next fetch skips it quietly: one notification per loss. The
   * notification permission is asked when Android has not asked yet; refused, nothing is posted and
   * Payment detection still shows "Gmail disconnected".
   */
  private async lostConsent(mailbox: Mailbox, result: MailFetchResult): Promise<void> {
    result.needsReconnect.push(mailbox.id);
    // Removed while this fetch ran: not a lost consent.
    const now = (await this.repos.mail.listMailboxes()).find((m) => m.id === mailbox.id);
    if (now?.state !== 'needs-reconnect') return;
    this.deps.events.emit({ type: 'mailboxes-changed' });
    const phone = this.repos.phoneNotifications;
    let permission = await phone.permission();
    if (permission === 'undetermined') permission = await phone.requestPermission();
    if (permission === 'granted') await phone.postMailboxDisconnected(mailbox.id, disconnectedText(mailbox.address));
  }

  /** Calls `listener` whenever `nextDue()` may have changed. Returns the unsubscribe function. */
  subscribeDue(listener: () => void): () => void {
    this.dueListeners.add(listener);
    return () => {
      this.dueListeners.delete(listener);
    };
  }

  /**
   * One fetch of every connected mailbox for `trigger`, each through the fetch policy. A fetch for
   * the same trigger already running is joined; another trigger's runs after it. `askedAt` is when
   * the trigger fired: a fetch that reads everything records it as the last successful fetch, so
   * the time authorizing and searching take never pushes the merge gap past the next follow-up.
   * A fetch that started before the latest Connect or Reconnect is not joined: it skipped that mailbox.
   */
  async fetch(trigger: FetchTrigger, askedAt: string = this.deps.clock.now()): Promise<MailFetchResult> {
    while (this.running) {
      if (this.running.trigger === trigger && this.running.generation === this.generation) return this.running.promise;
      await this.running.promise.catch(() => undefined);
    }
    const promise = this.fetchAll(trigger, askedAt).finally(() => {
      this.running = null;
    });
    this.running = { trigger, promise, generation: this.generation };
    return promise;
  }

  private async runDue(extra: FetchTrigger[], now: string): Promise<void> {
    const triggers: FetchTrigger[] = [];
    if (this.followUps.some((t) => t <= now)) {
      this.followUps = this.followUps.filter((t) => t > now);
      // Follow-ups stop once no payment is pending.
      if (await this.scanner.hasPending()) triggers.push('follow-up');
      else this.followUps = [];
    }
    for (const [trigger, until] of Object.entries(this.waiting) as [FetchTrigger, string][]) {
      if (until > now) continue;
      delete this.waiting[trigger];
      triggers.push(trigger);
    }
    for (const trigger of extra) if (!triggers.includes(trigger)) triggers.push(trigger);
    let queued = 0;
    try {
      for (const trigger of triggers) {
        const result = await this.scanAfter(() => this.fetch(trigger, now));
        queued += result.queued;
        this.wait(trigger, result.waitUntil);
      }
    } finally {
      this.notifyDue();
    }
    // A fetch only queues: the scan turns what it found into entries and To review rows.
    if (queued > 0) await this.scanner.scanAndMatch();
  }

  private wait(trigger: FetchTrigger, until: string | null): void {
    if (until === null) return;
    this.waiting[trigger] = earliest(this.waiting[trigger] ?? null, until)!;
    this.notifyDue();
  }

  private notifyDue(): void {
    for (const listener of this.dueListeners) listener();
  }

  /**
   * Each mailbox on its own: an error in one (Gmail down, no network) does not stop the next. Once
   * every mailbox ran, the first error is thrown; what the others queued stays queued.
   */
  private async fetchAll(trigger: FetchTrigger, askedAt: string): Promise<MailFetchResult> {
    const result: MailFetchResult = { read: 0, queued: 0, unreadable: {}, units: 0, needsReconnect: [], skipped: {}, waitUntil: null };
    let failure: { error: unknown } | null = null;
    for (const mailbox of await this.repos.mail.listMailboxes()) {
      if (mailbox.state === 'removed') continue;
      try {
        await this.fetchMailbox(trigger, askedAt, mailbox, result);
      } catch (error) {
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
    return result;
  }

  private async fetchMailbox(trigger: FetchTrigger, askedAt: string, mailbox: Mailbox, result: MailFetchResult): Promise<void> {
    const { mail } = this.repos;
    // Spec, mail sync step 1: ask the fetch policy.
    const state = await this.deps.settings.get('mailFetch');
    const decision = decideFetch({ trigger, now: this.deps.clock.now(), state, mailboxId: mailbox.id, unitsPerMinute: mail.unitsPerMinute });
    if (decision.kind === 'skip') {
      result.skipped[mailbox.id] = decision.reason;
      return;
    }
    if (decision.kind === 'wait') {
      result.waitUntil = earliest(result.waitUntil, decision.until);
      return;
    }
    // Spec, mail sync step 2: a disconnected mailbox waits for Reconnect; one that just lost consent notifies once.
    if (mailbox.state === 'needs-reconnect') {
      result.needsReconnect.push(mailbox.id);
      return;
    }
    if ((await mail.authorize(mailbox.id)) === 'needs-reconnect') {
      await this.lostConsent(mailbox, result);
      return;
    }
    try {
      await new MailboxFetch(this.repos, this.deps, mailbox, state, result, askedAt).run(this.queue);
    } catch (error) {
      // Consent lost between authorize and a search or read: this mailbox stops, the next one goes on.
      if (!(error instanceof MailboxNotConnectedError)) throw error;
      await this.lostConsent(mailbox, result);
    }
  }
}

/**
 * Spec, mail sync steps 3 to 5, 8 and 10, for one mailbox. Every search and read passes the fetch
 * policy's call gate first and adds its units to the fetch state. Whatever happens, the units, the
 * ids read and the signals found so far are kept. Only a fetch that read everything it found moves
 * the search window on. A rate-limit error starts back-off for this mailbox and the fetch goes on
 * to the next one; any other error is thrown.
 */
class MailboxFetch {
  private readonly previous: MailboxFetchState;
  private readonly signals: ReadSignal[] = [];
  private readonly unreadable: UnreadableFound[] = [];
  private readonly read: Map<string, string>;
  private readonly receivedAfter: string;
  /** Spec, first sync: the mailbox has never been fetched in full. Its search starts at the budget month. */
  private readonly firstSync: boolean;
  private readonly monthStart: string;
  /** Accounts the first sync found, for "Pick the accounts to track". */
  private readonly accounts: AccountKey[] = [];
  /** Alerts from banks bapp cannot read yet, found by a discovery's count search. */
  private readonly unsupported: UnsupportedFound[] = [];
  /** The plan's discovery ran in full. */
  private discovered = false;

  constructor(
    private readonly repos: Pick<Repositories, 'mail' | 'trackedAccounts'>,
    private readonly deps: ServiceDeps,
    private readonly mailbox: Mailbox,
    private state: MailFetchState,
    private readonly result: MailFetchResult,
    /** When the trigger fired: the last successful fetch when this one reads everything. */
    private readonly askedAt: string,
  ) {
    this.previous = state.mailboxes[mailbox.id] ?? EMPTY_MAILBOX_STATE;
    // A last fetch ahead of the clock (SPEC.md section 12, clock moved backwards) counts as now, so
    // the window never starts after the emails it should find.
    const last = this.previous.lastSuccessAt && this.previous.lastSuccessAt < askedAt ? this.previous.lastSuccessAt : askedAt;
    const from = this.previous.lastSuccessAt ? shift(last, -FETCH_LIMITS.searchOverlapMs) : mailbox.connectedAt;
    this.firstSync = !this.previous.lastSuccessAt;
    this.monthStart = periodStart(periodKeyOf(askedAt));
    const after = from > mailbox.connectedAt ? from : mailbox.connectedAt;
    this.receivedAfter = this.firstSync && this.monthStart < after ? this.monthStart : after;
    this.read = new Map(Object.entries(this.previous.read));
  }

  /**
   * Ids read are kept from the earliest time a later search of this mailbox starts: the regular
   * window or, when earlier, the next discovery's (10 minutes before the last discovery, or one day
   * back while none has run in full). So the daily discovery never reads an alert a regular fetch read.
   */
  private keptRead(discoveredAt: string | undefined): Record<string, string> {
    const nextDiscovery = discoveredAt === undefined ? shift(this.askedAt, -DISCOVERY.firstLookBackMs) : shift(discoveredAt, -FETCH_LIMITS.searchOverlapMs);
    const from = nextDiscovery < this.receivedAfter ? nextDiscovery : this.receivedAfter;
    return Object.fromEntries([...this.read].filter(([, receivedAt]) => receivedAt >= from));
  }

  async run(queue: EmailSignalQueue): Promise<void> {
    let done = false;
    let backoff: MailboxFetchState['backoff'] = this.previous.backoff;
    let failure: { error: unknown } | null = null;
    try {
      done = await this.fetch();
      if (done) backoff = null;
    } catch (error) {
      if (error instanceof MailRateLimitError) {
        backoff = nextBackoff(this.previous.backoff, this.deps.clock.now());
        this.result.skipped[this.mailbox.id] = 'backoff';
      } else {
        failure = { error };
      }
    }
    // Queued at the time of the push, not the fetch's start: a scan that ran while this fetch read
    // moved the cursor past the start, and would never read these.
    queue.push(this.signals, this.deps.clock.now());
    this.result.queued += this.signals.length;
    const accountsFailure = await this.saveAccounts();
    const current = this.state.mailboxes[this.mailbox.id] ?? EMPTY_MAILBOX_STATE;
    // Spec, daily discovery: stamped only when it ran in full, so one the gate stopped runs again.
    const discoveredAt = done && this.discovered ? this.askedAt : this.previous.discoveredAt;
    // Ids read are saved only with the accounts they listed: when those failed to save, the next
    // fetch is still a first sync and reads them again.
    const mailboxState: MailboxFetchState = accountsFailure
      ? { ...current, lastSuccessAt: this.previous.lastSuccessAt, read: this.previous.read, backoff }
      : {
          ...current,
          lastSuccessAt: done ? this.askedAt : this.previous.lastSuccessAt,
          read: this.keptRead(discoveredAt),
          backoff,
          ...(discoveredAt === undefined ? {} : { discoveredAt }),
        };
    // Units first: the daily fuse depends on them, whatever fails next.
    await this.deps.settings.set('mailFetch', { ...this.state, mailboxes: { ...this.state.mailboxes, [this.mailbox.id]: mailboxState } });
    // Counted with the ids read, so an alert read in a fetch that stopped partway is still counted once.
    if (this.unreadable.length > 0) {
      const { settings } = this.deps;
      await settings.set('unreadableEmails', recordUnreadable(await settings.get('unreadableEmails'), this.unreadable));
    }
    if (this.unsupported.length > 0) {
      const { settings } = this.deps;
      await settings.set('unsupportedBanks', recordUnsupported(await settings.get('unsupportedBanks'), this.unsupported));
    }
    // The fetch's own error first: it is why the accounts and ids are partial.
    if (failure) throw failure.error;
    if (accountsFailure) throw accountsFailure.error;
  }

  /** Saves the accounts a first sync found. Returns the error, so the fetch state is saved before it is thrown. */
  private async saveAccounts(): Promise<{ error: unknown } | null> {
    if (this.accounts.length === 0) return null;
    try {
      await this.repos.trackedAccounts.noteSeen(this.accounts, this.deps.clock.now());
    } catch (error) {
      return { error };
    }
    this.deps.events.emit({ type: 'accounts-changed' });
    return null;
  }

  /** True when the plan's read search and every read it needed ran; false when the call gate stopped them. */
  private async fetch(): Promise<boolean> {
    const { mail } = this.repos;
    const plan = planSearch({
      now: this.askedAt,
      connectedAt: this.mailbox.connectedAt,
      receivedAfter: this.receivedAfter,
      firstSync: this.firstSync,
      discoveredAt: this.previous.discoveredAt ?? null,
      unitsToday: unitsToday(this.state, this.askedAt),
      accounts: await this.repos.trackedAccounts.list(),
      profiles: BANK_PROFILES,
      directory: BANK_DIRECTORY,
      senderDomainSearch: mail.senderDomainSearch,
    });
    const found = plan.read ? await this.readBanks(plan.read) : [];
    if (found === null) return false;
    // The count only names banks bapp cannot read: a gate that stops it leaves the reads a
    // successful fetch, and the discovery unstamped, so it runs again.
    this.discovered = plan.discovery && (plan.count ? await this.countUnsupported(plan.count, new Set(found)) : true);
    return true;
  }

  /**
   * Spec, discovery: searches the banks bapp cannot read and checks only the sender of each match
   * not seen before, never its subject or body. Ids the read search found are a supported bank's
   * own alerts. At most `DISCOVERY.maxSenderChecks` senders per discovery, newest first; the older
   * rest are not counted, since the next discovery starts 10 minutes before this one. True when it
   * ran; false when the call gate stopped it.
   */
  private async countUnsupported(query: MailQuery, readIds: ReadonlySet<string>): Promise<boolean> {
    const { mail } = this.repos;
    if (this.stopped()) return false;
    const search = await mail.search(this.mailbox.id, query);
    this.spent(search.units);
    const store = await this.deps.settings.get('unsupportedBanks');
    const seen = new Set(Object.values(store).flatMap((bank) => bank.seen));
    let checks = 0;
    for (const messageId of search.messageIds) {
      if (readIds.has(messageId) || this.read.has(messageId) || seen.has(`${this.mailbox.id}/${messageId}`)) continue;
      if (checks >= DISCOVERY.maxSenderChecks) break;
      if (this.stopped()) return false;
      // A check of a deleted email is still a call, so it counts toward the limit.
      checks += 1;
      let read: MailSenderRead;
      try {
        read = await mail.readSender(this.mailbox.id, messageId);
      } catch (error) {
        // Deleted since the search: nothing to count, and the count must not fail the fetch.
        if (error instanceof MailMessageGoneError) continue;
        throw error;
      }
      const { sender, units } = read;
      this.spent(units);
      const bank = unsupportedBank(sender.from, BANK_PROFILES, BANK_DIRECTORY);
      if (bank) this.unsupported.push({ ...bank, mailboxId: this.mailbox.id, messageId, receivedAt: sender.receivedAt });
    }
    return true;
  }

  /** Searches supported banks and reads each new alert. The ids the search found, or null when the call gate stopped it. */
  private async readBanks(query: MailQuery): Promise<string[] | null> {
    const { mail } = this.repos;
    if (this.stopped()) return null;
    const search = await mail.search(this.mailbox.id, query);
    this.spent(search.units);

    for (const messageId of search.messageIds) {
      if (this.read.has(messageId)) continue;
      if (this.stopped()) return null;
      const { message, units } = await mail.read(this.mailbox.id, messageId);
      this.spent(units);
      this.result.read += 1;
      this.read.set(messageId, message.receivedAt);
      const bank = bankForSender(message.from, BANK_PROFILES);
      if (!bank) continue;
      const parsed = safeParse(bank, message);
      if (parsed.kind === 'unreadable') {
        this.result.unreadable[bank.id] = (this.result.unreadable[bank.id] ?? 0) + 1;
        this.unreadable.push({ bankId: bank.id, key: `${this.mailbox.id}/${message.id}`, sample: maskedSample(message) });
      }
      if (parsed.kind !== 'debit') continue;
      const { debit } = parsed;
      const receivedAt = emailSignalTime(debit.printed, message.sentAt, message.receivedAt);
      if (this.firstSync && debit.accountLast4 !== null && receivedAt >= this.monthStart) this.accounts.push({ bankId: bank.id, last4: debit.accountLast4 });
      // Spec, first sync: only debits after the connection become signals.
      if (receivedAt < this.mailbox.connectedAt) continue;
      this.signals.push({
        id: emailSignalId(this.mailbox.id, message.id),
        source: 'email',
        app: null,
        sender: bank.name,
        receivedAt,
        amount: debit.amount,
        payeeUpiId: debit.payeeUpiId,
        payeeName: debit.payeeName,
        upiRef: debit.upiRef,
        bankId: bank.id,
        accountLast4: debit.accountLast4,
        mailboxId: this.mailbox.id,
        messageId: message.id,
      });
    }
    return search.messageIds;
  }

  /** Spec, fetch policy: a spent fuse or pace stops the fetch before the next call. */
  private stopped(): boolean {
    const gate = callGate(this.state, this.mailbox.id, this.deps.clock.now(), this.repos.mail.unitsPerMinute);
    if (!gate) return false;
    if (gate.kind === 'wait') this.result.waitUntil = earliest(this.result.waitUntil, gate.until);
    else this.result.skipped[this.mailbox.id] = gate.reason;
    return true;
  }

  private spent(units: number): void {
    this.result.units += units;
    this.state = recordUnits(this.state, this.mailbox.id, units, this.deps.clock.now());
  }
}

/** A foreground consent screen closed by you is not a failure: null. */
async function cancelledAsNull<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof MailConnectCancelledError) return null;
    throw error;
  }
}

/**
 * SPEC.md section 5, bank email privacy: a bank parse function that throws is an unreadable alert.
 * Its error is dropped, never rethrown or logged, because a parser's message can quote the email.
 */
function safeParse(bank: BankProfile, message: MailMessage): BankEmailParse {
  try {
    return parseBankEmail(bank, message);
  } catch {
    return { kind: 'unreadable' };
  }
}

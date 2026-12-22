// .scratch/bank-email/spec.md, mail sync: one fetch of every connected mailbox, which queues parsed
// bank email debits for the scan. Mail sync never writes entries: the scan reads the queue through
// the email signal reader (signal-readers.ts). SPEC.md section 5, bank email.
//
// Each fetch asks the fetch policy first (fetch-policy.ts). Foreground triggers: app open, Refresh
// and a pending payment's follow-ups, which run only while bapp stays open. In the background
// (ticket 15, ADR 0002): the schedule, run by a repeating background job (30 minutes by day, 2 hours
// at night), and the paced waits left when bapp left the foreground. A Gmail notification from a
// supported bank (ticket 17, gmail-trigger.ts) asks for a one-off wake at once: closed, the wake
// fetches; open, the wake runs in bapp's own process and the foreground fetches. A wake waits inside
// itself for a wait due soon, such as the Gmail retry, and books no wake after it. Each background
// fetch writes a line to the background log (background-log.ts). Fetch state is kept in the
// `mailFetch` setting, on the device. Tracked accounts apply in the scan (scan-planner.ts); a mailbox's first sync lists the
// accounts of the budget month. What each fetch searches is the search plan (mail-search-plan.ts):
// banks with tracked or undecided accounts, and once a local day a discovery of every supported bank
// plus a count of banks bapp cannot read yet, from their senders alone.
import { periodKeyOf, periodStart } from '@/lib/period';
import { MailboxNotConnectedError, MailConnectCancelledError, MailMessageGoneError, MailRateLimitError, type MailSenderRead } from '@/repositories/mail';
import type { AccountKey } from '@/types/accounts';
import type { BackgroundLogEvent } from '@/types/background-log';
import type { BackgroundFetchState, FetchSkipReason, FetchTrigger, MailboxFetchState, MailFetchState } from '@/types/fetch';
import type { BankEmailParse, BankProfile, Mailbox, MailMessage, MailQuery, MailSender } from '@/types/mail';
import type { CardRequest } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { bankForSender, emailSignalTime, parseBankEmail } from './bank-email-parse';
import { BANK_DIRECTORY } from './bank-directory';
import { BANK_PROFILES, isBetaEmail } from './bank-profiles';
import { fetchLogEvent } from './background-log';
import { callGate, decideFetch, earliestWait, emptyRetryAt, EMPTY_MAILBOX_STATE, FETCH_LIMITS, followUpTimes, nextBackoff, nextScheduleAt, recordUnits, repeatInterval, scheduleDue, unitsToday } from './fetch-policy';
import { configureGmailTrigger, gmailSenderNames } from './gmail-trigger';
import type { Repositories, ServiceDeps } from './index';
import { MAILBOX_LIMIT, mailStatusView, pausedText, type MailStatusView } from './mail-status-view';
import { CARD_FRESH_MS, cardBlock, EMAIL_CARD_FRESH_MS, isFreshSignal } from './outside-card';
import { repeatedAlerts } from './same-alert';
import { joinsSaved, SAME_PAYMENT_MS, type SavedSignal } from './signal-dedup';
import type { SettingsService } from './settings-service';
import type { ScanResult, SmsService } from './sms-service';
import { DISCOVERY, planSearch } from './mail-search-plan';
import { maskedSample, recordUnreadable, type UnreadableFound } from './unreadable-emails';
import { recordUnsupported, unsupportedBank, type UnsupportedFound } from './unsupported-banks';

/** Where the wallet card says a bank email payment was seen: "Bank email · 3 min ago". */
export const EMAIL_CARD_LABEL = 'Bank email';

/** Queued signals are read by every scan within a day; the scan skips ones it saved before. */
export const QUEUE_KEEP_MS = 24 * 60 * 60_000;

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/** Spec, signal identity: namespaced by mailbox and message, so it never clashes with an SMS or notification id. */
export const emailSignalId = (mailboxId: string, messageId: string) => `e-${mailboxId}-${messageId}`;

/**
 * Email signals a fetch found, waiting for the scan. Each keeps the time it was queued; the scan
 * reads those queued since its cursor (`lastSmsScanAt` minus the overlap), so a scan that fails
 * reads them again. Kept in the device-only `emailQueue` setting: a background fetch runs in a JS
 * process that ends before the next scan (ticket 15).
 */
export class EmailSignalQueue {
  constructor(private readonly settings: SettingsService) {}

  /** Adds `signals`, replacing a queued one with the same id, and drops ones older than a day. */
  async push(signals: ReadSignal[], queuedAt: string): Promise<void> {
    if (signals.length === 0) return;
    const ids = new Set(signals.map((s) => s.id));
    const cutoff = shift(queuedAt, -QUEUE_KEEP_MS);
    const items = await this.settings.get('emailQueue');
    await this.settings.set('emailQueue', [...items.filter((i) => !ids.has(i.signal.id) && i.queuedAt >= cutoff), ...signals.map((signal) => ({ signal, queuedAt }))]);
  }

  /** Signals queued at or after `from`. */
  async since(from: string): Promise<ReadSignal[]> {
    return (await this.settings.get('emailQueue')).filter((i) => i.queuedAt >= from).map((i) => ({ ...i.signal }));
  }

  /** Whether any signal is queued. */
  async any(): Promise<boolean> {
    return (await this.settings.get('emailQueue')).length > 0;
  }
}

/** Where a fetch runs. In the background bapp shows no UI: no permission prompt. */
export type FetchFrom = 'foreground' | 'background';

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
  /** Mailboxes that made a Gmail call this fetch. */
  mailboxes: number;
  /** Wallet cards this fetch asked to open. */
  cards: number;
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
const latest = (a: string | null, b: string | null) => (a === null ? b : b === null || a >= b ? a : b);

export class MailSyncService {
  private running: { trigger: FetchTrigger; promise: Promise<MailFetchResult>; generation: number } | null = null;
  /** Counts Connects and Reconnects. A fetch that started before the latest one listed stale mailboxes. */
  private generation = 0;
  /** A pending payment's follow-up times still to run while bapp is open. Dropped when bapp leaves. */
  private followUps: string[] = [];
  /** Triggers that hit a mailbox's pace, and when to run them again. */
  private waiting: Partial<Record<FetchTrigger, string>> = {};
  private readonly dueListeners = new Set<() => void>();
  /** bapp is in the foreground in this JS process: its own timer runs the triggers, not the wakes. */
  private active = false;
  /** bapp left the foreground and has not returned: a pace wait found now goes to the wakes. */
  private away = false;
  /** Hand-overs between the foreground and the background wakes, one at a time. */
  private handovers: Promise<void> = Promise.resolve();
  /**
   * The background wake running in this process, so Reset app can wait for it. A repeating run and a
   * one-off wake can overlap; each waits for the one before it.
   */
  private wake: Promise<string | null> | null = null;
  /** Ticket 17: when the newest Gmail notification the foreground `gmail` trigger runs for asked. */
  private gmailAt: string | null = null;

  constructor(
    private readonly repos: Pick<Repositories, 'mail' | 'trackedAccounts' | 'phoneNotifications' | 'backgroundJobs' | 'backgroundLog' | 'walletCard' | 'paymentNotifications' | 'paymentSignals'>,
    private readonly deps: ServiceDeps,
    private readonly queue: EmailSignalQueue,
    private readonly scanner: Pick<SmsService, 'scanAndMatch' | 'hasPending' | 'cardState'>,
  ) {}

  /**
   * SPEC.md section 5, Refresh: fetches once unless the daily fuse is spent or back-off is on,
   * then scans, so what the fetch found reaches wallets and To review. A mailbox that hit its pace
   * goes on at `nextDue()`.
   */
  async refresh(): Promise<RefreshResult> {
    const fetch = await this.scanAfter(() => this.fetch('refresh'));
    await this.wait('refresh', fetch.waitUntil);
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
   * fetches only when the last successful fetch is over 10 minutes old. A Gmail notification whose
   * wake has not run yet (ticket 17) fetches first, so app open then falls inside its merge gap.
   * Each return tells the listener again whether to watch Gmail, and holds the repeating background
   * job while a mailbox can be fetched. Holding the job fails: app open still fetches, then that
   * error is thrown.
   */
  async opened(): Promise<void> {
    this.active = true;
    this.away = false;
    const pending = await this.scanner.hasPending();
    // One clock reading for the follow-up times and the return fetch's stamp, so +2 lands exactly
    // on the end of the merge gap the return fetch starts.
    const now = this.deps.clock.now();
    this.followUps = pending ? followUpTimes(now) : [];
    const held = await this.takeBack(now);
    this.notifyDue();
    await configureGmailTrigger(this.repos, this.deps.settings);
    const gmail = await this.takeGmail();
    await this.runDue(gmail ? ['gmail', 'app-open'] : ['app-open'], now);
    if (held) throw held.error;
  }

  /** Ticket 17: takes the listener's request into the foreground. True when there was one. */
  private async takeGmail(): Promise<boolean> {
    const asked = await this.repos.paymentNotifications.takeGmailRequest();
    if (asked === null) return false;
    this.gmailAt = latest(this.gmailAt, asked);
    return true;
  }

  /** Runs the follow-ups and paced triggers due now. The foreground hook calls it at `nextDue()`. */
  due(): Promise<void> {
    return this.runDue([], this.deps.clock.now());
  }

  /**
   * bapp left the foreground: its timer stops and the follow-ups still to run are dropped (ADR 0002).
   * The waits still to run go to the background, with a wake now that waits for them inside itself.
   * Resolves once the repeating job is held.
   */
  left(): Promise<void> {
    this.active = false;
    this.away = true;
    const work = { waits: this.waiting, gmailAt: this.gmailAt };
    this.followUps = [];
    this.waiting = {};
    this.gmailAt = null;
    this.notifyDue();
    return this.handover(() => this.handOver(work));
  }

  /**
   * A background wake (ticket 15): runs the paced waits that are due and the schedule, each through
   * the fetch policy, which keeps them inside the 75% fuse and back-off, and writes a background log
   * line for each. Only queues: the next scan writes entries. Returns when the earliest wait left is
   * due, for the wake to wait inside itself (`wakeAgainIn`), or null. Books no wake: the repeating
   * job is the safety net. A fetch's error is thrown after the waits it found are saved. With bapp in
   * the foreground in this process the foreground timer runs the triggers: the wake only runs a Gmail
   * notification's fetch (ticket 17), in the foreground. Wakes in one process run one at a time.
   */
  background(): Promise<string | null> {
    const before = this.wake?.catch(() => null) ?? Promise.resolve(null);
    const run: Promise<string | null> = before
      .then(() => (this.active ? this.gmailInForeground() : this.runWake()))
      .finally(() => {
        if (this.wake === run) this.wake = null;
      });
    this.wake = run;
    return run;
  }

  /** Ticket 17: the listener asked for a fetch while bapp is open. It runs as a foreground trigger. */
  private async gmailInForeground(): Promise<null> {
    if (await this.takeGmail()) await this.runDue(['gmail'], this.deps.clock.now());
    return null;
  }

  private async runWake(): Promise<string | null> {
    const now = this.deps.clock.now();
    const found: Partial<Record<FetchTrigger, string>> = {};
    let failure: { error: unknown } | null = null;
    try {
      // What is due leaves the saved state before any fetch, so a wake that fails never wakes again
      // at once for it, and a leave or return during the fetches finds the state current.
      const due = await this.handover(() => this.takeDue(now));
      if (due.triggers.length === 0) await this.log({ event: 'nothing-due' });
      for (const trigger of due.triggers) {
        let result: MailFetchResult;
        try {
          result = await this.fetch(trigger, now, 'background', sinceFor(trigger, due.gmailAt, now));
        } catch (error) {
          await this.log({ event: 'fetch-failed', trigger });
          throw error;
        }
        await this.log(fetchLogEvent(trigger, result, this.deps.clock.now()));
        if (result.waitUntil !== null) found[trigger] = earliest(found[trigger] ?? null, result.waitUntil)!;
        const retry = emptyRetry(trigger, result, now);
        if (retry !== null) found.retry = earliest(found.retry ?? null, retry)!;
      }
    } catch (error) {
      failure = { error };
    }
    // Saving what the wake found fails: that error is thrown, not the fetch's. The repeating job
    // still wakes bapp, so background fetching never stops for good.
    const again = await this.handover(() => this.afterWake(found));
    if (failure) throw failure.error;
    return again;
  }

  /** Adds a line to the background log. Never fails: the log never stops a fetch. */
  private log(event: BackgroundLogEvent): Promise<void> {
    return this.repos.backgroundLog.append({ ...event, at: this.deps.clock.now() });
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
   * Reset app: waits for running fetches to end, then forgets the follow-ups and the waits and drops
   * the background wake. Fetch state, the queued signals no scan has read and what the wakes hold are
   * settings (`mailFetch`, `emailQueue`, `backgroundFetch`), which the reset writes back to defaults.
   */
  async forget(): Promise<void> {
    await this.settle();
    // A wake that started before the reset ends first, so it holds no wake after it.
    while (this.wake) await this.wake.catch(() => undefined);
    this.followUps = [];
    this.waiting = {};
    this.gmailAt = null;
    this.notifyDue();
    await this.handover(() => this.repos.backgroundJobs.cancel());
    // Ticket 17: the listener stops watching Gmail, and a request it made before the reset is dropped.
    const { paymentNotifications } = this.repos;
    await paymentNotifications.configureGmail({ enabled: false, senderNames: gmailSenderNames(BANK_PROFILES) });
    await paymentNotifications.takeGmailRequest();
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
    // Ticket 17: with no mailbox left, the listener stops watching Gmail.
    await configureGmailTrigger(this.repos, this.deps.settings);
  }

  private async connected(mailboxId: string): Promise<void> {
    await this.repos.phoneNotifications.dismissMailboxDisconnected(mailboxId);
    this.deps.events.emit({ type: 'mailboxes-changed' });
    await configureGmailTrigger(this.repos, this.deps.settings);
    this.generation += 1;
    // Spec: Connect and Reconnect fetch at once, as Refresh does (even right after a good fetch). It
    // runs from the due timer (useMailFetchTriggers), so the consent screen's caller returns now
    // and a failure reaches the error banner. Before onboarding ends, it runs when bapp opens Home.
    this.waiting.refresh = this.deps.clock.now();
    this.notifyDue();
  }

  /**
   * Spec, mail sync step 2: a mailbox found without consent. Its state is saved as needs-reconnect
   * by the mail repository, so the next fetch skips it quietly: one notification per loss. The
   * notification permission is asked when Android has not asked yet; refused, nothing is posted and
   * Payment detection still shows "Gmail disconnected".
   */
  private async lostConsent(mailbox: Mailbox, result: MailFetchResult, from: FetchFrom): Promise<void> {
    result.needsReconnect.push(mailbox.id);
    // Removed while this fetch ran: not a lost consent.
    const now = (await this.repos.mail.listMailboxes()).find((m) => m.id === mailbox.id);
    if (now?.state !== 'needs-reconnect') return;
    this.deps.events.emit({ type: 'mailboxes-changed' });
    // Ticket 17: with no mailbox left to fetch, the listener stops watching Gmail until Reconnect.
    await configureGmailTrigger(this.repos, this.deps.settings);
    const phone = this.repos.phoneNotifications;
    let permission = await phone.permission();
    // Never from the background: Android's prompt needs a screen (ticket 13 follow-up).
    if (permission === 'undetermined' && from === 'foreground') permission = await phone.requestPermission();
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
   * `since`: when the Gmail notification a `gmail` fetch runs for asked (fetch policy).
   */
  async fetch(trigger: FetchTrigger, askedAt: string = this.deps.clock.now(), from: FetchFrom = 'foreground', since?: string): Promise<MailFetchResult> {
    while (this.running) {
      if (this.running.trigger === trigger && this.running.generation === this.generation) return this.running.promise;
      await this.running.promise.catch(() => undefined);
    }
    const promise = this.fetchAll(trigger, askedAt, from, since).finally(() => {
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
    // Ticket 17: a Gmail notification fetches first, so it is the one fetch of its gap and an empty
    // result gets its retry; the other triggers then fall inside its gap.
    if (triggers.includes('gmail')) triggers.sort((a, b) => Number(b === 'gmail') - Number(a === 'gmail'));
    let queued = 0;
    try {
      for (const trigger of triggers) {
        const since = sinceFor(trigger, this.gmailAt, now);
        const result = await this.scanAfter(() => this.fetch(trigger, now, 'foreground', since));
        queued += result.queued;
        await this.wait(trigger, result.waitUntil);
        await this.wait('retry', emptyRetry(trigger, result, now));
      }
    } finally {
      this.notifyDue();
    }
    // A fetch only queues: the scan turns what it found into entries and To review rows.
    if (queued > 0) await this.scanner.scanAndMatch();
  }

  /** Runs `step` after every earlier hand-over, so a quick leave and return never interleave. */
  private handover<T>(step: () => Promise<T>): Promise<T> {
    const next = this.handovers.then(step, step);
    this.handovers = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /**
   * bapp left: adds its waits to what the background holds, holds the repeating job, and asks for a
   * wake now when a wait is left: that wake waits inside itself until the wait is due (at most 2
   * minutes, the merge gap). Holding the job fails: the wake is still asked, then that error is thrown.
   */
  private async handOver(work: { waits: Partial<Record<FetchTrigger, string>>; gmailAt: string | null }): Promise<void> {
    const now = this.deps.clock.now();
    const state = await this.deps.settings.get('backgroundFetch');
    const waits = { ...state.waits };
    for (const [trigger, until] of Object.entries(work.waits) as [FetchTrigger, string][]) {
      // A follow-up that hit the pace stops with the other follow-ups when bapp leaves.
      if (trigger !== 'follow-up') waits[trigger] = earliest(waits[trigger] ?? null, until)!;
    }
    const next = backgroundState({ ...state, waits, gmailAt: latest(state.gmailAt ?? null, work.gmailAt) ?? undefined });
    await this.deps.settings.set('backgroundFetch', next);
    const held = await this.held(this.keepRepeating(next, now, true));
    // Unknown whether a mailbox can be fetched: the wake finds out, and drops the job if none can.
    if (held.fetchable && earliestWait(next) !== null) await this.repos.backgroundJobs.wakeNow();
    if (held.failure) throw held.failure.error;
  }

  /** `keepRepeating`'s outcome, with its error kept for the caller to throw once the rest ran. */
  private async held(keep: Promise<boolean>): Promise<{ fetchable: boolean; failure: { error: unknown } | null }> {
    try {
      return { fetchable: await keep, failure: null };
    } catch (error) {
      return { fetchable: true, failure: { error } };
    }
  }

  /**
   * bapp returned: the waits come back to the foreground timer, and the repeating job is held (app
   * start). The schedule stays. Returns the error holding the job threw, for `opened()` to throw
   * after its fetch.
   */
  private takeBack(now: string): Promise<{ error: unknown } | null> {
    return this.handover(async () => {
      const state = await this.deps.settings.get('backgroundFetch');
      for (const [trigger, until] of Object.entries(state.waits) as [FetchTrigger, string][]) {
        // A follow-up wait saved before follow-ups stopped running closed (ADR 0002) is dropped: the
        // return starts its own follow-ups when a payment is pending.
        if (trigger !== 'follow-up') this.waiting[trigger] = earliest(this.waiting[trigger] ?? null, until)!;
      }
      this.gmailAt = latest(this.gmailAt, state.gmailAt ?? null);
      const next = backgroundState({ ...state, waits: {}, gmailAt: undefined });
      await this.deps.settings.set('backgroundFetch', next);
      return (await this.held(this.keepRepeating(next, now, true))).failure;
    });
  }

  /**
   * A wake starts: takes the waits and scheduled fetch due at `now` out of what the background holds,
   * and moves the schedule on. Nothing is due while bapp is open in this process.
   */
  private async takeDue(now: string): Promise<{ triggers: FetchTrigger[]; gmailAt: string | null }> {
    if (this.active) return { triggers: [], gmailAt: null };
    const state = await this.deps.settings.get('backgroundFetch');
    const triggers: FetchTrigger[] = [];
    // Ticket 17: a Gmail notification asked for this wake. Several since the last wake are one fetch.
    const asked = await this.repos.paymentNotifications.takeGmailRequest();
    const gmailAt = latest(state.gmailAt ?? null, asked);
    if (asked !== null) triggers.push('gmail');
    const waits = { ...state.waits };
    for (const [trigger, until] of Object.entries(state.waits) as [FetchTrigger, string][]) {
      if (until > now) continue;
      delete waits[trigger];
      // A follow-up wait saved before follow-ups stopped running closed (ADR 0002) is dropped.
      if (trigger !== 'follow-up' && !triggers.includes(trigger)) triggers.push(trigger);
    }
    let scheduled = state.nextScheduleAt;
    if (scheduleDue(scheduled, now)) {
      if (!triggers.includes('schedule')) triggers.push('schedule');
      scheduled = nextScheduleAt(now);
    }
    // A Gmail notification fetches first, as in the foreground, also when its gap wait came due with
    // a retry or another wait: it is the one fetch of its gap and an empty result gets its retry.
    if (triggers.includes('gmail')) triggers.sort((a, b) => Number(b === 'gmail') - Number(a === 'gmail'));
    await this.deps.settings.set('backgroundFetch', backgroundState({ ...state, waits, nextScheduleAt: scheduled, gmailAt: gmailAt ?? undefined }));
    return { triggers, gmailAt };
  }

  /**
   * A wake ends: adds the waits its fetches hit and switches the repeating job's interval when the
   * day or night period changed. A leave or return during the wake already changed the saved state,
   * so it is read again. When bapp came back meanwhile, the foreground timer takes the waits.
   * Returns when the earliest wait left is due, or null.
   */
  private async afterWake(found: Partial<Record<FetchTrigger, string>>): Promise<string | null> {
    const now = this.deps.clock.now();
    const state = await this.deps.settings.get('backgroundFetch');
    const waits = { ...state.waits };
    for (const [trigger, until] of Object.entries(found) as [FetchTrigger, string][]) {
      if (this.active) this.waiting[trigger] = earliest(this.waiting[trigger] ?? null, until)!;
      else waits[trigger] = earliest(waits[trigger] ?? null, until)!;
    }
    if (this.active && found.gmail) this.gmailAt = latest(this.gmailAt, state.gmailAt ?? null);
    if (this.active) this.notifyDue();
    const next = backgroundState({ ...state, waits });
    await this.deps.settings.set('backgroundFetch', next);
    const fetchable = await this.keepRepeating(next, now, false);
    return fetchable && !this.active ? earliestWait(next) : null;
  }

  /**
   * Holds the repeating background job while a mailbox can be fetched, else drops every wake. Its
   * interval follows the day and night schedule (`repeatInterval`). `register`: bapp opened or left,
   * so the job is held again even at the same interval; a wake changes it only when the interval
   * changed (day to night, the last night interval, night to day). A call that fails leaves the job at its old interval, never stopped. Returns whether a
   * mailbox can be fetched.
   */
  private async keepRepeating(state: BackgroundFetchState, now: string, register: boolean): Promise<boolean> {
    const { backgroundJobs, mail } = this.repos;
    const fetchable = (await mail.listMailboxes()).some((m) => m.state === 'connected');
    if (!fetchable) {
      await backgroundJobs.cancel();
      if (state.repeatMs !== undefined) await this.deps.settings.set('backgroundFetch', backgroundState({ ...state, repeatMs: undefined }));
      return false;
    }
    const every = repeatInterval(now);
    if (!register && state.repeatMs === every) return true;
    await backgroundJobs.repeatEvery(every);
    if (state.repeatMs !== every) await this.deps.settings.set('backgroundFetch', backgroundState({ ...state, repeatMs: every }));
    return true;
  }

  /**
   * A foreground trigger hit a mailbox's pace: the timer runs it again at `until`. When bapp left
   * while it fetched, the background wakes run it instead (spec: a fetch that stopped at the pace
   * goes on in the background).
   */
  private async wait(trigger: FetchTrigger, until: string | null): Promise<void> {
    if (until === null) return;
    this.waiting[trigger] = earliest(this.waiting[trigger] ?? null, until)!;
    this.notifyDue();
    if (!this.away) return;
    const work = { waits: this.waiting, gmailAt: this.gmailAt };
    this.waiting = {};
    this.gmailAt = null;
    this.notifyDue();
    await this.handover(() => this.handOver(work));
  }

  private notifyDue(): void {
    for (const listener of this.dueListeners) listener();
  }

  /**
   * Each mailbox on its own: an error in one (Gmail down, no network) does not stop the next. Once
   * every mailbox ran, what they queued asks the wallet card to open, then the first error is
   * thrown; what the others queued stays queued.
   */
  private async fetchAll(trigger: FetchTrigger, askedAt: string, from: FetchFrom, since: string | undefined): Promise<MailFetchResult> {
    const result: MailFetchResult = { read: 0, queued: 0, unreadable: {}, units: 0, needsReconnect: [], skipped: {}, waitUntil: null, mailboxes: 0, cards: 0 };
    const queued: ReadSignal[] = [];
    let failure: { error: unknown } | null = null;
    for (const mailbox of await this.repos.mail.listMailboxes()) {
      if (mailbox.state === 'removed') continue;
      const units = result.units;
      try {
        await this.fetchMailbox(trigger, askedAt, mailbox, result, from, since, queued);
      } catch (error) {
        failure ??= { error };
      }
      if (result.units > units) result.mailboxes += 1;
    }
    try {
      result.cards = await this.openCards(queued);
    } catch (error) {
      failure ??= { error };
    }
    if (failure) throw failure.error;
    return result;
  }

  /**
   * Spec, mail sync step 9: asks the wallet card to queue every outside payment this fetch found
   * that may open a card: signal time within 24 hours (a bank email's rule 5 window), no bapp
   * payment it may belong to, account counting, one request per alert when both mailboxes have it
   * (this fetch or one queued before) (SPEC.md section 5, card rules 4 to 6), and not the same
   * payment as a signal the scan saved already (duplicate rule: the scan joins it to that payment). They go in one
   * request, oldest first, so the card shows them in the order you paid. Older debits ask nothing;
   * the scan places them by brand or sends them to To review. The native card applies the same
   * rules again with its own clock, its settings and the duplicate rule, and stays shut while bapp
   * is in front (it records the payments, so their SMS opens no card later). A beta bank's email asks
   * nothing (SPEC.md section 5, beta banks): the card adds a brand's payment even when you close it.
   */
  private async openCards(queued: ReadSignal[]): Promise<number> {
    const now = this.deps.clock.now();
    const fresh = queued.filter((s) => !isBetaEmail(s) && isFreshSignal(s.receivedAt, now, EMAIL_CARD_FRESH_MS, CARD_FRESH_MS)).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
    if (fresh.length === 0) return 0;
    // A copy of an alert an earlier fetch queued (read late from the other mailbox) asks nothing:
    // the native card cannot pair two bank emails, they are one source.
    const ids = new Set(queued.map((s) => s.id));
    const earlier = (await this.queue.since(shift(now, -QUEUE_KEEP_MS))).filter((s) => !ids.has(s.id));
    const repeats = repeatedAlerts(fresh, earlier);
    const [state, saved] = await Promise.all([this.scanner.cardState(), this.savedNear(fresh)]);
    const requests = fresh
      .filter((signal) => !repeats.has(signal.id) && cardBlock({ ...signal, at: signal.receivedAt }, state, now) === null && !joinsSaved({ ...signal, at: signal.receivedAt }, saved))
      .map((signal): CardRequest => ({
        signalId: signal.id,
        source: signal.source,
        amount: signal.amount,
        upiRef: signal.upiRef,
        payeeUpiId: signal.payeeUpiId,
        payeeName: signal.payeeName,
        signalAt: signal.receivedAt,
        sourceLabel: EMAIL_CARD_LABEL,
        bankId: signal.bankId,
        accountLast4: signal.accountLast4,
      }));
    if (requests.length > 0) await this.repos.walletCard.show(requests);
    // The background log counts the debits asked; the native card decides which join its queue.
    return requests.length;
  }

  /** Saved signals `signals` may pair with or repeat (`joinsSaved`): near in time, or with their ids or references, and every signal linked to those. */
  private async savedNear(signals: ReadSignal[]): Promise<SavedSignal[]> {
    const { paymentSignals } = this.repos;
    const times = signals.map((s) => s.receivedAt).sort();
    const [nearby, seen] = await Promise.all([
      paymentSignals.listReceivedBetween(shift(times[0], -SAME_PAYMENT_MS), shift(times[times.length - 1], SAME_PAYMENT_MS)),
      paymentSignals.listSeen(signals.map((s) => s.id), signals.flatMap((s) => s.upiRef ?? [])),
    ]);
    const near = [...new Map([...nearby, ...seen].map((s) => [s.id, s])).values()];
    const linked = near.length > 0 ? await paymentSignals.listLinked(near.map((s) => s.id)) : [];
    return [...new Map([...near, ...linked].map((s) => [s.id, s])).values()].map((s) => ({ ...s, at: s.receivedAt }));
  }

  private async fetchMailbox(trigger: FetchTrigger, askedAt: string, mailbox: Mailbox, result: MailFetchResult, from: FetchFrom, since: string | undefined, queued: ReadSignal[]): Promise<void> {
    const { mail } = this.repos;
    // Spec, mail sync step 1: ask the fetch policy.
    const state = await this.deps.settings.get('mailFetch');
    const decision = decideFetch({ trigger, now: this.deps.clock.now(), state, mailboxId: mailbox.id, unitsPerMinute: mail.unitsPerMinute, since });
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
      await this.lostConsent(mailbox, result, from);
      return;
    }
    try {
      await new MailboxFetch(this.repos, this.deps, mailbox, state, result, askedAt).run(this.queue, queued);
    } catch (error) {
      // Consent lost between authorize and a search or read: this mailbox stops, the next one goes on.
      if (!(error instanceof MailboxNotConnectedError)) throw error;
      await this.lostConsent(mailbox, result, from);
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
  /** Banks whose debit alert named no account, this fetch's and earlier ones'. */
  private readonly unnamedBanks: Set<string>;
  /** Senders of domain matches that no bank bapp reads sent, by message id: checked, never opened. */
  private readonly others = new Map<string, MailSender>();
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
    this.unnamedBanks = new Set(this.previous.unnamedBanks);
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

  /** `queued` gets the signals this fetch queued for the scan. */
  async run(queue: EmailSignalQueue, queued: ReadSignal[]): Promise<void> {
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
    const queueFailure = await this.queueSignals(queue);
    if (!queueFailure) queued.push(...this.signals);
    const accountsFailure = (await this.saveAccounts()) ?? queueFailure;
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
          ...(this.unnamedBanks.size === 0 ? {} : { unnamedBanks: [...this.unnamedBanks] }),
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

  /**
   * Queues the signals found for the scan. Returns the error, so the fetch state is saved before it
   * is thrown; the ids read then stay unread, and the next fetch reads them again.
   */
  private async queueSignals(queue: EmailSignalQueue): Promise<{ error: unknown } | null> {
    try {
      await queue.push(this.signals, this.deps.clock.now());
    } catch (error) {
      return { error };
    }
    this.result.queued += this.signals.length;
    return null;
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
      unnamedBanks: [...this.unnamedBanks],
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
   * own alerts. At most `DISCOVERY.maxSenderChecks` senders per discovery, listed senders before
   * domain matches; the rest are not counted, since the next discovery starts 10 minutes before this
   * one. True when it ran; false when the call gate stopped it.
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
      const checked = this.others.get(messageId);
      if (readIds.has(messageId) || (this.read.has(messageId) && !checked) || seen.has(`${this.mailbox.id}/${messageId}`)) continue;
      if (checked) {
        this.countSender(checked);
        continue;
      }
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
      this.spent(read.units);
      this.countSender(read.sender);
    }
    return true;
  }

  private countSender(sender: MailSender): void {
    const bank = unsupportedBank(sender.from, BANK_PROFILES, BANK_DIRECTORY);
    if (bank) this.unsupported.push({ ...bank, mailboxId: this.mailbox.id, messageId: sender.id, receivedAt: sender.receivedAt });
  }

  /**
   * Searches supported banks and reads each new alert. The ids of their own emails, or null when the
   * call gate stopped it. What a provider matches for a domain is unconfirmed (SPEC.md section 5,
   * Gmail domain search), so a match found only by domain has its sender checked before the email is
   * opened.
   */
  private async readBanks(query: MailQuery): Promise<string[] | null> {
    const { mail } = this.repos;
    if (this.stopped()) return null;
    const search = await mail.search(this.mailbox.id, query);
    this.spent(search.units);
    const byDomain = new Set(search.byDomain);

    for (const messageId of search.messageIds) {
      if (this.read.has(messageId)) continue;
      if (this.stopped()) return null;
      if (byDomain.has(messageId)) {
        if (!(await this.sentByBank(messageId))) continue;
        if (this.stopped()) return null;
      }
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
      if (debit.accountLast4 === null) this.unnamedBanks.add(bank.id);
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
    return search.messageIds.filter((id) => !this.others.has(id));
  }

  /**
   * Whether a bank bapp reads sent `messageId`, from its sender alone. Another sender's email is
   * noted as read, so later fetches skip it. False too for one deleted since the search.
   */
  private async sentByBank(messageId: string): Promise<boolean> {
    let read: MailSenderRead;
    try {
      read = await this.repos.mail.readSender(this.mailbox.id, messageId);
    } catch (error) {
      if (error instanceof MailMessageGoneError) return false;
      throw error;
    }
    this.spent(read.units);
    if (bankForSender(read.sender.from, BANK_PROFILES)) return true;
    this.read.set(messageId, read.sender.receivedAt);
    this.others.set(messageId, read.sender);
    return false;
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

/**
 * Ticket 17, retry: when a Gmail-notification fetch that searched and read no new email tries again.
 * A mailbox that used units searched. A `gmail` merge-gap skip is a mailbox already fetched for the
 * same notification (fetch policy). Null for every other trigger and result.
 */
function emptyRetry(trigger: FetchTrigger, result: MailFetchResult, now: string): string | null {
  const fetchedBefore = Object.values(result.skipped).includes('merge-gap');
  return emptyRetryAt(trigger, { searched: result.units > 0, read: result.read, fetchedBefore }, now);
}

/**
 * The fetch policy's `since` for a trigger in a run that started at `now`: for a Gmail notification,
 * when the newest one asked; for a retry, the run's start, because the Gmail fetch runs first and
 * a mailbox it searched needs no second search at the same moment.
 */
function sinceFor(trigger: FetchTrigger, gmailAt: string | null, now: string): string | undefined {
  if (trigger === 'gmail') return gmailAt ?? undefined;
  return trigger === 'retry' ? now : undefined;
}

/**
 * What the background holds, with only the fields it has today: state saved before follow-ups
 * stopped running closed (ADR 0002) carries a `followUps` list, which is dropped here. A field left
 * undefined is left out.
 */
function backgroundState(state: BackgroundFetchState): BackgroundFetchState {
  return {
    waits: state.waits,
    nextScheduleAt: state.nextScheduleAt,
    ...(state.gmailAt === undefined ? {} : { gmailAt: state.gmailAt }),
    ...(state.repeatMs === undefined ? {} : { repeatMs: state.repeatMs }),
  };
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

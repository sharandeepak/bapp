import { formatINR } from '@/lib/money';
import { periodKeyOf } from '@/lib/period';
import { SignalNotUnassignedError, type AttachPatch, type BankSmsPatch } from '@/repositories/bank-sms';
import { DuplicateUpiRefError, type EntryPatch } from '@/repositories/entries';
import type { PermissionState } from '@/types/device';
import { ENTRY_PAGE_SIZE, type Entry, type Wallet } from '@/types/ledger';
import type { BankSms, CardAccess, CardChoice, InboxSms, MerchantMemory } from '@/types/payments';
import type { SettingKey, UpiAppId } from '@/types/settings';
import type { NotificationSample, NotificationSignal, SignalSource, UpiNotification } from '@/types/signals';

import { knownWallet } from './categories';
import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites } from './ledger-writes';
import { dueForAutoConfirm, fitsPayment, MATCH_AFTER_MS, MATCH_BEFORE_MS, matchSmsToHolds, upgradableBy, type SmsDebit } from './sms-match';
import { buildCardState, choiceForSms, isStaleChoice, nearPendingPayment } from './outside-card';
import { parseBankSms } from './sms-parse';
import { maskDigits, notificationSignalId, parseUpiNotification, payeeNameKey } from './notification-parse';
import { UPI_APP_NAMES } from './payment-service';
import {
  attachesToManual,
  pairFor,
  SAME_PAYMENT_MS,
  signalVerification,
  strongerVerification,
  type CardSignal,
} from './signal-dedup';

/** SPEC.md section 5: each scan re-reads 2 minutes before the last one, so nothing is missed. */
export const SCAN_OVERLAP_MS = 2 * 60_000;

export class SmsNotInReviewError extends Error {
  constructor(readonly smsId: string) {
    super('This bank SMS is no longer waiting for review.');
    this.name = 'SmsNotInReviewError';
  }
}

export class WalletUnavailableError extends Error {
  constructor(readonly walletId: string) {
    super('That wallet no longer exists or is archived. Pick another wallet.');
    this.name = 'WalletUnavailableError';
  }
}

export class PaymentNotPendingError extends Error {
  constructor(readonly entryId: string) {
    super('This payment is no longer waiting for a bank SMS.');
    this.name = 'PaymentNotPendingError';
  }
}

export class SmsSimulatorUnavailableError extends Error {
  constructor() {
    super('Simulating a bank SMS works only with the fake SMS reader (web and Expo Go).');
    this.name = 'SmsSimulatorUnavailableError';
  }
}

export class NotPaymentNotificationError extends Error {
  constructor() {
    super('This notification does not read as a successful UPI payment, so bapp would skip it.');
    this.name = 'NotPaymentNotificationError';
  }
}

export class SignalNotFoundError extends Error {
  constructor(readonly signalId: string) {
    super('That payment signal is not saved.');
    this.name = 'SignalNotFoundError';
  }
}

/** Story 28: what sharing the samples did. `fileName` is null when there was nothing to share. */
export type SamplesShareResult = { count: number; shared: boolean; fileName: string | null };

export type ScanResult = {
  /** False when reading was skipped: SMS off, no permission, or never onboarded. */
  read: boolean;
  /** Pending payments confirmed by an SMS. Each also emitted as `payment-confirmed`. */
  confirmed: Entry[];
  /** Auto-confirmed payments a late SMS upgraded to `verification: 'sms'`. */
  upgraded: Entry[];
  /** Debit SMS saved for To review. */
  unassigned: BankSms[];
  /** Pending payments confirmed with `verification: 'auto'` after 30 minutes. */
  autoConfirmed: Entry[];
  /** SMS skipped because the id or UPI reference was seen before. */
  duplicates: number;
  /** Payments made outside bapp, added to a wallet by a card choice, memory or brand (SPEC.md section 5). */
  added: Entry[];
  /** Outside payments you chose to Skip on the card. Saved as `ignored`. */
  skipped: BankSms[];
  /** Entries a second signal for the same payment attached to (duplicate rule), with their new verification. */
  attached: Entry[];
};

/** A parsed debit from either source, in arrival order. `receivedAt` is the SMS time or the notification's post time. */
type Signal = SmsDebit & { source: SignalSource; app: UpiAppId | null; sender: string };

/**
 * Per scan: payments still pending, and confirmed ones a signal may raise or attach to. `near` is
 * kept current as signals confirm, raise or attach, so a later signal in the same scan sees what an
 * earlier one did, exactly as it would in the next scan.
 */
type MatchState = { pending: Entry[]; near: Entry[]; unclaimed: Entry[] };

/** Settings the notification listener needs. A change re-sends its config. */
const READER_KEYS: readonly SettingKey[] = ['notificationsEnabled', 'upiApps', 'notificationSamples'];

const SAMPLES_MIME = 'text/plain';

const toKey = (s: Pick<BankSms, 'id' | 'source' | 'amount' | 'upiRef' | 'payeeUpiId' | 'receivedAt'>): CardSignal => ({
  id: s.id, source: s.source, amount: s.amount, upiRef: s.upiRef, payeeUpiId: s.payeeUpiId, at: s.receivedAt,
});

const byArrival = (a: Signal, b: Signal) => (a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);


/**
 * Outside payments in one scan. Card choices: `pool` is still free, `used` is removed from the phone
 * at the end. `wallets` is the active wallets, read once per scan.
 */
type ChoicePool = { pool: CardChoice[]; used: Set<string>; wallets: Wallet[] | null };

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/**
 * SMS scan and match, 30-minute auto-confirm, To review assign and ignore, and the web simulator.
 * SPEC.md section 5, F3, section 12.
 */
export class SmsService {
  /** Scans run one at a time, so a foreground scan and a poll never confirm the same payment twice. */
  private queue: Promise<unknown> = Promise.resolve();
  private readonly writes: LedgerWrites;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {
    this.writes = new LedgerWrites(repos, deps);
    // Background refresh when Settings or onboarding change what the listener reads. Every scan
    // sends the config again and reports a failure, so one lost here is not lost for long.
    deps.settings.subscribe((key) => {
      if (READER_KEYS.includes(key)) void this.configureReader().catch(() => undefined);
    });
  }

  /**
   * SPEC.md section 5, when it runs. Reads new SMS (unless SMS is off or not permitted), matches
   * them to pending payments, saves the rest for review, then auto-confirms payments older than
   * 30 minutes. Emits `entries-changed`, one `payment-confirmed` per SMS match, and `review-changed`.
   */
  scanAndMatch(): Promise<ScanResult> {
    return this.serial(() => this.scan({}));
  }

  /** Pending debits exist, so the app keeps polling (every 5 s for up to 2 minutes). */
  async hasPending(): Promise<boolean> {
    return (await this.repos.entries.listPending()).some((e) => e.kind === 'debit');
  }

  // ---- To review (F3) ----

  /** Unassigned bank debits, newest first. */
  listUnassigned(): Promise<BankSms[]> {
    return this.repos.bankSms.listByStatus('unassigned');
  }

  /** Count for the To review tab badge. */
  async reviewCount(): Promise<number> {
    return (await this.listUnassigned()).length;
  }

  /**
   * Creates a confirmed debit with `verification: 'sms'` in `walletId` and marks the SMS assigned.
   * Remembers the payee UPI ID for that wallet, so the next payment there is added on its own
   * (SPEC.md section 5, payments made outside bapp).
   */
  async assign(smsId: string, walletId: string): Promise<Entry> {
    const sms = await this.unassigned(smsId);
    const wallet = await this.repos.wallets.get(walletId);
    if (!wallet || wallet.archivedAt !== null) throw new WalletUnavailableError(walletId);
    const now = this.deps.clock.now();
    let entry: Entry;
    try {
      entry = await this.assignSaved(sms, wallet, now, true);
    } catch (error) {
      // A scan placed it between the read and the write.
      if (error instanceof SignalNotUnassignedError) throw new SmsNotInReviewError(smsId);
      throw error;
    }
    this.deps.events.emit({ type: 'entries-changed', walletIds: [walletId] });
    this.deps.events.emit({ type: 'review-changed' });
    return entry;
  }

  /** Removes the SMS from To review without creating an entry. */
  async ignore(smsId: string): Promise<void> {
    await this.unassigned(smsId);
    await this.repos.bankSms.update(smsId, { status: 'ignored' }, this.deps.clock.now());
    this.deps.events.emit({ type: 'review-changed' });
  }

  // ---- Permission (SPEC.md section 10) ----

  permission(): Promise<PermissionState> {
    return this.repos.smsInbox.permission();
  }

  /** Asks for READ_SMS. Turns the "Read bank SMS" setting on when granted, and leaves it as is otherwise. */
  async requestPermission(): Promise<PermissionState> {
    const state = await this.repos.smsInbox.requestPermission();
    if (state === 'granted') await this.deps.settings.set('smsEnabled', true);
    return state;
  }

  // ---- Outside-payment card (SPEC.md section 5 and 10) ----

  /** Whether the card can show on this phone. */
  cardAccess(): Promise<CardAccess> {
    return this.repos.smsInbox.cardAccess();
  }

  /** Asks for SMS receive permission, then opens "Display over other apps" if still needed. */
  requestCardAccess(): Promise<CardAccess> {
    return this.repos.smsInbox.requestCardAccess();
  }

  /**
   * Writes the copy the card reads: wallets, memory, brand words and pending payments. Call after
   * any of those change, and before the app leaves for a UPI app. Every scan also publishes.
   */
  publishCardState(): Promise<void> {
    return this.serial(() => this.publish());
  }

  // ---- Web "Simulate bank SMS" panel (SPEC.md section 5, where it works) ----

  /** True when the SMS reader is the fake one that accepts simulated messages. */
  canSimulate(): boolean {
    return typeof this.repos.smsInbox.simulate === 'function';
  }

  /** Pushes `sms` into the fake inbox and scans. Reads even when SMS is off, so the panel works on web. */
  simulate(sms: InboxSms): Promise<ScanResult> {
    const inbox = this.repos.smsInbox;
    if (!inbox.simulate) return Promise.reject(new SmsSimulatorUnavailableError());
    inbox.simulate(sms);
    return this.serial(() => this.scan({ sms: true }));
  }

  /** An HDFC-style debit SMS that matches the pending payment `entryId`, received now. */
  async sampleDebitSms(entryId: string): Promise<InboxSms> {
    const entry = await this.repos.entries.get(entryId);
    if (!entry || entry.kind !== 'debit' || entry.status !== 'pending') throw new PaymentNotPendingError(entryId);
    const id = `sim-${this.deps.ids.next()}`;
    const rupees = formatINR(entry.amount).replace('₹', '');
    const ref = sampleRef(id);
    const body = entry.merchantUpiId
      ? `Rs.${rupees} debited from a/c **1234 to VPA ${entry.merchantUpiId}(UPI Ref No ${ref}). Not you? Call 18002586161`
      : `Sent Rs.${rupees}\nFrom HDFC Bank A/C *1234\nTo ${entry.merchantName ?? 'MERCHANT'}\nRef ${ref}\nNot You? SMS BLOCK UPI to 7308080808`;
    return { id, sender: 'AX-HDFCBK', body, receivedAt: this.deps.clock.now() };
  }

  /** Simulates the bank SMS for a pending payment, then scans. */
  async simulatePayment(entryId: string): Promise<ScanResult> {
    return this.simulate(await this.sampleDebitSms(entryId));
  }

  // ---- Web "Simulate UPI notification" panel (story 29) ----

  /** True when the notification reader is the fake one that accepts simulated notifications. */
  canSimulateNotifications(): boolean {
    return typeof this.repos.paymentNotifications.simulate === 'function';
  }

  /**
   * Parses `notification` as the listener would, pushes it into the fake reader and scans. Reads
   * even when notifications are off, so the panel works on web. Throws `NotPaymentNotificationError`
   * for one the parser skips; with samples on, it is still saved as a sample.
   */
  async simulateNotification(notification: UpiNotification): Promise<ScanResult> {
    const reader = this.repos.paymentNotifications;
    if (!reader.simulate) throw new SmsSimulatorUnavailableError();
    const { app, title, body, postedAt } = notification;
    const parsed = parseUpiNotification(app, title, body, postedAt);
    const sample: NotificationSample | null = (await this.deps.settings.get('notificationSamples'))
      ? { app, postedAt, title: maskDigits(title), body: maskDigits(body), parsed: parsed !== null }
      : null;
    if (!parsed) {
      if (sample) reader.simulate(null, sample);
      throw new NotPaymentNotificationError();
    }
    const signal: NotificationSignal = { ...parsed, id: notificationSignalId(app, `sim-${this.deps.ids.next()}`), app, postedAt };
    reader.simulate(signal, sample);
    return this.serial(() => this.scan({ notification: true }));
  }

  /** A GPay-style payment notification, posted now: for the pending payment `entryId`, or ₹120 to Swiggy. */
  async sampleNotification(entryId: string | null): Promise<UpiNotification> {
    const app = (await this.deps.settings.get('preferredUpiApp')) ?? 'gpay';
    const postedAt = this.deps.clock.now();
    if (entryId === null) return { app, title: '₹120 paid to Swiggy', body: 'UPI transaction completed', postedAt };
    const entry = await this.repos.entries.get(entryId);
    if (!entry || entry.kind !== 'debit' || entry.status !== 'pending') throw new PaymentNotPendingError(entryId);
    const payee = entry.merchantName ?? entry.merchantUpiId ?? 'Merchant';
    return { app, title: `${formatINR(entry.amount)} paid to ${payee}`, body: 'UPI transaction completed', postedAt };
  }

  /** The bank SMS for the payment a saved signal describes, received now, then a scan. */
  async simulateSmsFor(signalId: string): Promise<ScanResult> {
    const signal = await this.repos.bankSms.get(signalId);
    if (!signal) throw new SignalNotFoundError(signalId);
    const id = `sim-${this.deps.ids.next()}`;
    const rupees = formatINR(signal.amount).replace('₹', '');
    const body = `Sent Rs.${rupees}\nFrom HDFC Bank A/C *1234\nTo ${signal.payeeName ?? signal.payeeUpiId ?? 'MERCHANT'}\nRef ${sampleRef(id)}\nNot You? SMS BLOCK UPI to 7308080808`;
    return this.simulate({ id, sender: 'AX-HDFCBK', body, receivedAt: this.deps.clock.now() });
  }

  // ---- Notification samples (story 28) ----

  /** The saved samples, newest first. Empty when sample capture is off. */
  notificationSamples(): Promise<NotificationSample[]> {
    return this.repos.paymentNotifications.listSamples();
  }

  /** Turns sample capture on or off. Off clears every saved sample. */
  async setNotificationSamples(on: boolean): Promise<void> {
    await this.deps.settings.set('notificationSamples', on);
    await this.configureReader();
    if (!on) await this.repos.paymentNotifications.clearSamples();
  }

  /** Writes the samples to a text file and opens the share sheet (a download on web). */
  async shareNotificationSamples(): Promise<SamplesShareResult> {
    const samples = await this.repos.paymentNotifications.listSamples();
    if (samples.length === 0) return { count: 0, shared: false, fileName: null };
    const fileName = `bapp-notification-samples-${this.deps.clock.now().slice(0, 10)}.txt`;
    const text = samples
      .map((s) => `${s.postedAt} ${UPI_APP_NAMES[s.app]} (${s.parsed ? 'read as a payment' : 'skipped'})\n${s.title}\n${s.body}`)
      .join('\n\n');
    const uri = await this.repos.files.writeText(fileName, `${text}\n`);
    const shared = await this.repos.sharer.isAvailable();
    if (shared) await this.repos.sharer.shareFile(uri, SAMPLES_MIME, 'Notification samples');
    return { count: samples.length, shared, fileName };
  }

  // ---- Internals ----

  private serial<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async unassigned(smsId: string): Promise<BankSms> {
    const sms = await this.repos.bankSms.get(smsId);
    if (!sms || sms.status !== 'unassigned') throw new SmsNotInReviewError(smsId);
    return sms;
  }

  /** `lastSmsScanAt` minus the overlap; the first run reads from `onboardedAt`. Null before onboarding. */
  private async readFrom(): Promise<string | null> {
    const last = await this.deps.settings.get('lastSmsScanAt');
    if (last !== null) return shift(last, -SCAN_OVERLAP_MS);
    return this.deps.settings.get('onboardedAt');
  }

  private async shouldRead(): Promise<boolean> {
    if (!(await this.deps.settings.get('smsEnabled'))) return false;
    return (await this.repos.smsInbox.permission()) === 'granted';
  }

  private async shouldReadNotifications(): Promise<boolean> {
    if (!(await this.deps.settings.get('notificationsEnabled'))) return false;
    return (await this.repos.paymentNotifications.access()) === 'granted';
  }

  /** Tells the listener which UPI apps to read, whether to read, and whether to keep samples. */
  private async configureReader(): Promise<void> {
    const [enabled, apps, samples] = await Promise.all([
      this.deps.settings.get('notificationsEnabled'),
      this.deps.settings.get('upiApps'),
      this.deps.settings.get('notificationSamples'),
    ]);
    await this.repos.paymentNotifications.configure({ enabled, apps, samples });
  }

  /** `force` reads a source even when it is off or not permitted (the web dev panels). */
  private async scan(force: Partial<Record<SignalSource, boolean>>): Promise<ScanResult> {
    const { entries, smsInbox, paymentNotifications } = this.repos;
    const now = this.deps.clock.now();
    const result: ScanResult = { read: false, confirmed: [], upgraded: [], unassigned: [], autoConfirmed: [], duplicates: 0, added: [], skipped: [], attached: [] };

    await this.configureReader();
    let pending = await entries.listPending();
    const readSms = force.sms === true || (await this.shouldRead());
    const readNotifications = force.notification === true || (await this.shouldReadNotifications());
    const forced = force.sms === true || force.notification === true;
    const from = readSms || readNotifications ? await this.readFrom() : null;
    if (from !== null || forced) {
      // Both sources share one cursor: a scan reads each from the last scan minus the overlap.
      const inbox = readSms ? await smsInbox.readSince(from ?? '') : [];
      const notifications = readNotifications ? await paymentNotifications.readSince(from ?? '') : [];
      result.read = true;
      // Read after the signals: a choice for a signal this read missed waits for the next scan.
      const choices = await smsInbox.listCardChoices();
      const pool: ChoicePool = { pool: [...choices], used: new Set(), wallets: null };
      pending = await this.handleSignals([...smsSignals(inbox), ...notificationSignals(notifications)], pending, now, result, pool);
      await this.applyToWaiting(pool, now, result);
      const done = choices.filter((c) => pool.used.has(c.id) || isStaleChoice(c, now)).map((c) => c.id);
      await smsInbox.removeCardChoices(done);
      await this.deps.settings.set('lastSmsScanAt', now);
    }

    for (const hold of dueForAutoConfirm(pending, now)) {
      const patch: EntryPatch = { status: 'confirmed', verification: 'auto', resolvedAt: now };
      // Architecture review bug 1: a payment cancelled while the scan read signals stays cancelled.
      if (await this.writes.updateIf(hold.id, 'pending', patch)) result.autoConfirmed.push({ ...hold, ...patch });
    }

    this.emit(result);
    await this.publish();
    return result;
  }

  private async publish(): Promise<void> {
    const [smsEnabled, notificationsEnabled, askNewMerchants, theme, haptics, wallets, memories, nameMemories, pending, totals] = await Promise.all([
      this.deps.settings.get('smsEnabled'),
      this.deps.settings.get('notificationsEnabled'),
      this.deps.settings.get('askNewMerchants'),
      this.deps.settings.get('theme'),
      this.deps.settings.get('haptics'),
      this.repos.wallets.list({ includeArchived: false }),
      this.repos.merchants.list(),
      this.repos.merchants.listNames(),
      this.repos.entries.listPending(),
      this.repos.entries.totals(),
    ]);
    const now = this.deps.clock.now();
    await this.repos.smsInbox.publishCardState(
      buildCardState({ smsEnabled, notificationsEnabled, askNewMerchants, theme, haptics, wallets, memories, nameMemories, pending, totals, now }),
    );
  }

  /** Takes the best free choice for `sms` out of the pool. */
  private take(pool: ChoicePool, sms: BankSms): CardChoice | null {
    const choice = choiceForSms(pool.pool, sms);
    if (choice) {
      pool.pool = pool.pool.filter((c) => c.id !== choice.id);
      pool.used.add(choice.id);
    }
    return choice;
  }

  /** The active wallets, read once per scan. */
  private async activeWallets(pool: ChoicePool): Promise<Wallet[]> {
    pool.wallets ??= await this.repos.wallets.list({ includeArchived: false });
    return pool.wallets;
  }

  private async activeWallet(pool: ChoicePool, id: string): Promise<Wallet | null> {
    return (await this.activeWallets(pool)).find((w) => w.id === id && w.archivedAt === null) ?? null;
  }

  /**
   * SPEC.md section 5, payments made outside bapp: an SMS that matches no bapp payment. A card
   * choice, then memory or brand, then To review. Memory and brand are skipped while a bapp payment
   * near the SMS is still pending (rule 4): that SMS goes to To review, as in SPEC.md section 12.
   */
  private async placeOutside(row: BankSms, now: string, pool: ChoicePool, result: ScanResult, pending: Entry[]): Promise<BankSms | null> {
    const choice = this.take(pool, row);
    if (choice && choice.walletId === null) {
      const ignored: BankSms = { ...row, status: 'ignored' };
      if (await this.repos.bankSms.insert(ignored, now)) {
        result.skipped.push(ignored);
        return ignored;
      }
      result.duplicates += 1;
      return null;
    }
    if (!(await this.repos.bankSms.insert(row, now))) {
      result.duplicates += 1;
      return null;
    }
    const entry = await this.placeSaved(row, choice, now, pool, pending);
    if (!entry) {
      result.unassigned.push(row);
      return row;
    }
    result.added.push(entry);
    return { ...row, status: 'assigned', entryId: entry.id };
  }

  /**
   * A saved, unassigned signal: the card choice's wallet, else memory or brand (skipped near a
   * pending bapp payment), else it stays in To review (null).
   */
  private async placeSaved(row: BankSms, choice: CardChoice | null, now: string, pool: ChoicePool, pending: Entry[]): Promise<Entry | null> {
    let wallet = choice?.walletId ? await this.activeWallet(pool, choice.walletId) : null;
    const learn = wallet !== null && choice?.by === 'user';
    if (!wallet && !nearPendingPayment(pending, row.receivedAt)) {
      const memory = await this.memoryFor(row);
      const known = knownWallet({ wallets: await this.activeWallets(pool), memory, payeeName: row.payeeName, payeeUpiId: row.payeeUpiId });
      wallet = known ? await this.activeWallet(pool, known.walletId) : null;
    }
    return wallet ? this.tryAssign(row, wallet, now, learn) : null;
  }

  /** Memory by payee UPI ID, or by normalised payee name when the signal has no UPI ID. */
  private async memoryFor(row: Pick<BankSms, 'payeeUpiId' | 'payeeName'>): Promise<MerchantMemory | null> {
    if (row.payeeUpiId) return this.repos.merchants.get(row.payeeUpiId);
    const nameKey = payeeNameKey(row.payeeName);
    const byName = nameKey ? await this.repos.merchants.getByName(nameKey) : null;
    return byName ? { upiId: byName.nameKey, walletId: byName.walletId, lastName: byName.lastName } : null;
  }

  /** A choice made after its SMS was saved for To review (SPEC.md section 12). */
  private async applyToWaiting(pool: ChoicePool, now: string, result: ScanResult): Promise<void> {
    if (pool.pool.length === 0) return;
    const fresh = new Set(result.unassigned.map((s) => s.id));
    const waiting = (await this.repos.bankSms.listByStatus('unassigned')).filter((s) => !fresh.has(s.id));
    for (const sms of waiting) {
      if (pool.pool.length === 0) return;
      const choice = this.take(pool, sms);
      if (!choice) continue;
      if (choice.walletId === null) {
        await this.repos.bankSms.update(sms.id, { status: 'ignored' }, now);
        result.skipped.push({ ...sms, status: 'ignored' });
        continue;
      }
      const wallet = await this.activeWallet(pool, choice.walletId);
      const entry = wallet ? await this.tryAssign(sms, wallet, now, choice.by === 'user') : null;
      if (entry) result.added.push(entry);
    }
  }

  /**
   * `assignSaved`, but a UPI reference already on an entry leaves the SMS in To review, and a signal
   * you assigned or ignored since the scan read it is left as you set it.
   */
  private async tryAssign(sms: BankSms, wallet: Wallet, now: string, learn: boolean): Promise<Entry | null> {
    try {
      return await this.assignSaved(sms, wallet, now, learn);
    } catch (error) {
      if (error instanceof DuplicateUpiRefError || error instanceof SignalNotUnassignedError) return null;
      throw error;
    }
  }

  /**
   * Writes the confirmed debit for a saved SMS and marks it assigned (one transaction). With `learn`,
   * also remembers the payee UPI ID for `wallet`. Memory is a hint: its write failing keeps the entry.
   */
  private async assignSaved(sms: BankSms, wallet: Wallet, now: string, learn: boolean): Promise<Entry> {
    const periodKey = periodKeyOf(sms.receivedAt);
    const { overspend } = await this.writes.checkSpend(wallet, sms.amount, periodKey);
    // A signal from the other source for the same payment raises verification (duplicate rule).
    const pair = sms.pairedId ? await this.repos.bankSms.get(sms.pairedId) : null;
    const verification = strongerVerification(pair ? signalVerification(pair.source) : null, signalVerification(sms.source));
    const payeeUpiId = sms.payeeUpiId ?? pair?.payeeUpiId ?? null;
    const payeeName = sms.payeeName ?? pair?.payeeName ?? null;
    const entry = await this.writes.assignSignal(sms.id, {
      walletId: wallet.id,
      status: 'confirmed',
      amount: sms.amount,
      periodKey,
      occurredAt: sms.receivedAt,
      resolvedAt: now,
      source: sms.source,
      verification,
      merchantUpiId: payeeUpiId,
      merchantName: payeeName,
      upiRef: sms.upiRef ?? pair?.upiRef ?? null,
      smsId: sms.id,
      overspend,
    });
    if (learn) await this.learn(payeeUpiId, payeeName, wallet.id, now);
    return entry;
  }

  /** Story 33: by payee UPI ID, else by normalised payee name. A hint: a failed write keeps the entry. */
  private async learn(payeeUpiId: string | null, payeeName: string | null, walletId: string, now: string): Promise<void> {
    const { merchants } = this.repos;
    if (payeeUpiId) {
      await merchants.upsert({ upiId: payeeUpiId, walletId, lastName: payeeName ?? payeeUpiId }, now).catch(() => undefined);
      return;
    }
    const nameKey = payeeNameKey(payeeName);
    if (nameKey && payeeName) await merchants.upsertName({ nameKey, walletId, lastName: payeeName }, now).catch(() => undefined);
  }

  /**
   * Saves each new signal, oldest first, through the steps of the scan pipeline: the same payment as
   * a signal from the other source (duplicate rule), a pending bapp payment, a confirmed bapp
   * payment to raise, an expense added by hand, then the outside-payment steps. Returns the
   * payments still pending.
   */
  private async handleSignals(signals: Signal[], pending: Entry[], now: string, result: ScanResult, pool: ChoicePool): Promise<Entry[]> {
    const { bankSms } = this.repos;
    if (signals.length === 0) return pending;

    // One lookup for the whole read: signals saved before, by id or by UPI reference (SPEC.md section 12).
    const seen = await bankSms.listSeen(
      signals.map((s) => s.id),
      signals.flatMap((s) => (s.upiRef === null ? [] : [s.upiRef])),
    );
    const seenIds = new Set(seen.map((s) => s.id));
    // A reference repeats within a source only for the same message. Across sources it pairs instead.
    const refKey = (source: SignalSource, ref: string) => `${source}:${ref}`;
    const usedRefs = new Set(seen.flatMap((s) => (s.upiRef === null ? [] : [refKey(s.source, s.upiRef)])));
    const fresh: Signal[] = [];
    for (const signal of [...signals].sort(byArrival)) {
      const ref = signal.upiRef === null ? null : refKey(signal.source, signal.upiRef);
      if (seenIds.has(signal.id) || (ref !== null && usedRefs.has(ref))) {
        result.duplicates += 1;
        continue;
      }
      seenIds.add(signal.id);
      if (ref !== null) usedRefs.add(ref);
      fresh.push(signal);
    }
    if (fresh.length === 0) return pending;

    // Signals a fresh one may pair with: saved within 10 minutes, or with an equal reference.
    const first = fresh[0].receivedAt;
    const last = fresh[fresh.length - 1].receivedAt;
    const nearby = await bankSms.listReceivedBetween(shift(first, -SAME_PAYMENT_MS), shift(last, SAME_PAYMENT_MS));
    const handled = new Map<string, BankSms>([...seen, ...nearby].map((s) => [s.id, s]));
    // Payments this read confirms: an outside signal near any other pending one is not added by memory or brand.
    const claimed = new Set(matchSmsToHolds(fresh, { pending, autoConfirmed: [] }, new Set()).flatMap((o) => (o.kind === 'confirm' ? [o.entryId] : [])));
    const state: MatchState = {
      pending: [...pending],
      near: await this.confirmedNear(first, last),
      unclaimed: pending.filter((e) => !claimed.has(e.id)),
    };

    for (const signal of fresh) {
      const saved = await this.handleSignal(signal, handled, state, now, result, pool);
      if (saved) handled.set(saved.id, saved);
    }
    return state.pending;
  }

  /** One fresh signal. Returns the row as saved, or null when it was a duplicate. */
  private async handleSignal(signal: Signal, handled: Map<string, BankSms>, state: MatchState, now: string, result: ScanResult, pool: ChoicePool): Promise<BankSms | null> {
    const row: BankSms = { ...signal, status: 'unassigned', entryId: null, pairedId: null };
    const key = toKey(row);
    const partner = pairFor(key, [...handled.values()].map((s) => ({ ...toKey(s), paired: s.pairedId !== null, row: s })));
    if (partner) return this.attachToPartner(row, partner.row, handled, state, now, result, pool);

    const verification = signalVerification(signal.source);
    // One signal per source and entry: an entry it already raised or attached to is not raised again by the same source.
    const hold = state.pending.find((e) => e.kind === 'debit' && e.status === 'pending' && fitsPayment(signal, e));
    const late = hold ? undefined : state.near.find((e) => upgradableBy(e, verification, signal.upiRef) && fitsPayment(signal, e));
    const manual = hold || late ? undefined : state.near.find((e) => attachesToManual(key, e));
    const entry = hold ?? late ?? manual;
    if (!entry) return this.placeOutside(row, now, pool, result, state.unclaimed);

    const patch: AttachPatch = hold
      ? { status: 'confirmed', verification, upiRef: signal.upiRef, smsId: signal.id, resolvedAt: now }
      : {
          verification: strongerVerification(entry.verification, verification),
          upiRef: entry.upiRef ?? signal.upiRef,
          merchantUpiId: entry.merchantUpiId ?? signal.payeeUpiId,
          smsId: entry.smsId ?? signal.id,
        };
    const saved: BankSms = { ...row, status: 'matched', entryId: entry.id };
    const write = await this.writes.matchSignal(saved, patch, entry.status);
    if (write === 'changed') {
      // You changed it while the scan read signals. Cancelled or refunded, it is not this signal's
      // payment any more. Marked as paid, the signal may still raise it (SPEC.md section 12).
      forget(state, entry.id);
      const current = await this.repos.entries.get(entry.id);
      if (current?.status === 'confirmed') trackNear(state, current);
      return this.handleSignal(signal, handled, state, now, result, pool);
    }
    // A bapp payment or an expense you added wins over a card choice for the same signal; the choice is used up.
    this.take(pool, row);
    if (write === 'seen') {
      result.duplicates += 1;
      return null;
    }
    const updated = { ...entry, ...patch };
    trackNear(state, updated);
    if (hold) {
      state.pending = state.pending.filter((e) => e.id !== entry.id);
      result.confirmed.push(updated);
    } else if (late) {
      result.upgraded.push(updated);
    } else {
      result.attached.push(updated);
    }
    return saved;
  }

  /**
   * Duplicate rule: `row` is the same payment as `partner`, a signal from the other source. It is
   * saved `matched` and linked to the partner, fills the partner's missing reference and UPI ID,
   * and raises the verification of the partner's entry. A partner still in To review is placed
   * now: by this signal's card choice, or by memory or brand with the merged details.
   */
  private async attachToPartner(
    row: BankSms,
    partner: BankSms,
    handled: Map<string, BankSms>,
    state: MatchState,
    now: string,
    result: ScanResult,
    pool: ChoicePool,
  ): Promise<BankSms | null> {
    const partnerPatch: BankSmsPatch = {};
    if (partner.upiRef === null && row.upiRef !== null) partnerPatch.upiRef = row.upiRef;
    if (partner.payeeUpiId === null && row.payeeUpiId !== null) partnerPatch.payeeUpiId = row.payeeUpiId;
    if (partner.payeeName === null && row.payeeName !== null) partnerPatch.payeeName = row.payeeName;
    const paired: BankSms = { ...row, status: 'matched', entryId: partner.entryId, pairedId: partner.id };
    // Only a partner still in To review needs a choice. The card opened for the partner, so its own
    // choice comes first. A placed partner takes none, so the next payment's choice stays free.
    const choice = partner.status === 'unassigned' ? (this.take(pool, partner) ?? this.take(pool, row)) : null;

    const entry = partner.entryId ? await this.repos.entries.get(partner.entryId) : null;
    const entryPatch: AttachPatch | null =
      entry && entry.status === 'confirmed'
        ? {
            verification: strongerVerification(entry.verification, signalVerification(row.source)),
            upiRef: entry.upiRef ?? row.upiRef,
            merchantUpiId: entry.merchantUpiId ?? row.payeeUpiId,
            smsId: entry.smsId ?? row.id,
          }
        : null;
    if ((await this.writes.pairSignal(paired, partnerPatch, entryPatch)) === 'seen') {
      result.duplicates += 1;
      return null;
    }
    const merged: BankSms = { ...partner, ...partnerPatch, pairedId: row.id };
    handled.set(partner.id, merged);
    if (entry && entryPatch) {
      trackNear(state, { ...entry, ...entryPatch });
      result.attached.push({ ...entry, ...entryPatch });
    }
    if (partner.status !== 'unassigned') return paired;

    if (choice && choice.walletId === null) {
      await this.repos.bankSms.update(partner.id, { status: 'ignored' }, now);
      handled.set(partner.id, { ...merged, status: 'ignored' });
      result.skipped.push({ ...merged, status: 'ignored' });
      return paired;
    }
    const added = await this.placeSaved(merged, choice, now, pool, state.unclaimed);
    if (added) {
      handled.set(partner.id, { ...merged, status: 'assigned', entryId: added.id });
      result.added.push(added);
    }
    return paired;
  }

  /**
   * Confirmed debits a signal between `first` and `last` may raise or attach to, oldest first
   * (SPEC.md section 12, late SMS): bapp payments auto-confirmed, marked paid or confirmed by a
   * notification, and expenses added by hand.
   */
  private async confirmedNear(first: string, last: string): Promise<Entry[]> {
    const from = shift(first, -MATCH_AFTER_MS);
    const to = shift(last, MATCH_BEFORE_MS);
    const found: Entry[] = [];
    let cursor: string | null = null;
    do {
      const page = await this.repos.entries.list({ direction: 'out', from, to, limit: ENTRY_PAGE_SIZE, cursor });
      found.push(...page.items.filter((e) => e.kind === 'debit' && e.status === 'confirmed' && e.verification !== 'sms'));
      cursor = page.nextCursor;
    } while (cursor !== null);
    return found.sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : 1));
  }

  private emit(result: ScanResult): void {
    const changed = [...result.confirmed, ...result.upgraded, ...result.autoConfirmed, ...result.added, ...result.attached];
    if (changed.length > 0) {
      this.deps.events.emit({ type: 'entries-changed', walletIds: [...new Set(changed.map((e) => e.walletId))] });
    }
    for (const entry of result.confirmed) this.deps.events.emit({ type: 'payment-confirmed', entry });
    // Adds and skips may come from SMS that were waiting in To review.
    if (result.unassigned.length > 0 || result.added.length > 0 || result.skipped.length > 0) this.deps.events.emit({ type: 'review-changed' });
  }
}

const byOccurred = (a: Entry, b: Entry) => (a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Drops an entry whose status changed under the scan, so no signal in this scan matches it. */
function forget(state: MatchState, entryId: string): void {
  state.pending = state.pending.filter((e) => e.id !== entryId);
  state.near = state.near.filter((e) => e.id !== entryId);
  state.unclaimed = state.unclaimed.filter((e) => e.id !== entryId);
}

/** Puts the entry as it is now into `near`, oldest first, replacing its earlier copy. */
function trackNear(state: MatchState, entry: Entry): void {
  state.near = [...state.near.filter((e) => e.id !== entry.id), entry].sort(byOccurred);
}

/** Debit SMS from the inbox, parsed. Other messages are dropped here and never stored. */
function smsSignals(inbox: InboxSms[]): Signal[] {
  return inbox.flatMap((message) => {
    const parsed = parseBankSms(message.sender, message.body, message.receivedAt);
    return parsed ? [{ ...parsed, id: message.id, receivedAt: message.receivedAt, sender: message.sender.trim(), source: 'sms' as const, app: null }] : [];
  });
}

/** Notifications the listener already parsed. The sender is the app's name, for To review. */
function notificationSignals(list: NotificationSignal[]): Signal[] {
  return list.map((n) => ({
    id: n.id,
    receivedAt: n.postedAt,
    amount: n.amount,
    payeeUpiId: n.payeeUpiId,
    payeeName: n.payeeName,
    upiRef: n.upiRef,
    sender: UPI_APP_NAMES[n.app],
    source: 'notification' as const,
    app: n.app,
  }));
}

/** A 12-digit reference for a simulated SMS, stable for a given id. Dev panel only. */
function sampleRef(seed: string): string {
  let hash = 2166136261;
  let ref = '6';
  while (ref.length < 12) {
    for (const ch of seed + ref) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
    ref += String(hash % 10);
  }
  return ref;
}

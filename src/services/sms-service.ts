import { formatINR } from '@/lib/money';
import { periodKeyOf } from '@/lib/period';
import { DuplicateUpiRefError, type EntryPatch } from '@/repositories/entries';
import type { PermissionState } from '@/types/device';
import { ENTRY_PAGE_SIZE, type Entry } from '@/types/ledger';
import type { BankSms, InboxSms } from '@/types/payments';

import { isOverspend, walletBalance } from './balance';
import type { Repositories, ServiceDeps } from './index';
import { dueForAutoConfirm, MATCH_AFTER_MS, MATCH_BEFORE_MS, matchSmsToHolds, type SmsDebit } from './sms-match';
import { parseBankSms } from './sms-parse';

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
};

const shift = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

/**
 * SMS scan and match, 30-minute auto-confirm, To review assign and ignore, and the web simulator.
 * SPEC.md section 5, F3, section 12.
 */
export class SmsService {
  /** Scans run one at a time, so a foreground scan and a poll never confirm the same payment twice. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}

  /**
   * SPEC.md section 5, when it runs. Reads new SMS (unless SMS is off or not permitted), matches
   * them to pending payments, saves the rest for review, then auto-confirms payments older than
   * 30 minutes. Emits `entries-changed`, one `payment-confirmed` per SMS match, and `review-changed`.
   */
  scanAndMatch(): Promise<ScanResult> {
    return this.serial(() => this.scan(false));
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

  /** Creates a confirmed debit with `verification: 'sms'` in `walletId` and marks the SMS assigned. */
  async assign(smsId: string, walletId: string): Promise<Entry> {
    const sms = await this.unassigned(smsId);
    const wallet = await this.repos.wallets.get(walletId);
    if (!wallet || wallet.archivedAt !== null) throw new WalletUnavailableError(walletId);

    const now = this.deps.clock.now();
    const periodKey = periodKeyOf(sms.receivedAt);
    const { available } = walletBalance(await this.repos.entries.totals({ walletId }), walletId, periodKey);
    const entry: Entry = {
      id: this.deps.ids.next(),
      walletId,
      kind: 'debit',
      status: 'confirmed',
      amount: sms.amount,
      periodKey,
      occurredAt: sms.receivedAt,
      resolvedAt: now,
      source: 'sms',
      verification: 'sms',
      merchantUpiId: sms.payeeUpiId,
      merchantName: sms.payeeName,
      merchantMcc: null,
      upiRef: sms.upiRef,
      smsId: sms.id,
      note: null,
      overspend: isOverspend(wallet, available, sms.amount),
    };
    await this.repos.bankSms.assign(smsId, entry, now);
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
    return this.serial(() => this.scan(true));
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

  private async scan(force: boolean): Promise<ScanResult> {
    const { entries, smsInbox } = this.repos;
    const now = this.deps.clock.now();
    const result: ScanResult = { read: false, confirmed: [], upgraded: [], unassigned: [], autoConfirmed: [], duplicates: 0 };

    let pending = await entries.listPending();
    const from = force || (await this.shouldRead()) ? await this.readFrom() : null;
    if (from !== null || force) {
      const inbox = await smsInbox.readSince(from ?? '');
      result.read = true;
      pending = await this.matchInbox(inbox, pending, now, result);
      await this.deps.settings.set('lastSmsScanAt', now);
    }

    for (const hold of dueForAutoConfirm(pending, now)) {
      const patch: EntryPatch = { status: 'confirmed', verification: 'auto', resolvedAt: now };
      await entries.update(hold.id, patch, now);
      result.autoConfirmed.push({ ...hold, ...patch });
    }

    this.emit(result);
    return result;
  }

  /** Saves each new debit SMS as matched or unassigned. Returns the payments still pending. */
  private async matchInbox(inbox: InboxSms[], pending: Entry[], now: string, result: ScanResult): Promise<Entry[]> {
    const { bankSms } = this.repos;
    const debits = inbox.flatMap((message) => {
      const parsed = parseBankSms(message.sender, message.body, message.receivedAt);
      return parsed ? [{ ...parsed, id: message.id, receivedAt: message.receivedAt, sender: message.sender.trim() }] : [];
    });
    if (debits.length === 0) return pending;

    // One lookup for the whole read: SMS saved before, by id or by UPI reference (SPEC.md section 12).
    const seen = await bankSms.listSeen(
      debits.map((s) => s.id),
      debits.flatMap((s) => (s.upiRef === null ? [] : [s.upiRef])),
    );
    const seenIds = new Set(seen.map((s) => s.id));
    const usedRefs = new Set(seen.flatMap((s) => (s.upiRef === null ? [] : [s.upiRef])));
    const fresh: (SmsDebit & { sender: string })[] = debits.filter((s) => !seenIds.has(s.id));
    result.duplicates += debits.length - fresh.length;
    if (fresh.length === 0) return pending;

    const autoConfirmed = await this.autoConfirmedNear(fresh);
    const byId = new Map([...pending, ...autoConfirmed].map((e) => [e.id, e]));
    const smsById = new Map(fresh.map((s) => [s.id, s]));
    const confirmedIds = new Set<string>();

    for (const outcome of matchSmsToHolds(fresh, { pending, autoConfirmed }, usedRefs)) {
      const sms = smsById.get(outcome.smsId)!;
      const row: BankSms = { ...sms, status: 'unassigned', entryId: null };
      if (outcome.kind === 'duplicate') {
        result.duplicates += 1;
      } else if (outcome.kind === 'unassigned') {
        if (await bankSms.insert(row, now)) result.unassigned.push(row);
        else result.duplicates += 1;
      } else {
        const entry = byId.get(outcome.entryId)!;
        const patch: EntryPatch =
          outcome.kind === 'confirm'
            ? { status: 'confirmed', verification: 'sms', upiRef: sms.upiRef, smsId: sms.id, resolvedAt: now }
            : { verification: 'sms', upiRef: sms.upiRef, smsId: sms.id };
        const saved = await this.saveMatch({ ...row, status: 'matched', entryId: entry.id }, patch, now);
        if (!saved) {
          result.duplicates += 1;
          continue;
        }
        if (outcome.kind === 'confirm') {
          confirmedIds.add(entry.id);
          result.confirmed.push({ ...entry, ...patch });
        } else {
          result.upgraded.push({ ...entry, ...patch });
        }
      }
    }
    return pending.filter((e) => !confirmedIds.has(e.id));
  }

  /** Rule 4 at write time: a UPI reference already on an entry means this SMS was seen before. */
  private async saveMatch(row: BankSms, patch: EntryPatch, now: string): Promise<boolean> {
    try {
      return await this.repos.bankSms.insertMatched(row, patch, now);
    } catch (error) {
      if (error instanceof DuplicateUpiRefError) return false;
      throw error;
    }
  }

  /**
   * Confirmed debits whose start time could fit one of `smsList` (SPEC.md section 12, late SMS):
   * auto-confirmed ones, and QR payments you marked as paid yourself.
   */
  private async autoConfirmedNear(smsList: SmsDebit[]): Promise<Entry[]> {
    const times = smsList.map((s) => s.receivedAt).sort();
    const from = shift(times[0], -MATCH_AFTER_MS);
    const to = shift(times[times.length - 1], MATCH_BEFORE_MS);
    const found: Entry[] = [];
    let cursor: string | null = null;
    do {
      const page = await this.repos.entries.list({ direction: 'out', from, to, limit: ENTRY_PAGE_SIZE, cursor });
      found.push(...page.items.filter((e) => e.kind === 'debit' && (e.verification === 'auto' || (e.verification === 'manual' && e.source === 'qr'))));
      cursor = page.nextCursor;
    } while (cursor !== null);
    return found;
  }

  private emit(result: ScanResult): void {
    const changed = [...result.confirmed, ...result.upgraded, ...result.autoConfirmed];
    if (changed.length > 0) {
      this.deps.events.emit({ type: 'entries-changed', walletIds: [...new Set(changed.map((e) => e.walletId))] });
    }
    for (const entry of result.confirmed) this.deps.events.emit({ type: 'payment-confirmed', entry });
    if (result.unassigned.length > 0) this.deps.events.emit({ type: 'review-changed' });
  }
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

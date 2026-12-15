import { EntryNotFoundError, EntryStatusChangedError, type EntriesRepository, type EntryPatch } from '@/repositories/entries';
import type { Entry, EntryStatus } from '@/types/ledger';
import type { PaymentSignal, PaymentSignalStatus } from '@/types/payments';

import { SignalNotUnassignedError, type AttachPatch, type PaymentSignalPatch, type PaymentSignalsRepository, type PairEntry } from './index';
import { assertJoins } from './links';

const newestFirst = (a: PaymentSignal, b: PaymentSignal) => {
  const ka = `${a.receivedAt}|${a.id}`;
  const kb = `${b.receivedAt}|${b.id}`;
  return ka < kb ? 1 : ka > kb ? -1 : 0;
};

/**
 * In-memory payment signals for unit tests. Writes entries through the given entries repository,
 * entry first, so a failed entry write leaves no signal row. Like SQLite, every write that sets
 * `entryId` first checks the entry is live.
 */
export class MemoryPaymentSignalsRepository implements PaymentSignalsRepository {
  private readonly rows = new Map<string, PaymentSignal>();

  constructor(private readonly entries: EntriesRepository) {}

  async get(id: string): Promise<PaymentSignal | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async insert(sms: PaymentSignal, _now: string): Promise<boolean> {
    if (this.taken(sms.id)) return false;
    await this.assertEntryLive(sms.entryId);
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  async insertMatched(sms: PaymentSignal, entryPatch: AttachPatch, expected: EntryStatus, now: string): Promise<boolean> {
    if (this.taken(sms.id)) return false;
    if (sms.entryId === null) throw new Error(`Matched SMS ${sms.id} needs an entry id`);
    await this.patchEntry(sms.entryId, entryPatch, now, expected);
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  async pair(sms: PaymentSignal, partnerPatch: PaymentSignalPatch, entry: PairEntry | null, now: string): Promise<boolean> {
    if (this.taken(sms.id)) return false;
    if (sms.pairedId === null) throw new Error(`Paired signal ${sms.id} needs a partner id`);
    const partner = this.rows.get(sms.pairedId);
    if (!partner) throw new Error(`Signal ${sms.pairedId} not found`);
    assertJoins(sms, this.linked([partner.id]));
    await this.assertEntryLive(sms.entryId);
    await this.assertEntryLive(partnerPatch.entryId);
    if (sms.entryId !== null && entry !== null) await this.patchEntry(sms.entryId, entry.patch, now, entry.expected);
    this.rows.set(partner.id, { ...partner, ...partnerPatch, pairedId: partner.pairedId ?? sms.id });
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  /** A saved row that is not `held`. A held row is replaced by the next write for its id. */
  private taken(id: string): boolean {
    const row = this.rows.get(id);
    return row !== undefined && row.status !== 'held';
  }

  /**
   * Through the entries repository's guarded write, only while the entry's status is `expected`.
   * The memory entries repository spreads the patch, so `merchantUpiId` lands too.
   */
  private async patchEntry(entryId: string, patch: AttachPatch, now: string, expected: EntryStatus): Promise<void> {
    await this.assertEntryLive(entryId);
    if (!(await this.entries.updateIf(entryId, expected, patch as EntryPatch, now))) throw new EntryStatusChangedError(entryId, expected);
  }

  /** Throws `EntryNotFoundError` when `entryId` names no live entry. Null or absent links nothing. */
  private async assertEntryLive(entryId: string | null | undefined): Promise<void> {
    if (entryId && !(await this.entries.get(entryId))) throw new EntryNotFoundError(entryId);
  }

  async assign(smsId: string, entry: Entry, now: string): Promise<void> {
    const row = this.rows.get(smsId);
    if (!row) throw new Error(`Signal ${smsId} not found`);
    if (row.status !== 'unassigned') throw new SignalNotUnassignedError(smsId, row.status);
    await this.entries.insert(entry, now);
    this.rows.set(smsId, { ...row, status: 'assigned', entryId: entry.id });
    for (const linked of this.linked([smsId])) if (linked.entryId === null) this.rows.set(linked.id, { ...linked, entryId: entry.id });
  }

  async listLinked(ids: string[]): Promise<PaymentSignal[]> {
    return this.linked(ids)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((s) => ({ ...s }));
  }

  /** The rows in `ids` and every row linked to them through `pairedId`, either way. */
  private linked(ids: string[]): PaymentSignal[] {
    const found = new Map<string, PaymentSignal>();
    let frontier = new Set(ids);
    while (frontier.size > 0) {
      const next = new Set<string>();
      for (const row of this.rows.values()) {
        if (found.has(row.id) || !(frontier.has(row.id) || (row.pairedId !== null && frontier.has(row.pairedId)))) continue;
        found.set(row.id, row);
        next.add(row.id);
        if (row.pairedId !== null) next.add(row.pairedId);
      }
      frontier = next;
    }
    return [...found.values()];
  }

  async update(id: string, patch: PaymentSignalPatch, _now: string): Promise<void> {
    const row = this.rows.get(id);
    if (!row) throw new Error(`Signal ${id} not found`);
    await this.assertEntryLive(patch.entryId);
    this.rows.set(id, { ...row, ...patch });
  }

  async listSeen(ids: string[], upiRefs: string[]): Promise<PaymentSignal[]> {
    const idSet = new Set(ids);
    const refSet = new Set(upiRefs);
    return [...this.rows.values()]
      .filter((s) => idSet.has(s.id) || (s.upiRef !== null && refSet.has(s.upiRef)))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((s) => ({ ...s }));
  }

  async listReceivedBetween(from: string, to: string): Promise<PaymentSignal[]> {
    return [...this.rows.values()]
      .filter((s) => s.receivedAt >= from && s.receivedAt <= to)
      .sort((a, b) => -newestFirst(a, b))
      .map((s) => ({ ...s }));
  }

  async listByStatus(status: PaymentSignalStatus): Promise<PaymentSignal[]> {
    return [...this.rows.values()]
      .filter((s) => s.status === status)
      .sort(newestFirst)
      .map((s) => ({ ...s }));
  }
}

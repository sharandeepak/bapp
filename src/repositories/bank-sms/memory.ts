import { EntryStatusChangedError, type EntriesRepository, type EntryPatch } from '@/repositories/entries';
import type { Entry, EntryStatus } from '@/types/ledger';
import type { BankSms, BankSmsStatus } from '@/types/payments';

import { SignalNotUnassignedError, type AttachPatch, type BankSmsPatch, type BankSmsRepository } from './index';

const newestFirst = (a: BankSms, b: BankSms) => {
  const ka = `${a.receivedAt}|${a.id}`;
  const kb = `${b.receivedAt}|${b.id}`;
  return ka < kb ? 1 : ka > kb ? -1 : 0;
};

/**
 * In-memory bank SMS for unit tests and until the SQLite version lands. Writes entries through the
 * given entries repository, entry first, so a failed entry write leaves no SMS row.
 */
export class MemoryBankSmsRepository implements BankSmsRepository {
  private readonly rows = new Map<string, BankSms>();

  constructor(private readonly entries: EntriesRepository) {}

  async get(id: string): Promise<BankSms | null> {
    const row = this.rows.get(id);
    return row ? { ...row } : null;
  }

  async insert(sms: BankSms, _now: string): Promise<boolean> {
    if (this.rows.has(sms.id)) return false;
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  async insertMatched(sms: BankSms, entryPatch: AttachPatch, expected: EntryStatus, now: string): Promise<boolean> {
    if (this.rows.has(sms.id)) return false;
    if (sms.entryId === null) throw new Error(`Matched SMS ${sms.id} needs an entry id`);
    await this.patchEntry(sms.entryId, entryPatch, now, expected);
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  async pair(sms: BankSms, partnerPatch: BankSmsPatch, entryPatch: AttachPatch | null, now: string): Promise<boolean> {
    if (this.rows.has(sms.id)) return false;
    if (sms.pairedId === null) throw new Error(`Paired signal ${sms.id} needs a partner id`);
    const partner = this.rows.get(sms.pairedId);
    if (!partner) throw new Error(`Signal ${sms.pairedId} not found`);
    if (partner.pairedId !== null) throw new Error(`Signal ${sms.pairedId} is already paired`);
    if (sms.entryId !== null && entryPatch !== null) await this.patchEntry(sms.entryId, entryPatch, now);
    this.rows.set(partner.id, { ...partner, ...partnerPatch, pairedId: sms.id });
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  /**
   * Through the entries repository's guarded write, with the status read now when the caller
   * expects none. The memory entries repository spreads the patch, so `merchantUpiId` lands too.
   */
  private async patchEntry(entryId: string, patch: AttachPatch, now: string, expected?: EntryStatus): Promise<void> {
    const current = await this.entries.get(entryId);
    if (!current) throw new Error(`Entry ${entryId} not found`);
    const status = expected ?? current.status;
    if (!(await this.entries.updateIf(entryId, status, patch as EntryPatch, now))) throw new EntryStatusChangedError(entryId, status);
  }

  async assign(smsId: string, entry: Entry, now: string): Promise<void> {
    const row = this.rows.get(smsId);
    if (!row) throw new Error(`Bank SMS ${smsId} not found`);
    if (row.status !== 'unassigned') throw new SignalNotUnassignedError(smsId, row.status);
    await this.entries.insert(entry, now);
    this.rows.set(smsId, { ...row, status: 'assigned', entryId: entry.id });
    const paired = row.pairedId === null ? undefined : this.rows.get(row.pairedId);
    if (paired && paired.entryId === null) this.rows.set(paired.id, { ...paired, entryId: entry.id });
  }

  async update(id: string, patch: BankSmsPatch, _now: string): Promise<void> {
    const row = this.rows.get(id);
    if (!row) throw new Error(`Bank SMS ${id} not found`);
    this.rows.set(id, { ...row, ...patch });
  }

  async listSeen(ids: string[], upiRefs: string[]): Promise<BankSms[]> {
    const idSet = new Set(ids);
    const refSet = new Set(upiRefs);
    return [...this.rows.values()]
      .filter((s) => idSet.has(s.id) || (s.upiRef !== null && refSet.has(s.upiRef)))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((s) => ({ ...s }));
  }

  async listReceivedBetween(from: string, to: string): Promise<BankSms[]> {
    return [...this.rows.values()]
      .filter((s) => s.receivedAt >= from && s.receivedAt <= to)
      .sort((a, b) => -newestFirst(a, b))
      .map((s) => ({ ...s }));
  }

  async listByStatus(status: BankSmsStatus): Promise<BankSms[]> {
    return [...this.rows.values()]
      .filter((s) => s.status === status)
      .sort(newestFirst)
      .map((s) => ({ ...s }));
  }
}

import type { EntriesRepository, EntryPatch } from '@/repositories/entries';
import type { Entry } from '@/types/ledger';
import type { BankSms, BankSmsStatus } from '@/types/payments';

import type { BankSmsPatch, BankSmsRepository } from './index';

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

  async insertMatched(sms: BankSms, entryPatch: EntryPatch, now: string): Promise<boolean> {
    if (this.rows.has(sms.id)) return false;
    if (sms.entryId === null) throw new Error(`Matched SMS ${sms.id} needs an entry id`);
    await this.entries.update(sms.entryId, entryPatch, now);
    this.rows.set(sms.id, { ...sms });
    return true;
  }

  async assign(smsId: string, entry: Entry, now: string): Promise<void> {
    const row = this.rows.get(smsId);
    if (!row) throw new Error(`Bank SMS ${smsId} not found`);
    await this.entries.insert(entry, now);
    this.rows.set(smsId, { ...row, status: 'assigned', entryId: entry.id });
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

  async listByStatus(status: BankSmsStatus): Promise<BankSms[]> {
    return [...this.rows.values()]
      .filter((s) => s.status === status)
      .sort(newestFirst)
      .map((s) => ({ ...s }));
  }
}

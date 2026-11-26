import { MemoryEntriesRepository } from '@/repositories/entries/memory';

import { describeBankSmsContract } from './contract';
import { MemoryBankSmsRepository } from './memory';

describeBankSmsContract('MemoryBankSmsRepository', async () => {
  const entries = new MemoryEntriesRepository();
  return { sms: new MemoryBankSmsRepository(entries), entries };
});

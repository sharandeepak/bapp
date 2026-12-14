import { MemoryEntriesRepository } from '@/repositories/entries/memory';

import { describePaymentSignalsContract } from './contract';
import { MemoryPaymentSignalsRepository } from './memory';

describePaymentSignalsContract('MemoryPaymentSignalsRepository', async () => {
  const entries = new MemoryEntriesRepository();
  return { sms: new MemoryPaymentSignalsRepository(entries), entries };
});

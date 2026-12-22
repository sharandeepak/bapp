import { MemoryEntriesRepository } from '@/repositories/entries/memory';

import { describeSubscriptionsContract } from './contract';
import { MemorySubscriptionsRepository } from './memory';

describeSubscriptionsContract('MemorySubscriptionsRepository', async () => {
  const entries = new MemoryEntriesRepository();
  return { repo: new MemorySubscriptionsRepository(entries), entries };
});

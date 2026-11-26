import { describeEntriesContract } from './contract';
import { MemoryEntriesRepository } from './memory';

describeEntriesContract('MemoryEntriesRepository', async () => new MemoryEntriesRepository());

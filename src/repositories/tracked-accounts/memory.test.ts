import { describeTrackedAccountsContract } from './contract';
import { MemoryTrackedAccountsRepository } from './memory';

describeTrackedAccountsContract('MemoryTrackedAccountsRepository', async () => new MemoryTrackedAccountsRepository());

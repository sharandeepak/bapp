import { describeWalletsContract } from './contract';
import { MemoryWalletsRepository } from './memory';

describeWalletsContract('MemoryWalletsRepository', async () => new MemoryWalletsRepository());

import { describeMerchantsContract } from './contract';
import { MemoryMerchantsRepository } from './memory';

describeMerchantsContract('MemoryMerchantsRepository', async () => new MemoryMerchantsRepository());

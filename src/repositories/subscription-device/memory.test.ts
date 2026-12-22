import { describeSubscriptionDeviceContract } from './contract';
import { MemorySubscriptionDeviceRepository } from './memory';

describeSubscriptionDeviceContract('MemorySubscriptionDeviceRepository', () => new MemorySubscriptionDeviceRepository());

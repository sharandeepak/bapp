/**
 * @jest-environment node
 */
import { createTestDb } from '../test-db';

import { describeSubscriptionDeviceContract } from './contract';
import { SqliteSubscriptionDeviceRepository } from './sqlite';

describeSubscriptionDeviceContract('SqliteSubscriptionDeviceRepository', () => new SqliteSubscriptionDeviceRepository(createTestDb()));

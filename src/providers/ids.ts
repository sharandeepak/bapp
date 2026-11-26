import { randomUUID } from 'expo-crypto';

import type { IdGenerator } from '@/services/ids';

/** UUID v4 keys made on the device. */
export const uuidIds: IdGenerator = { next: () => randomUUID() };

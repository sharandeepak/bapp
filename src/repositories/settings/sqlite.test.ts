/**
 * @jest-environment node
 */
import type { Settings } from '@/types/settings';

import { createTestDb } from '../test-db';

import { SqliteSettingsRepository } from './sqlite';

const T1 = '2026-12-01T04:30:00.000Z';
const T2 = '2026-12-02T04:30:00.000Z';

type Write = { [K in keyof Settings]: [K, Settings[K], string] }[keyof Settings];

// SPEC.md section 3: settings table, JSON values, one row per key.
describe('SqliteSettingsRepository', () => {
  it.each<{ case: string; writes: Write[]; key: keyof Settings; value: unknown; row: object | null }>([
    { case: 'missing key reads as null', writes: [], key: 'theme', value: null, row: null },
    { case: 'string round-trips', writes: [['theme', 'dark', T1]], key: 'theme', value: 'dark', row: { value: '"dark"', updatedAt: T1 } },
    { case: 'false round-trips', writes: [['smsEnabled', false, T1]], key: 'smsEnabled', value: false, row: { value: 'false', updatedAt: T1 } },
    { case: 'list round-trips', writes: [['upiApps', ['gpay', 'phonepe'], T1]], key: 'upiApps', value: ['gpay', 'phonepe'], row: { value: '["gpay","phonepe"]', updatedAt: T1 } },
    { case: 'stored null reads as null', writes: [['onboardedAt', null, T1]], key: 'onboardedAt', value: null, row: { value: 'null', updatedAt: T1 } },
    { case: 'second write overwrites and bumps updated_at', writes: [['theme', 'dark', T1], ['theme', 'light', T2]], key: 'theme', value: 'light', row: { value: '"light"', updatedAt: T2 } },
  ])('$case', async ({ writes, key, value, row }) => {
    const db = createTestDb();
    const repo = new SqliteSettingsRepository(db);
    for (const [k, v, at] of writes) await repo.set(k, v as never, at);

    await expect(repo.get(key)).resolves.toEqual(value);
    const rows = await db.query.settings.findMany({ where: (s, { eq }) => eq(s.key, key) });
    expect(rows).toEqual(row ? [{ key, ...row }] : []);
  });
});

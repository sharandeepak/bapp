import type { PermissionResponse } from 'expo-modules-core';

import type { PermissionState } from '@/types/device';

import { NativeSmsInboxRepository, READ_PAGE_SIZE, type NativeSms, type SmsInboxModule } from './native';

const T0 = Date.parse('2026-12-20T04:00:00.000Z');

/** `count` messages one second apart from `T0`, or all at `T0` when `sameMs`. */
function inbox(count: number, sameMs = false): NativeSms[] {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), sender: 'AX-HDFCBK', body: `sms ${i + 1}`, receivedAtMs: sameMs ? T0 : T0 + i * 1000 }));
}

/** Behaves like SmsInboxModule.kt: `date >= sinceMs`, oldest first, at most `limit`. */
function fakeModule(messages: NativeSms[], permission: Promise<PermissionResponse> = Promise.resolve(response('granted'))) {
  const calls: number[] = [];
  const module: SmsInboxModule = {
    getPermissionAsync: () => permission,
    requestPermissionAsync: () => permission,
    readSinceAsync: async (sinceMs, limit) => {
      calls.push(sinceMs);
      return messages.filter((m) => m.receivedAtMs >= sinceMs).slice(0, limit);
    },
  };
  return { module, calls };
}

function response(status: 'granted' | 'denied' | 'undetermined'): PermissionResponse {
  return { status, granted: status === 'granted', canAskAgain: true, expires: 'never' } as PermissionResponse;
}

// SPEC.md section 5: each scan reads every SMS since `lastSmsScanAt` minus the overlap, then moves
// `lastSmsScanAt` to now. A message the reader drops is never read again.
describe('NativeSmsInboxRepository.readSince', () => {
  it.each<{ case: string; messages: NativeSms[]; since: string; expectedCount: number; expectedCalls: number }>([
    { case: 'empty inbox', messages: [], since: '2026-12-20T04:00:00.000Z', expectedCount: 0, expectedCalls: 1 },
    { case: 'one message', messages: inbox(1), since: '2026-12-20T04:00:00.000Z', expectedCount: 1, expectedCalls: 1 },
    { case: 'one short of a page', messages: inbox(READ_PAGE_SIZE - 1), since: '2026-12-20T04:00:00.000Z', expectedCount: READ_PAGE_SIZE - 1, expectedCalls: 1 },
    { case: 'exactly one page reads every message', messages: inbox(READ_PAGE_SIZE), since: '2026-12-20T04:00:00.000Z', expectedCount: READ_PAGE_SIZE, expectedCalls: 2 },
    { case: 'one past a page reads every message', messages: inbox(READ_PAGE_SIZE + 1), since: '2026-12-20T04:00:00.000Z', expectedCount: READ_PAGE_SIZE + 1, expectedCalls: 2 },
    { case: 'long gap of three pages reads every message', messages: inbox(3 * READ_PAGE_SIZE + 7), since: '2026-12-20T04:00:00.000Z', expectedCount: 3 * READ_PAGE_SIZE + 7, expectedCalls: 4 },
    { case: 'messages before the start are skipped', messages: inbox(10), since: '2026-12-20T04:00:05.000Z', expectedCount: 5, expectedCalls: 1 },
    { case: 'no start time reads from the beginning', messages: inbox(3), since: '', expectedCount: 3, expectedCalls: 1 },
    { case: 'a full page sharing one millisecond stops instead of looping', messages: inbox(READ_PAGE_SIZE + 3, true), since: '2026-12-20T04:00:00.000Z', expectedCount: READ_PAGE_SIZE, expectedCalls: 2 },
  ])('$case', async ({ messages, since, expectedCount, expectedCalls }) => {
    const { module, calls } = fakeModule(messages);
    const read = await new NativeSmsInboxRepository(module).readSince(since);
    expect(read).toHaveLength(expectedCount);
    expect(new Set(read.map((m) => m.id)).size).toBe(expectedCount);
    expect(calls).toHaveLength(expectedCalls);
  });

  it('maps native rows to inbox messages, oldest first', async () => {
    const { module } = fakeModule(inbox(2));
    await expect(new NativeSmsInboxRepository(module).readSince('2026-12-20T04:00:00.000Z')).resolves.toEqual([
      { id: '1', sender: 'AX-HDFCBK', body: 'sms 1', receivedAt: '2026-12-20T04:00:00.000Z' },
      { id: '2', sender: 'AX-HDFCBK', body: 'sms 2', receivedAt: '2026-12-20T04:00:01.000Z' },
    ]);
  });

  it('a native read error is thrown, not swallowed', async () => {
    const { module } = fakeModule([]);
    module.readSinceAsync = () => Promise.reject(new Error('READ_SMS permission is not granted'));
    await expect(new NativeSmsInboxRepository(module).readSince('')).rejects.toThrow('READ_SMS permission is not granted');
  });
});

// SPEC.md section 10: READ_SMS permission states.
describe('NativeSmsInboxRepository.permission', () => {
  it.each<{ case: string; native: Promise<PermissionResponse>; expected: PermissionState }>([
    { case: 'granted', native: Promise.resolve(response('granted')), expected: 'granted' },
    { case: 'denied', native: Promise.resolve(response('denied')), expected: 'denied' },
    { case: 'not asked yet', native: Promise.resolve(response('undetermined')), expected: 'undetermined' },
    { case: 'no permissions module', native: Promise.reject(new Error('E_NO_PERMISSIONS')), expected: 'unavailable' },
  ])('$case', async ({ native, expected }) => {
    native.catch(() => undefined);
    const repo = new NativeSmsInboxRepository(fakeModule([], native).module);
    await expect(repo.permission()).resolves.toBe(expected);
    await expect(repo.requestPermission()).resolves.toBe(expected);
  });
});

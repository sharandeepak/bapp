import type { PermissionResponse } from 'expo-modules-core';

import type { PermissionState } from '@/types/device';

import type { CardAccess, CardChoice } from '@/types/payments';

import { NativeSmsInboxRepository, parseCardChoices, READ_PAGE_SIZE, type NativeCardChoice, type NativeSms, type SmsInboxModule } from './native';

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

const nativeChoice = (over: Partial<NativeCardChoice> = {}): NativeCardChoice => ({
  id: 'c1', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', receivedAtMs: T0, walletId: 'food', by: 'user', decidedAtMs: T0 + 5000, ...over,
});
const CHOICE: CardChoice = {
  id: 'c1', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', receivedAt: '2026-12-20T04:00:00.000Z', walletId: 'food', by: 'user', decidedAt: '2026-12-20T04:00:05.000Z',
};

// SPEC.md section 5, payments made outside bapp: choices saved by OutsideCardStore.kt.
describe('parseCardChoices', () => {
  it.each<{ case: string; json: string; expected: CardChoice[] }>([
    { case: 'empty list', json: '[]', expected: [] },
    { case: 'one choice, times converted to ISO', json: JSON.stringify([nativeChoice()]), expected: [CHOICE] },
    { case: 'Skip keeps a null wallet', json: JSON.stringify([nativeChoice({ walletId: null })]), expected: [{ ...CHOICE, walletId: null }] },
    { case: 'missing optional fields read as null', json: JSON.stringify([{ ...nativeChoice(), upiRef: undefined, payeeUpiId: undefined }]), expected: [{ ...CHOICE, upiRef: null, payeeUpiId: null }] },
    { case: 'auto choice', json: JSON.stringify([nativeChoice({ by: 'auto' })]), expected: [{ ...CHOICE, by: 'auto' }] },
    { case: 'not JSON', json: 'nope', expected: [] },
    { case: 'not a list', json: '{}', expected: [] },
    { case: 'zero amount is skipped', json: JSON.stringify([nativeChoice({ amount: 0 })]), expected: [] },
    { case: 'fractional paise is skipped', json: JSON.stringify([nativeChoice({ amount: 1.5 })]), expected: [] },
    { case: 'unknown by is skipped', json: JSON.stringify([{ ...nativeChoice(), by: 'maybe' }]), expected: [] },
    { case: 'missing id is skipped', json: JSON.stringify([{ ...nativeChoice(), id: '' }]), expected: [] },
    { case: 'bad time is skipped', json: JSON.stringify([nativeChoice({ receivedAtMs: 0 })]), expected: [] },
    { case: 'null row is skipped, good row kept', json: JSON.stringify([null, nativeChoice()]), expected: [CHOICE] },
  ])('$case', ({ json, expected }) => {
    expect(parseCardChoices(json)).toEqual(expected);
  });
});

function cardModule(access: string[], opts: { old?: boolean } = {}) {
  const calls: string[] = [];
  const steps = [...access];
  const { module } = fakeModule([]);
  if (!opts.old) {
    module.cardAccessAsync = async () => steps.length > 1 ? steps.shift()! : steps[0];
    module.requestReceiveSmsAsync = async () => { calls.push('request-sms'); return response('granted'); };
    module.openOverlaySettingsAsync = async () => { calls.push('open-overlay'); };
    module.publishCardStateAsync = async (json) => { calls.push(`publish ${json}`); };
    module.listCardChoicesAsync = async () => JSON.stringify([nativeChoice()]);
    module.removeCardChoicesAsync = async (ids) => { calls.push(`remove ${ids.join(',')}`); };
  }
  return { module, calls };
}

// SPEC.md section 10: the card needs RECEIVE_SMS, then "Display over other apps".
describe('NativeSmsInboxRepository card access', () => {
  it.each<{ case: string; access: string[]; old?: boolean; expected: CardAccess; calls: string[] }>([
    { case: 'ready asks nothing', access: ['ready'], expected: 'ready', calls: [] },
    { case: 'needs SMS: asks, then opens the overlay page', access: ['needs-sms', 'needs-overlay'], expected: 'needs-overlay', calls: ['request-sms', 'open-overlay'] },
    { case: 'needs SMS, then ready', access: ['needs-sms', 'ready'], expected: 'ready', calls: ['request-sms'] },
    { case: 'SMS refused: stops there', access: ['needs-sms', 'needs-sms'], expected: 'needs-sms', calls: ['request-sms'] },
    { case: 'needs overlay only', access: ['needs-overlay'], expected: 'needs-overlay', calls: ['open-overlay'] },
    { case: 'unknown native answer is unavailable', access: ['weird'], expected: 'unavailable', calls: [] },
    { case: 'build without the card is unavailable', access: [], old: true, expected: 'unavailable', calls: [] },
  ])('$case', async ({ access, old, expected, calls: expectedCalls }) => {
    const { module, calls } = cardModule(access, { old });
    await expect(new NativeSmsInboxRepository(module).requestCardAccess()).resolves.toBe(expected);
    expect(calls).toEqual(expectedCalls);
  });

  it('a native error is thrown, not read as unavailable', async () => {
    const { module } = cardModule(['ready']);
    module.cardAccessAsync = async () => {
      throw new Error('The react context has been lost');
    };
    const repo = new NativeSmsInboxRepository(module);
    await expect(repo.cardAccess()).rejects.toThrow('The react context has been lost');
    await expect(repo.requestCardAccess()).rejects.toThrow('The react context has been lost');
  });

  it('publishes state as JSON, lists and removes choices', async () => {
    const { module, calls } = cardModule(['ready']);
    const repo = new NativeSmsInboxRepository(module);
    await repo.publishCardState({ enabled: true, notificationsEnabled: false, askNewMerchants: true, theme: 'system', haptics: true, resetsAt: '2027-01-01T00:00:00.000Z', wallets: [], memory: {}, nameMemory: {}, brands: [], holds: [] });
    await expect(repo.listCardChoices()).resolves.toEqual([CHOICE]);
    await repo.removeCardChoices([]);
    await repo.removeCardChoices(['c1', 'c2']);
    expect(calls).toEqual(['publish {"enabled":true,"notificationsEnabled":false,"askNewMerchants":true,"theme":"system","haptics":true,"resetsAt":"2027-01-01T00:00:00.000Z","wallets":[],"memory":{},"nameMemory":{},"brands":[],"holds":[]}', 'remove c1,c2']);
  });

  it('a build without the card lists no choices and publishes nothing', async () => {
    const { module } = cardModule([], { old: true });
    const repo = new NativeSmsInboxRepository(module);
    await expect(repo.publishCardState({ enabled: true, notificationsEnabled: false, askNewMerchants: true, theme: 'system', haptics: true, resetsAt: '2027-01-01T00:00:00.000Z', wallets: [], memory: {}, nameMemory: {}, brands: [], holds: [] })).resolves.toBeUndefined();
    await expect(repo.listCardChoices()).resolves.toEqual([]);
  });
});

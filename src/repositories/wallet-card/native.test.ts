import type { PermissionResponse } from 'expo-modules-core';

import type { CardAccess, CardChoice, CardRequest, CardState } from '@/types/payments';

import { NativeWalletCardRepository, parseCardChoices, type NativeCardChoice, type WalletCardModule } from './native';

const T0 = Date.parse('2026-12-20T04:00:00.000Z');

const nativeChoice = (over: Partial<NativeCardChoice> = {}): NativeCardChoice => ({
  id: 'c1', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', receivedAtMs: T0, walletId: 'food', by: 'user', decidedAtMs: T0 + 5000, ...over,
});
const CHOICE: CardChoice = {
  id: 'c1', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', receivedAt: '2026-12-20T04:00:00.000Z', walletId: 'food', by: 'user', decidedAt: '2026-12-20T04:00:05.000Z',
};
const STATE: CardState = {
  enabled: true, notificationsEnabled: false, theme: 'system', resetsAt: '2027-01-01T00:00:00.000Z',
  wallets: [], shops: [], holds: [], accounts: { picked: false, list: [] }, smsBanks: {},
  rules: { samePaymentMs: 600000, holdBeforeMs: 1800000, holdAfterMs: 60000, brandPrefixMin: 5, companyWords: ['ltd'], appNames: { gpay: 'GPay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM' }, freshMs: 600000, emailFreshMs: 86400000, emailHoldBeforeMs: 7200000 },
};
const REQUEST: CardRequest = {
  signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAt: '2026-12-20T04:00:00.000Z', sourceLabel: null, bankId: 'hdfc', accountLast4: '4321',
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

function response(status: 'granted' | 'denied' | 'undetermined'): PermissionResponse {
  return { status, granted: status === 'granted', canAskAgain: true, expires: 'never' } as PermissionResponse;
}

/** Behaves like the card functions of SmsInboxModule.kt. `old`: a build made before the card existed. */
type ModuleOpts = { old?: boolean; beforeShow?: boolean; beforeQueue?: boolean; opens?: boolean; queued?: number };

function cardModule(access: string[], opts: ModuleOpts = {}) {
  const calls: string[] = [];
  const steps = [...access];
  const module: WalletCardModule = {};
  if (!opts.old) {
    module.cardAccessAsync = async () => (steps.length > 1 ? steps.shift()! : steps[0]);
    module.requestReceiveSmsAsync = async () => { calls.push('request-sms'); return response('granted'); };
    module.openOverlaySettingsAsync = async () => { calls.push('open-overlay'); };
    module.publishCardStateAsync = async (json) => { calls.push(`publish ${json}`); };
    module.listCardChoicesAsync = async () => JSON.stringify([nativeChoice()]);
    module.removeCardChoicesAsync = async (ids) => { calls.push(`remove ${ids.join(',')}`); };
    if (!opts.beforeShow) module.showCardAsync = async (json) => { calls.push(`show ${json}`); return opts.opens ?? true; };
    if (!opts.beforeShow && !opts.beforeQueue) module.showCardsAsync = async (json) => { calls.push(`queue ${json}`); return opts.queued ?? (JSON.parse(json) as unknown[]).length; };
  }
  return { module, calls };
}

// SPEC.md section 10: the card needs RECEIVE_SMS, then "Display over other apps".
describe('NativeWalletCardRepository.requestAccess', () => {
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
    await expect(new NativeWalletCardRepository(module).requestAccess()).resolves.toBe(expected);
    expect(calls).toEqual(expectedCalls);
  });

  it('a native error is thrown, not read as unavailable', async () => {
    const { module } = cardModule(['ready']);
    module.cardAccessAsync = async () => {
      throw new Error('The react context has been lost');
    };
    const repo = new NativeWalletCardRepository(module);
    await expect(repo.access()).rejects.toThrow('The react context has been lost');
    await expect(repo.requestAccess()).rejects.toThrow('The react context has been lost');
  });
});

describe('NativeWalletCardRepository state and choices', () => {
  it('publishes state as JSON, rules included, lists and removes choices', async () => {
    const { module, calls } = cardModule(['ready']);
    const repo = new NativeWalletCardRepository(module);
    await repo.publishState(STATE);
    await expect(repo.listChoices()).resolves.toEqual([CHOICE]);
    await repo.removeChoices([]);
    await repo.removeChoices(['c1', 'c2']);
    expect(calls).toEqual([`publish ${JSON.stringify(STATE)}`, 'remove c1,c2']);
    expect(JSON.parse(calls[0].slice('publish '.length)).rules).toEqual(STATE.rules);
  });

  it('a build without the card lists no choices and publishes nothing', async () => {
    const { module } = cardModule([], { old: true });
    const repo = new NativeWalletCardRepository(module);
    await expect(repo.publishState(STATE)).resolves.toBeUndefined();
    await expect(repo.listChoices()).resolves.toEqual([]);
  });
});

// .scratch/design-pass-1/spec.md, wallet card queue: a source the native side does not read itself
// (bank email) asks the card to queue its debits in one call, oldest first. The native card
// applies every card rule to each one.
const SENT = { signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAtMs: T0, sourceLabel: null, bankId: 'hdfc', accountLast4: '4321' };
const SECOND: CardRequest = { ...REQUEST, signalId: 's2', upiRef: '612345678902', signalAt: '2026-12-20T04:05:00.000Z' };
const SECOND_SENT = { ...SENT, signalId: 's2', upiRef: '612345678902', signalAtMs: T0 + 5 * 60_000 };

describe('NativeWalletCardRepository.show', () => {
  it.each<{ case: string; opts: ModuleOpts; requests: CardRequest[]; expected: number; queued: object[][]; shown: object[] }>([
    { case: 'sends one request with its time in epoch ms, and reports it queued', opts: {}, requests: [REQUEST], expected: 1, queued: [[SENT]], shown: [] },
    { case: 'sends two in one call, in the order given', opts: {}, requests: [REQUEST, SECOND], expected: 2, queued: [[SENT, SECOND_SENT]], shown: [] },
    { case: 'the card refused some (duplicate, pending payment, setting off)', opts: { queued: 1 }, requests: [REQUEST, SECOND], expected: 1, queued: [[SENT, SECOND_SENT]], shown: [] },
    {
      case: 'missing fields and a label pass through',
      opts: {}, requests: [{ ...REQUEST, source: 'notification', upiRef: null, payeeUpiId: null, payeeName: null, sourceLabel: 'GPay', bankId: null, accountLast4: null }], expected: 1,
      queued: [[{ ...SENT, source: 'notification', upiRef: null, payeeUpiId: null, payeeName: null, sourceLabel: 'GPay', bankId: null, accountLast4: null }]], shown: [],
    },
    { case: 'an empty list sends nothing', opts: {}, requests: [], expected: 0, queued: [], shown: [] },
    { case: 'a build before the queue asks one at a time, oldest first', opts: { beforeQueue: true }, requests: [REQUEST, SECOND], expected: 2, queued: [], shown: [SENT, SECOND_SENT] },
    { case: 'a build before the queue: refused ones count nothing', opts: { beforeQueue: true, opens: false }, requests: [REQUEST], expected: 0, queued: [], shown: [SENT] },
    { case: 'a build made before show existed opens nothing', opts: { beforeShow: true }, requests: [REQUEST], expected: 0, queued: [], shown: [] },
    { case: 'a build without the card opens nothing', opts: { old: true }, requests: [REQUEST], expected: 0, queued: [], shown: [] },
  ])('$case', async ({ opts, requests, expected, queued, shown }) => {
    const { module, calls } = cardModule(['ready'], opts);
    await expect(new NativeWalletCardRepository(module).show(requests)).resolves.toBe(expected);
    const sent = (prefix: string) => calls.filter((c) => c.startsWith(prefix)).map((c) => JSON.parse(c.slice(prefix.length)) as unknown);
    expect(sent('queue ')).toEqual(queued);
    expect(sent('show ')).toEqual(shown);
  });

  // .claude/rules/services.md: a failure throws with a clear message, never a silent 0.
  it.each<{ case: string; opts: ModuleOpts; signalAt: string }>([
    { case: 'a bad signal time throws', opts: {}, signalAt: 'not a time' },
    { case: 'an empty signal time throws', opts: {}, signalAt: '' },
    { case: 'the epoch itself throws (SmsInboxModule.kt needs a time after it)', opts: {}, signalAt: '1970-01-01T00:00:00.000Z' },
    { case: 'a bad signal time throws on a build without show too', opts: { beforeShow: true }, signalAt: 'not a time' },
  ])('$case, and sends nothing', async ({ opts, signalAt }) => {
    const { module, calls } = cardModule(['ready'], opts);
    await expect(new NativeWalletCardRepository(module).show([SECOND, { ...REQUEST, signalAt }])).rejects.toThrow('signal s1 has no valid time');
    expect(calls.filter((c) => c.startsWith('show ') || c.startsWith('queue '))).toEqual([]);
  });
});

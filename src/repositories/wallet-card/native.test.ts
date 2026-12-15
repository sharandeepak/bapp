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
  enabled: true, notificationsEnabled: false, askNewMerchants: true, theme: 'system', haptics: true, resetsAt: '2027-01-01T00:00:00.000Z',
  wallets: [], memory: {}, nameMemory: {}, brands: [], holds: [], accounts: { picked: false, list: [] }, smsBanks: {},
  rules: { samePaymentMs: 600000, holdBeforeMs: 1800000, holdAfterMs: 60000, brandPrefixMin: 5, appNames: { gpay: 'GPay', phonepe: 'PhonePe', paytm: 'Paytm', cred: 'CRED', bhim: 'BHIM' }, freshMs: 600000 },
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
function cardModule(access: string[], opts: { old?: boolean; beforeShow?: boolean; opens?: boolean } = {}) {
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

// .scratch/bank-email/spec.md, wallet card: a source the native side does not read itself (bank
// email) asks the card to open for one signal. The native card applies every card rule.
describe('NativeWalletCardRepository.show', () => {
  it.each<{ case: string; opts: { old?: boolean; beforeShow?: boolean; opens?: boolean }; request: CardRequest; expected: boolean; sent: object | null }>([
    {
      case: 'sends the signal with its time in epoch ms, and reports an open card',
      opts: {}, request: REQUEST, expected: true,
      sent: { signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAtMs: T0, sourceLabel: null, bankId: 'hdfc', accountLast4: '4321' },
    },
    {
      case: 'the card refused (duplicate, pending payment, setting off)',
      opts: { opens: false }, request: REQUEST, expected: false,
      sent: { signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAtMs: T0, sourceLabel: null, bankId: 'hdfc', accountLast4: '4321' },
    },
    {
      case: 'missing fields and a label pass through',
      opts: {}, request: { ...REQUEST, source: 'notification', upiRef: null, payeeUpiId: null, payeeName: null, sourceLabel: 'GPay', bankId: null, accountLast4: null }, expected: true,
      sent: { signalId: 's1', source: 'notification', amount: 20000, upiRef: null, payeeUpiId: null, payeeName: null, signalAtMs: T0, sourceLabel: 'GPay', bankId: null, accountLast4: null },
    },
    { case: 'a build made before show existed opens nothing', opts: { beforeShow: true }, request: REQUEST, expected: false, sent: null },
    { case: 'a build without the card opens nothing', opts: { old: true }, request: REQUEST, expected: false, sent: null },
  ])('$case', async ({ opts, request, expected, sent }) => {
    const { module, calls } = cardModule(['ready'], opts);
    await expect(new NativeWalletCardRepository(module).show(request)).resolves.toBe(expected);
    const shows = calls.filter((c) => c.startsWith('show ')).map((c) => JSON.parse(c.slice('show '.length)));
    expect(shows).toEqual(sent === null ? [] : [sent]);
  });

  // .claude/rules/services.md: a failure throws with a clear message, never a silent false.
  it.each<{ case: string; opts: { old?: boolean; beforeShow?: boolean }; signalAt: string }>([
    { case: 'a bad signal time throws', opts: {}, signalAt: 'not a time' },
    { case: 'an empty signal time throws', opts: {}, signalAt: '' },
    { case: 'the epoch itself throws (SmsInboxModule.kt needs a time after it)', opts: {}, signalAt: '1970-01-01T00:00:00.000Z' },
    { case: 'a bad signal time throws on a build without show too', opts: { beforeShow: true }, signalAt: 'not a time' },
  ])('$case, and sends nothing', async ({ opts, signalAt }) => {
    const { module, calls } = cardModule(['ready'], opts);
    await expect(new NativeWalletCardRepository(module).show({ ...REQUEST, signalAt })).rejects.toThrow('signal s1 has no valid time');
    expect(calls.filter((c) => c.startsWith('show '))).toEqual([]);
  });
});

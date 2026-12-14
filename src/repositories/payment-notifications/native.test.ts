import { NO_LISTENER_STATUS, type NotificationListenerStatus, type NotificationSample, type NotificationSignal } from '@/types/signals';
import type { PermissionState } from '@/types/device';

import { MemoryPaymentNotificationsRepository } from './memory';
import { configJson, NativePaymentNotificationsRepository, parseGmailRequest, parseSamples, parseSignals, parseStatus, type NativeSignal, type PaymentNotificationsModule } from './native';

const T0 = Date.parse('2026-12-20T04:30:00.000Z');
const ISO = new Date(T0).toISOString();

const row = (over: Partial<NativeSignal> = {}): NativeSignal => ({
  id: 'n-1', app: 'gpay', postedAtMs: T0, amount: 12000, payeeUpiId: null, payeeName: 'Sharma Tea Stall', upiRef: null, ...over,
});
const signal = (over: Partial<NotificationSignal> = {}): NotificationSignal => ({
  id: 'n-1', app: 'gpay', postedAt: ISO, amount: 12000, payeeUpiId: null, payeeName: 'Sharma Tea Stall', upiRef: null, ...over,
});

// .scratch/payment-signals/spec.md, reading notifications: the queue JSON from NotificationSignalStore.kt.
describe('parseSignals', () => {
  it.each<{ case: string; json: string; expected: NotificationSignal[] }>([
    { case: 'a row becomes a signal with an ISO time', json: JSON.stringify([row()]), expected: [signal()] },
    { case: 'every field kept', json: JSON.stringify([row({ payeeUpiId: 'tea@ybl', upiRef: '612345678901' })]), expected: [signal({ payeeUpiId: 'tea@ybl', upiRef: '612345678901' })] },
    { case: 'missing optional fields read as null', json: JSON.stringify([{ id: 'n-1', app: 'gpay', postedAtMs: T0, amount: 12000 }]), expected: [signal({ payeeName: null })] },
    { case: 'unknown app is skipped', json: JSON.stringify([row({ app: 'amazonpay' })]), expected: [] },
    { case: 'zero amount is skipped', json: JSON.stringify([row({ amount: 0 })]), expected: [] },
    { case: 'fractional paise is skipped', json: JSON.stringify([row({ amount: 12.5 })]), expected: [] },
    { case: 'missing id is skipped, the next row kept', json: JSON.stringify([row({ id: '' }), row({ id: 'n-2' })]), expected: [signal({ id: 'n-2' })] },
    { case: 'not JSON is empty', json: 'oops', expected: [] },
    { case: 'not a list is empty', json: '{}', expected: [] },
  ])('$case', ({ json, expected }) => {
    expect(parseSignals(json)).toEqual(expected);
  });
});

// Settings > Payment detection: listener state.
describe('parseStatus', () => {
  it.each<{ case: string; json: string; expected: NotificationListenerStatus }>([
    {
      case: 'connected with payments seen',
      json: JSON.stringify({ connected: true, connectedAtMs: T0, lastPaymentAtMs: T0, lastPaymentByApp: { gpay: T0, nope: T0 } }),
      expected: { connected: true, connectedAt: ISO, lastPaymentAt: ISO, lastPaymentByApp: { gpay: ISO } },
    },
    { case: 'never connected', json: JSON.stringify({ connected: false, connectedAtMs: 0 }), expected: NO_LISTENER_STATUS },
    { case: 'not JSON reads as never connected', json: '', expected: NO_LISTENER_STATUS },
  ])('$case', ({ json, expected }) => {
    expect(parseStatus(json)).toEqual(expected);
  });
});

// Story 28: masked samples.
describe('parseSamples', () => {
  it.each<{ case: string; json: string; expected: NotificationSample[] }>([
    {
      case: 'rows keep their order',
      json: JSON.stringify([{ app: 'phonepe', postedAtMs: T0, title: 'Paid', body: '₹### to X', parsed: true }, { app: 'gpay', postedAtMs: T0, title: 'Hi', body: '', parsed: false }]),
      expected: [{ app: 'phonepe', postedAt: ISO, title: 'Paid', body: '₹### to X', parsed: true }, { app: 'gpay', postedAt: ISO, title: 'Hi', body: '', parsed: false }],
    },
    { case: 'missing text is skipped', json: JSON.stringify([{ app: 'gpay', postedAtMs: T0, title: 'Paid' }]), expected: [] },
    { case: 'not JSON is empty', json: '[', expected: [] },
  ])('$case', ({ json, expected }) => {
    expect(parseSamples(json)).toEqual(expected);
  });
});

// The listener keeps only the selected apps' packages (story 20).
describe('configJson', () => {
  it.each<{ case: string; apps: ('gpay' | 'phonepe')[]; expected: object }>([
    { case: 'selected apps map to package names', apps: ['gpay', 'phonepe'], expected: { enabled: true, samples: false, packages: { 'com.google.android.apps.nbu.paisa.user': 'gpay', 'com.phonepe.app': 'phonepe' } } },
    { case: 'no apps, no packages', apps: [], expected: { enabled: true, samples: false, packages: {} } },
  ])('$case', ({ apps, expected }) => {
    expect(JSON.parse(configJson({ enabled: true, apps, samples: false }))).toEqual(expected);
  });
});

function fakeModule(over: Partial<PaymentNotificationsModule> = {}) {
  const calls: { since: number[]; config: string[] } = { since: [], config: [] };
  const module: PaymentNotificationsModule = {
    accessAsync: async () => 'granted',
    openAccessSettingsAsync: async () => undefined,
    statusAsync: async () => '{}',
    readSinceAsync: async (sinceMs) => {
      calls.since.push(sinceMs);
      return JSON.stringify([row()]);
    },
    configureAsync: async (json) => void calls.config.push(json),
    listSamplesAsync: async () => '[]',
    clearSamplesAsync: async () => undefined,
    ...over,
  };
  return { module, calls };
}

describe('NativePaymentNotificationsRepository', () => {
  it.each<{ case: string; access: () => Promise<string>; expected: PermissionState }>([
    { case: 'granted', access: async () => 'granted', expected: 'granted' },
    { case: 'not turned on', access: async () => 'undetermined', expected: 'undetermined' },
    { case: 'a native failure reads as unavailable', access: () => Promise.reject(new Error('x')), expected: 'unavailable' },
  ])('access: $case', async ({ access, expected }) => {
    const { module } = fakeModule({ accessAsync: access });
    await expect(new NativePaymentNotificationsRepository(module).access()).resolves.toBe(expected);
  });

  it.each<{ case: string; since: string; expectedMs: number }>([
    { case: 'an ISO time becomes epoch ms', since: ISO, expectedMs: T0 },
    { case: 'an empty time reads everything', since: '', expectedMs: 0 },
  ])('readSince: $case', async ({ since, expectedMs }) => {
    const { module, calls } = fakeModule();
    await expect(new NativePaymentNotificationsRepository(module).readSince(since)).resolves.toEqual([signal()]);
    expect(calls.since).toEqual([expectedMs]);
  });
});

// Ticket 17: the Gmail request is only a time. 0 means none; anything else that is not a time is none.
describe('parseGmailRequest', () => {
  it.each<{ case: string; ms: unknown; expected: string | null }>([
    { case: 'a time', ms: T0, expected: ISO },
    { case: 'none asked', ms: 0, expected: null },
    { case: 'negative', ms: -1, expected: null },
    { case: 'not a number', ms: 'x', expected: null },
    { case: 'infinite', ms: Infinity, expected: null },
  ])('$case', ({ ms, expected }) => {
    expect(parseGmailRequest(ms)).toBe(expected);
  });
});

describe('NativePaymentNotificationsRepository: Gmail watch (ticket 17)', () => {
  it('sends the config as JSON and reads the request', async () => {
    const sent: string[] = [];
    const { module } = fakeModule({ configureGmailAsync: async (json) => void sent.push(json), takeGmailRequestAsync: async () => T0 });
    const repo = new NativePaymentNotificationsRepository(module);
    await repo.configureGmail({ enabled: true, senderNames: ['hdfc bank'] });
    expect(sent.map((j) => JSON.parse(j) as unknown)).toEqual([{ enabled: true, senderNames: ['hdfc bank'] }]);
    await expect(repo.takeGmailRequest()).resolves.toBe(ISO);
  });

  it('a build made before ticket 17: configuring does nothing and no request is ever there', async () => {
    const repo = new NativePaymentNotificationsRepository(fakeModule().module);
    await expect(repo.configureGmail({ enabled: true, senderNames: ['hdfc bank'] })).resolves.toBeUndefined();
    await expect(repo.takeGmailRequest()).resolves.toBeNull();
  });
});

// The fake behaves like the listener for the web dev panel.
describe('MemoryPaymentNotificationsRepository', () => {
  it('keeps the last 20 samples, newest first, and clears them when samples turn off', async () => {
    const repo = new MemoryPaymentNotificationsRepository();
    for (let i = 0; i < 22; i++) repo.simulate(signal({ id: `n-${i}` }), { app: 'gpay', postedAt: ISO, title: `#${i}`, body: '', parsed: true });
    const samples = await repo.listSamples();
    expect(samples).toHaveLength(20);
    expect(samples[0].title).toBe('#21');
    await repo.configure({ enabled: true, apps: ['gpay'], samples: false });
    await expect(repo.listSamples()).resolves.toEqual([]);
  });

  it('records the last payment overall and per app', async () => {
    const repo = new MemoryPaymentNotificationsRepository();
    repo.simulate(signal({ app: 'phonepe' }), null);
    await expect(repo.status()).resolves.toEqual({ ...NO_LISTENER_STATUS, lastPaymentAt: ISO, lastPaymentByApp: { phonepe: ISO } });
  });

  it.each<{ case: string; enabled: boolean; posts: { title: string | null; at: string }[]; expected: string | null }>([
    { case: 'watching, a bank sender: the time it asked', enabled: true, posts: [{ title: 'HDFC Bank InstaAlerts', at: ISO }], expected: ISO },
    { case: 'watching, two bank senders: the newest', enabled: true, posts: [{ title: 'HDFC Bank', at: ISO }, { title: 'HDFC Bank', at: '2026-12-20T04:31:00.000Z' }], expected: '2026-12-20T04:31:00.000Z' },
    { case: 'clock moved back between two: the one asked last', enabled: true, posts: [{ title: 'HDFC Bank', at: '2026-12-20T04:31:00.000Z' }, { title: 'HDFC Bank', at: ISO }], expected: ISO },
    { case: 'watching, a person: nothing', enabled: true, posts: [{ title: 'Ravi Kumar', at: ISO }], expected: null },
    { case: 'not watching, a bank sender: nothing', enabled: false, posts: [{ title: 'HDFC Bank', at: ISO }], expected: null },
  ])('Gmail watch: $case', async ({ enabled, posts, expected }) => {
    const repo = new MemoryPaymentNotificationsRepository();
    const asked: string[] = [];
    repo.onGmailAsk = (at) => void asked.push(at);
    await repo.configureGmail({ enabled, senderNames: ['hdfc bank'] });
    for (const post of posts) repo.postGmail(post.title, post.at);
    await expect(repo.takeGmailRequest()).resolves.toBe(expected);
    await expect(repo.takeGmailRequest()).resolves.toBeNull();
    expect(asked.length > 0).toBe(expected !== null);
  });
});

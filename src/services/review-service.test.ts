import { WALLETS } from '@/repositories/entries/contract';
import { testServices } from '@/testing/services';
import type { Entry } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal } from '@/types/payments';

import type { AppEvent } from './events';
import { SmsNotInReviewError, WalletUnavailableError } from './review-service';
import { parseUpiQr } from './upi-qr';

const NOW = '2026-12-20T04:32:00.000Z';

function hold(id: string, over: Partial<Entry> = {}): Entry {
  return {
    id, walletId: 'food', kind: 'debit', status: 'pending', amount: 20000, periodKey: '2026-12',
    occurredAt: '2026-12-20T04:30:00.000Z', resolvedAt: null, source: 'qr', verification: null,
    merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', merchantMcc: '5812', upiRef: null, smsId: null, note: null,
    overspend: false, ...over,
  };
}

function savedSms(id: string, over: Partial<PaymentSignal> = {}): PaymentSignal {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000,
    payeeUpiId: 'tea@okaxis', payeeName: null, upiRef: '612345678901', status: 'unassigned', entryId: null,
    source: 'sms', app: null, pairedId: null, ...NO_ORIGIN, ...over,
  };
}

async function setup(s: { entries?: Entry[]; saved?: PaymentSignal[] } = {}) {
  const { repos, services } = testServices(NOW);
  for (const w of WALLETS) await repos.wallets.insert(w, NOW);
  for (const e of s.entries ?? []) await repos.entries.insert(e, NOW);
  for (const b of s.saved ?? []) await repos.paymentSignals.insert(b, NOW);
  const events: AppEvent[] = [];
  services.events.subscribe((e) => events.push(e));
  return { repos, services, events };
}

// SPEC.md F3: To review list, badge, assign and ignore.
describe('ReviewService', () => {
  const unassigned = [
    savedSms('old', { receivedAt: '2026-12-19T04:31:00.000Z', upiRef: '600000000001' }),
    savedSms('new', { upiRef: '600000000002', payeeName: 'SHARMA TEA' }),
    savedSms('done', { upiRef: '600000000003', status: 'ignored' }),
  ];

  it('listUnassigned is newest first and reviewCount counts them', async () => {
    const { services } = await setup({ saved: unassigned });
    expect((await services.review.listUnassigned()).map((s) => s.id)).toEqual(['new', 'old']);
    await expect(services.review.reviewCount()).resolves.toBe(2);
  });

  it.each<{ case: string; walletId: string; entries: Entry[]; expected: Partial<Entry> }>([
    {
      case: 'assign creates a confirmed sms debit in the wallet',
      walletId: 'food', entries: [],
      expected: { overspend: true },
    },
    {
      case: 'assign within the balance is not an overspend',
      walletId: 'food',
      entries: [hold('credit', { kind: 'credit', status: 'confirmed', amount: 100000, source: 'cycle', merchantUpiId: null, merchantName: null, merchantMcc: null, occurredAt: '2026-12-01T00:00:00.000Z' })],
      expected: { overspend: false },
    },
  ])('$case', async ({ walletId, entries, expected }) => {
    const { services, repos, events } = await setup({ saved: unassigned, entries });
    const entry = await services.review.assign('new', walletId);
    const full: Entry = {
      id: 'id-1', walletId, kind: 'debit', status: 'confirmed', amount: 20000, periodKey: '2026-12',
      occurredAt: '2026-12-20T04:31:00.000Z', resolvedAt: NOW, source: 'sms', verification: 'sms',
      merchantUpiId: 'tea@okaxis', merchantName: 'SHARMA TEA', merchantMcc: null, upiRef: '600000000002', smsId: 'new',
      note: null, overspend: false, ...expected,
    };
    expect(entry).toEqual(full);
    expect(await repos.entries.get('id-1')).toEqual(full);
    expect(await repos.paymentSignals.get('new')).toMatchObject({ status: 'assigned', entryId: 'id-1' });
    await expect(services.review.reviewCount()).resolves.toBe(1);
    expect(events).toEqual([{ type: 'entries-changed', walletIds: [walletId] }, { type: 'review-changed' }]);
  });

  it('assign to Other with no monthly amount is not an overspend', async () => {
    const { services, repos } = await setup({ saved: unassigned });
    await repos.wallets.insert({ ...WALLETS[0], id: 'other', name: 'Other', isSystem: true, monthlyAmount: 0 }, NOW);
    await expect(services.review.assign('new', 'other')).resolves.toMatchObject({ walletId: 'other', overspend: false });
  });

  it.each<{ case: string; smsId: string; walletId: string; error: new (id: string) => Error }>([
    { case: 'assign of a missing SMS throws', smsId: 'nope', walletId: 'food', error: SmsNotInReviewError },
    { case: 'assign of an ignored SMS throws', smsId: 'done', walletId: 'food', error: SmsNotInReviewError },
    { case: 'assign to a missing wallet throws', smsId: 'new', walletId: 'nope', error: WalletUnavailableError },
    { case: 'assign to an archived wallet throws', smsId: 'new', walletId: 'archived', error: WalletUnavailableError },
  ])('$case', async ({ smsId, walletId, error }) => {
    const { services, repos, events } = await setup({ saved: unassigned });
    await repos.wallets.insert({ ...WALLETS[0], id: 'archived', archivedAt: NOW }, NOW);
    await expect(services.review.assign(smsId, walletId)).rejects.toThrow(error);
    expect(await repos.entries.get('id-1')).toBeNull();
    expect(events).toEqual([]);
  });

  it.each<{ case: string; smsId: string; error: (new (id: string) => Error) | null; count: number }>([
    { case: 'ignore hides the SMS from review', smsId: 'new', error: null, count: 1 },
    { case: 'ignore of an ignored SMS throws', smsId: 'done', error: SmsNotInReviewError, count: 2 },
    { case: 'ignore of a missing SMS throws', smsId: 'nope', error: SmsNotInReviewError, count: 2 },
  ])('$case', async ({ smsId, error, count }) => {
    const { services, events } = await setup({ saved: unassigned });
    if (error) await expect(services.review.ignore(smsId)).rejects.toThrow(error);
    else await services.review.ignore(smsId);
    await expect(services.review.reviewCount()).resolves.toBe(count);
    expect(events).toEqual(error ? [] : [{ type: 'review-changed' }]);
  });
});


// SPEC.md section 5, payments made outside bapp: assigning a To review signal learns nothing about its payee.
describe('ReviewService.assign learns nothing', () => {
  it.each<{ case: string; saved: PaymentSignal }>([
    { case: 'a payee with a UPI ID', saved: savedSms('s1', { payeeUpiId: 'Q123456@ybl', payeeName: 'Shop' }) },
    { case: 'a payee with only a name', saved: savedSms('s1', { payeeUpiId: null, payeeName: 'Shop' }) },
  ])('$case: the Pay screen suggests nothing from the pick (these wallets have no category and no Other)', async ({ saved }) => {
    const { services } = await setup({ saved: [saved] });
    await services.review.assign('s1', 'fun');
    const qr = parseUpiQr('upi://pay?pa=q123456@ybl&pn=Shop&mc=5812');
    if (!qr.ok) throw new Error('bad QR');
    await expect(services.payments.prepare(qr.qr)).resolves.toMatchObject({ suggestion: { walletId: null } });
  });

  it('a pair saved by an earlier scan gives the entry sms verification and the reference', async () => {
    const notification = savedSms('n-1', { source: 'notification', app: 'gpay', sender: 'GPay', upiRef: null, payeeUpiId: null, payeeName: 'Sharma Tea', pairedId: 's1' });
    const sms = savedSms('s1', { status: 'matched', pairedId: 'n-1', payeeName: 'SHARMA TEA' });
    const { services, repos } = await setup({ saved: [notification, sms] });
    await expect(services.review.assign('n-1', 'food')).resolves.toMatchObject({ source: 'notification', verification: 'sms', upiRef: '612345678901', merchantUpiId: 'tea@okaxis', smsId: 'n-1' });
    expect((await repos.paymentSignals.get('s1'))?.entryId).toBe('id-1');
  });
});

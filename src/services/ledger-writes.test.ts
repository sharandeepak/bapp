import { SignalNotUnassignedError } from '@/repositories/payment-signals';
import { sms } from '@/repositories/payment-signals/contract';
import { entry, WALLETS } from '@/repositories/entries/contract';
import { wallet } from '@/repositories/wallets/contract';
import { memoryRepositories } from '@/testing/services';
import type { Entry } from '@/types/ledger';

import { fixedClock } from './clock';
import { sequentialIds } from './ids';
import { createServices } from './index';
import type { CycleDraft } from './cycle-service';
import { LedgerWrites, spendCheck, type DebitDraft, type SignalWrite, type SpendCheck } from './ledger-writes';
import { parseUpiQr } from './upi-qr';

const NOW = '2026-12-20T04:30:00.000Z';
const LIMITED = { monthlyAmount: 100000 };
const NO_LIMIT = { monthlyAmount: 0 };

async function setup(entries: Entry[] = []) {
  const repos = memoryRepositories();
  const clock = fixedClock(NOW);
  const ids = sequentialIds();
  for (const w of [...WALLETS, wallet('other', { name: 'Other', monthlyAmount: 0, isSystem: true })]) await repos.wallets.insert(w, NOW);
  for (const e of entries) await repos.entries.insert(e, NOW);
  return { repos, writes: new LedgerWrites(repos, { clock, ids }), services: createServices(repos, { clock, ids: sequentialIds() }) };
}

// SPEC.md A6 and F2: a spend larger than what is left is an overspend, and the not-enough sheet
// shows how far short the wallet is. One formula for every caller (architecture review bug 2).
describe('spendCheck', () => {
  it.each<{ case: string; wallet: { monthlyAmount: number }; available: number; amount: number; expected: SpendCheck }>([
    { case: 'enough left', wallet: LIMITED, available: 100000, amount: 20000, expected: { available: 100000, overspend: false, shortfall: 0 } },
    { case: 'exactly what is left', wallet: LIMITED, available: 20000, amount: 20000, expected: { available: 20000, overspend: false, shortfall: 0 } },
    { case: 'one paisa over', wallet: LIMITED, available: 20000, amount: 20001, expected: { available: 20000, overspend: true, shortfall: 1 } },
    { case: 'F2: ₹40 left, paying ₹200 is ₹160 short', wallet: LIMITED, available: 4000, amount: 20000, expected: { available: 4000, overspend: true, shortfall: 16000 } },
    { case: 'nothing left: short by the amount', wallet: LIMITED, available: 0, amount: 4000, expected: { available: 0, overspend: true, shortfall: 4000 } },
    { case: 'bug 2: balance -₹1, spend ₹5 is ₹6 short', wallet: LIMITED, available: -100, amount: 500, expected: { available: -100, overspend: true, shortfall: 600 } },
    { case: 'no monthly amount ("Other"): never short', wallet: NO_LIMIT, available: -100, amount: 500, expected: { available: -100, overspend: false, shortfall: 0 } },
  ])('$case', ({ wallet: w, available, amount, expected }) => {
    expect(spendCheck(w, available, amount)).toEqual(expected);
  });
});

// Architecture review bug 2: Add expense and Pay read the same wallet and report the same shortfall.
describe('Add expense and Pay agree on the shortfall', () => {
  const credit = entry('credit', { kind: 'credit', source: 'cycle', verification: null, amount: 100000, occurredAt: '2026-12-01T00:00:00.000Z' });
  const tea = parseUpiQr('upi://pay?pa=tea@okaxis&pn=Tea');
  if (!tea.ok) throw new Error('bad QR');

  it.each<{ case: string; spent: number; amount: number; shortfall: number }>([
    { case: 'balance above zero', spent: 96000, amount: 20000, shortfall: 16000 },
    { case: 'balance exactly zero', spent: 100000, amount: 500, shortfall: 500 },
    { case: 'bug 2: balance -₹1, spend ₹5', spent: 100100, amount: 500, shortfall: 600 },
  ])('$case', async ({ spent, amount, shortfall }) => {
    const { services } = await setup([credit, entry('spent', { amount: spent })]);
    const added = await services.ledger.addExpense({ walletId: 'food', amount });
    const paid = await services.payments.startPayment({ qr: tea.qr, walletId: 'food', amount, note: null, remember: false });
    expect(added).toMatchObject({ status: 'not-enough', shortfall });
    expect(paid).toMatchObject({ status: 'not-enough', shortfall });
  });
});

describe('LedgerWrites.checkSpend', () => {
  it.each<{ case: string; walletId: string; amount: number; expected: SpendCheck }>([
    { case: 'reads the balance of this period from the ledger', walletId: 'food', amount: 50000, expected: { available: 40000, overspend: true, shortfall: 10000 } },
    { case: 'cancelled spends do not count', walletId: 'fun', amount: 1000, expected: { available: 0, overspend: true, shortfall: 1000 } },
  ])('$case', async ({ walletId, amount, expected }) => {
    const { writes } = await setup([
      entry('credit', { kind: 'credit', source: 'cycle', verification: null, amount: 100000 }),
      entry('spent', { amount: 60000 }),
      entry('gone', { walletId: 'fun', amount: 9000, status: 'cancelled' }),
    ]);
    const w = WALLETS.find((x) => x.id === walletId);
    if (!w) throw new Error('no wallet');
    expect(await writes.checkSpend(w, amount, '2026-12')).toEqual(expected);
  });
});

// Every new debit gets the same shape: a new id and null for every field the caller leaves out.
describe('LedgerWrites.addDebit', () => {
  const draft: DebitDraft = {
    walletId: 'food', status: 'pending', amount: 20000, periodKey: '2026-12', occurredAt: NOW, resolvedAt: null,
    source: 'qr', verification: null, overspend: false,
  };

  it.each<{ case: string; draft: DebitDraft; expected: Entry }>([
    {
      case: 'a bare draft fills every optional field with null',
      draft,
      expected: { ...draft, id: 'id-1', kind: 'debit', merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null },
    },
    {
      case: 'given fields are kept',
      draft: { ...draft, merchantUpiId: 'tea@okaxis', merchantName: 'Tea', merchantMcc: '5812', note: 'chai' },
      expected: { ...draft, id: 'id-1', kind: 'debit', merchantUpiId: 'tea@okaxis', merchantName: 'Tea', merchantMcc: '5812', upiRef: null, smsId: null, note: 'chai' },
    },
  ])('$case', async ({ draft: d, expected }) => {
    const { repos, writes } = await setup();
    await expect(writes.addDebit(d)).resolves.toEqual(expected);
    expect(await repos.entries.get('id-1')).toEqual(expected);
  });
});

// Architecture review bug 1: a status change applies only while the entry still has the status read.
describe('LedgerWrites.updateIf', () => {
  it.each<{ case: string; current: Entry['status']; expected: Entry['status']; applied: boolean; after: Entry['status'] }>([
    { case: 'still pending: confirmed', current: 'pending', expected: 'pending', applied: true, after: 'confirmed' },
    { case: 'cancelled since the read: left cancelled', current: 'cancelled', expected: 'pending', applied: false, after: 'cancelled' },
    { case: 'marked paid since the read: left as you set it', current: 'confirmed', expected: 'pending', applied: false, after: 'confirmed' },
  ])('$case', async ({ current, expected, applied, after }) => {
    const { repos, writes } = await setup([entry('p1', { status: current, source: 'qr', verification: null })]);
    await expect(writes.updateIf('p1', expected, { status: 'confirmed', verification: 'auto', resolvedAt: NOW })).resolves.toBe(applied);
    expect((await repos.entries.get('p1'))?.status).toBe(after);
  });

  it('a missing entry throws', async () => {
    const { writes } = await setup();
    await expect(writes.updateIf('nope', 'pending', { status: 'cancelled' })).rejects.toThrow('Entry nope not found');
  });
});

// SPEC.md section 2, monthly cycle: credits and expires get a new id and the cycle's fixed fields,
// and a slot already filled for that wallet and period is skipped (idempotent).
describe('LedgerWrites.addCycle', () => {
  const credit: CycleDraft = { walletId: 'food', kind: 'credit', amount: 100000, periodKey: '2026-12', occurredAt: '2026-12-01T00:00:00.000Z' };
  const expire: CycleDraft = { walletId: 'food', kind: 'expire', amount: 3000, periodKey: '2026-12', occurredAt: '2026-12-01T00:00:00.000Z' };
  const cycleRow = (d: CycleDraft, id: string): Entry => ({
    ...d, id, status: 'confirmed', resolvedAt: null, source: 'cycle', verification: null,
    merchantUpiId: null, merchantName: null, merchantMcc: null, upiRef: null, smsId: null, note: null, overspend: false,
  });

  it.each<{ case: string; existing: Entry[]; drafts: CycleDraft[]; inserted: number; rows: Entry[] }>([
    { case: 'nothing to write', existing: [], drafts: [], inserted: 0, rows: [] },
    { case: 'an expire and a credit', existing: [], drafts: [expire, credit], inserted: 2, rows: [cycleRow(expire, 'id-1'), cycleRow(credit, 'id-2')] },
    { case: 'the credit slot is already filled: skipped', existing: [cycleRow(credit, 'old')], drafts: [credit], inserted: 0, rows: [cycleRow(credit, 'old')] },
  ])('$case', async ({ existing, drafts, inserted, rows }) => {
    const { repos, writes } = await setup(existing);
    await expect(writes.addCycle(drafts)).resolves.toBe(inserted);
    for (const row of rows) expect(await repos.entries.get(row.id)).toEqual(row);
  });
});

// SPEC.md section 5, matching: the signal is saved matched and its entry patched, only while the
// entry still has the status the scan read (bug 1). A signal saved before is `seen` (section 12).
describe('LedgerWrites.matchSignal', () => {
  const REF = '612345678901';
  const patch = { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: NOW } as const;
  const matched = sms('s1', { status: 'matched', entryId: 'p1' });

  it.each<{ case: string; current: Entry['status']; deleted?: boolean; write: SignalWrite; status: Entry['status'] | undefined; saved: boolean }>([
    { case: 'still pending: confirmed and saved', current: 'pending', write: 'saved', status: 'confirmed', saved: true },
    { case: 'cancelled since the scan read it: changed, nothing written', current: 'cancelled', write: 'changed', status: 'cancelled', saved: false },
    { case: 'marked paid since the scan read it: changed, nothing written', current: 'confirmed', write: 'changed', status: 'confirmed', saved: false },
    // Ticket 03: the repository refuses a link to a missing entry; the scan treats it as changed, not a failed scan.
    { case: 'deleted since the scan read it: changed, nothing written', current: 'pending', deleted: true, write: 'changed', status: undefined, saved: false },
  ])('$case', async ({ current, deleted, write, status, saved }) => {
    const { repos, writes } = await setup([entry('p1', { status: current, source: 'qr', verification: null })]);
    if (deleted) await repos.entries.softDelete('p1', NOW);
    await expect(writes.matchSignal(matched, patch, 'pending')).resolves.toBe(write);
    expect((await repos.entries.get('p1'))?.status).toBe(status);
    expect(await repos.paymentSignals.get('s1')).toEqual(saved ? matched : null);
  });

  it.each<{ case: string; seed: (repos: ReturnType<typeof memoryRepositories>) => Promise<unknown> }>([
    { case: 'the same signal id read twice is seen', seed: (repos) => repos.paymentSignals.insert(sms('s1'), NOW) },
    { case: 'its UPI reference already on another entry is seen', seed: (repos) => repos.entries.insert(entry('other', { upiRef: REF }), NOW) },
  ])('$case, and the entry stays pending', async ({ seed }) => {
    const { repos, writes } = await setup([entry('p1', { status: 'pending', source: 'qr', verification: null })]);
    await seed(repos);
    await expect(writes.matchSignal(matched, patch, 'pending')).resolves.toBe('seen');
    expect((await repos.entries.get('p1'))?.status).toBe('pending');
  });
});

// SPEC.md section 5, duplicate rule: the second signal of a payment links to its partner and
// fills the entry. A signal saved before, or a reference on another entry, is `seen`.
describe('LedgerWrites.pairSignal', () => {
  const REF = '612345678901';
  const confirmed = entry('e1', { source: 'notification', verification: 'notification', smsId: 'n-gpay-1' });
  const partner = sms('n-gpay-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', entryId: 'e1' });
  const second = sms('s1', { status: 'matched', entryId: 'e1', pairedId: 'n-gpay-1' });
  const entryPatch = { patch: { verification: 'sms', upiRef: REF }, expected: 'confirmed' } as const;

  it.each<{ case: string; existing: Entry[]; saved: boolean; deleted?: boolean; write: SignalWrite; verification: Entry['verification'] | undefined }>([
    { case: 'a new pair is saved and raises the entry', existing: [confirmed], saved: false, write: 'saved', verification: 'sms' },
    { case: 'the same signal read twice is seen', existing: [confirmed], saved: true, write: 'seen', verification: 'notification' },
    { case: 'its UPI reference on another entry is seen', existing: [confirmed, entry('other', { upiRef: REF })], saved: false, write: 'seen', verification: 'notification' },
    // Ticket 01 follow-up: refunded since the scan read it, the entry keeps its verification.
    { case: 'refunded since the scan read it: changed, nothing written', existing: [{ ...confirmed, status: 'cancelled' }], saved: false, write: 'changed', verification: 'notification' },
    // Ticket 03: the repository refuses a link to a missing entry; the scan treats it as changed, not a failed scan.
    { case: 'deleted since the scan read it: changed, nothing written', existing: [confirmed], saved: false, deleted: true, write: 'changed', verification: undefined },
  ])('$case', async ({ existing, saved, deleted, write, verification }) => {
    const { repos, writes } = await setup(existing);
    await repos.paymentSignals.insert(partner, NOW);
    if (saved) await repos.paymentSignals.insert(sms('s1'), NOW);
    if (deleted) await repos.entries.softDelete('e1', NOW);
    await expect(writes.pairSignal(second, { upiRef: REF }, entryPatch)).resolves.toBe(write);
    expect((await repos.entries.get('e1'))?.verification).toBe(verification);
    if (write !== 'saved') expect(await repos.paymentSignals.get('s1')).toEqual(saved ? sms('s1') : null);
  });
});

// SPEC.md F5: Delete is a soft delete.
describe('LedgerWrites.remove', () => {
  it.each<{ case: string; id: string; throws: string | null }>([
    { case: 'a live entry is hidden', id: 'm1', throws: null },
    { case: 'a missing entry throws', id: 'nope', throws: 'Entry nope not found' },
  ])('$case', async ({ id, throws }) => {
    const { repos, writes } = await setup([entry('m1')]);
    if (throws) await expect(writes.remove(id)).rejects.toThrow(throws);
    else await writes.remove(id);
    expect(await repos.entries.get('m1')).toEqual(throws ? entry('m1') : null);
  });
});

// SPEC.md F3 and architecture review bug 4: a signal no longer in To review is refused.
describe('LedgerWrites.assignSignal', () => {
  const draft: DebitDraft = {
    walletId: 'food', status: 'confirmed', amount: 20000, periodKey: '2026-12', occurredAt: NOW, resolvedAt: NOW,
    source: 'sms', verification: 'sms', overspend: false, smsId: 's1',
  };

  it.each<{ case: string; status: 'unassigned' | 'assigned' | 'ignored'; entries: number; error: unknown }>([
    { case: 'a signal in To review gets its debit', status: 'unassigned', entries: 1, error: null },
    { case: 'an assigned signal is refused', status: 'assigned', entries: 0, error: SignalNotUnassignedError },
    { case: 'an ignored signal is refused', status: 'ignored', entries: 0, error: SignalNotUnassignedError },
  ])('$case', async ({ status, entries, error }) => {
    const { repos, writes } = await setup();
    await repos.paymentSignals.insert(sms('s1', { status }), NOW);
    const run = writes.assignSignal('s1', draft);
    if (error) await expect(run).rejects.toThrow(error as typeof Error);
    else await expect(run).resolves.toMatchObject({ id: 'id-1', smsId: 's1' });
    expect((await repos.entries.list({ direction: 'out', limit: 50 })).items).toHaveLength(entries);
  });
});

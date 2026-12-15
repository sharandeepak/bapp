// Shared case tables for every PaymentSignalsRepository. memory.test.ts and sqlite.test.ts run
// the same tables so both versions behave alike.
// SPEC.md section 3 (payment_signals), section 5 (outcomes), F3 (assign), section 12 (same SMS read twice).
import { DuplicateUpiRefError, EntryNotFoundError, EntryStatusChangedError, type EntriesRepository } from '@/repositories/entries';
import { entry } from '@/repositories/entries/contract';
import { NO_ORIGIN, type PaymentSignal } from '@/types/payments';

import { SignalNotUnassignedError, type PaymentSignalsRepository, type PairEntry } from './index';

const NOW = '2026-12-20T04:35:00.000Z';
const REF = '612345678901';

export function sms(id: string, over: Partial<PaymentSignal> = {}): PaymentSignal {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000,
    payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', upiRef: REF, status: 'unassigned', entryId: null,
    source: 'sms', app: null, pairedId: null, ...NO_ORIGIN, ...over,
  };
}

const PENDING = entry('pay', { status: 'pending', source: 'qr', verification: null, amount: 20000, occurredAt: '2026-12-20T04:30:00.000Z' });
const CONFIRM = { status: 'confirmed', verification: 'sms', upiRef: REF, smsId: 's1', resolvedAt: NOW } as const;

/**
 * `make` returns both repositories over one store. Wallet `food` already exists
 * (SQLite needs it for the foreign key), and so does the pending debit `pay`.
 */
export function describePaymentSignalsContract(name: string, make: () => Promise<{ sms: PaymentSignalsRepository; entries: EntriesRepository }>) {
  async function seeded() {
    const repos = await make();
    await repos.entries.insert(PENDING, NOW);
    return repos;
  }

  describe(`${name}: insert and read`, () => {
    it.each<{ case: string; second: PaymentSignal; expected: boolean }>([
      { case: 'a new id is saved', second: sms('s2'), expected: true },
      { case: 'the same SMS read twice is skipped', second: sms('s1', { status: 'ignored' }), expected: false },
    ])('$case', async ({ second, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await expect(repos.sms.insert(second, NOW)).resolves.toBe(expected);
      expect(await repos.sms.get('s1')).toEqual(sms('s1'));
    });

    // SPEC.md section 3: a bank email keeps its bank, account, mailbox and message; never its text.
    it('a bank email signal keeps its bank, account, mailbox and message id', async () => {
      const repos = await seeded();
      const email = sms('e-mb1-m1', { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: '4321', mailboxId: 'mb1', messageId: 'm1' });
      await expect(repos.sms.insert(email, NOW)).resolves.toBe(true);
      expect(await repos.sms.get('e-mb1-m1')).toEqual(email);
      expect(await repos.sms.listSeen(['e-mb1-m1'], [])).toEqual([email]);
    });

    it('listByStatus filters by status, newest first, ties by id', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('a', { receivedAt: '2026-12-20T04:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('c', { receivedAt: '2026-12-20T05:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('b', { receivedAt: '2026-12-20T05:00:00.000Z' }), NOW);
      await repos.sms.insert(sms('x', { status: 'ignored' }), NOW);
      expect((await repos.sms.listByStatus('unassigned')).map((s) => s.id)).toEqual(['c', 'b', 'a']);
    });

    it.each<{ case: string; id: string; expected: PaymentSignal | null }>([
      { case: 'update patches status', id: 's1', expected: sms('s1', { status: 'ignored' }) },
    ])('$case', async ({ id, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.update(id, { status: 'ignored' }, NOW);
      expect(await repos.sms.get(id)).toEqual(expected);
    });

    it.each<{ case: string; ids: string[]; upiRefs: string[]; expected: string[] }>([
      { case: 'listSeen finds a saved SMS by id', ids: ['s2'], upiRefs: [], expected: ['s2'] },
      { case: 'listSeen finds a saved SMS by UPI reference', ids: [], upiRefs: [REF], expected: ['s1'] },
      { case: 'listSeen matches id or reference, one row each, by id', ids: ['s1', 's2', 'nope'], upiRefs: [REF], expected: ['s1', 's2'] },
      { case: 'listSeen of unknown ids and references is empty', ids: ['nope'], upiRefs: ['699999999999'], expected: [] },
      { case: 'listSeen of nothing is empty', ids: [], upiRefs: [], expected: [] },
      { case: 'listSeen splits long lists into batches', ids: Array.from({ length: 1200 }, (_, i) => `x${i}`).concat('s2'), upiRefs: [], expected: ['s2'] },
    ])('$case', async ({ ids, upiRefs, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.insert(sms('s2', { upiRef: null }), NOW);
      expect((await repos.sms.listSeen(ids, upiRefs)).map((s) => s.id)).toEqual(expected);
    });

    it('update of a missing id throws', async () => {
      const repos = await seeded();
      await expect(repos.sms.update('nope', { status: 'ignored' }, NOW)).rejects.toThrow();
    });
  });

  describe(`${name}: insertMatched`, () => {
    it('saves the SMS as matched and confirms its entry', async () => {
      const repos = await seeded();
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId: 'pay' }), CONFIRM, 'pending', NOW)).resolves.toBe(true);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { status: 'matched', entryId: 'pay' }));
      expect(await repos.entries.get('pay')).toEqual({ ...PENDING, ...CONFIRM });
    });

    it('the same SMS read twice writes nothing', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1', { upiRef: null }), NOW);
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId: 'pay' }), CONFIRM, 'pending', NOW)).resolves.toBe(false);
      expect(await repos.entries.get('pay')).toEqual(PENDING);
    });

    it.each<{ case: string; entryId: string; error: unknown }>([
      { case: 'UPI reference used by another entry throws and writes nothing', entryId: 'pay', error: DuplicateUpiRefError },
      { case: 'missing entry throws and writes nothing', entryId: 'nope', error: EntryNotFoundError },
    ])('$case', async ({ entryId, error }) => {
      const repos = await seeded();
      await repos.entries.insert(entry('other', { upiRef: REF }), NOW);
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId }), CONFIRM, 'pending', NOW)).rejects.toThrow(error as typeof Error);
      expect(await repos.sms.get('s1')).toBeNull();
      expect(await repos.entries.get('pay')).toEqual(PENDING);
    });
  });

  // Architecture review bug 1: a signal confirms a pending payment only while it is still pending.
  describe(`${name}: insertMatched status guard`, () => {
    it.each<{ case: string; expected: 'pending' | 'confirmed' }>([
      { case: 'the payment was cancelled after the scan read it: refused, nothing written', expected: 'pending' },
      { case: 'a late signal for a payment no longer confirmed: refused, nothing written', expected: 'confirmed' },
    ])('$case', async ({ expected }) => {
      const repos = await seeded();
      await repos.entries.updateIf('pay', 'pending', { status: 'cancelled', resolvedAt: NOW }, NOW);
      const cancelled = await repos.entries.get('pay');
      await expect(repos.sms.insertMatched(sms('s1', { status: 'matched', entryId: 'pay' }), CONFIRM, expected, NOW)).rejects.toThrow(EntryStatusChangedError);
      expect(await repos.sms.get('s1')).toBeNull();
      expect(await repos.entries.get('pay')).toEqual(cancelled);
    });
  });

  describe(`${name}: assign`, () => {
    const assigned = entry('manual', { source: 'sms', verification: 'sms', amount: 20000, upiRef: REF, smsId: 's1' });

    it('inserts the debit and marks the SMS assigned', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.assign('s1', assigned, NOW);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { status: 'assigned', entryId: 'manual' }));
      expect(await repos.entries.get('manual')).toEqual(assigned);
    });

    // .scratch/payment-signals/spec.md, duplicate rule: both signals of one payment point at its one entry.
    it.each<{ case: string; paired: PaymentSignal; expected: PaymentSignal }>([
      {
        case: 'the paired signal with no entry gets the entry id',
        paired: sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1' }),
        expected: sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1', entryId: 'manual' }),
      },
      {
        case: 'a paired signal that already has an entry keeps it',
        paired: sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1', entryId: 'pay' }),
        expected: sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1', entryId: 'pay' }),
      },
    ])('$case', async ({ paired, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1', { pairedId: 'n-1' }), NOW);
      await repos.sms.insert(paired, NOW);
      await repos.sms.assign('s1', assigned, NOW);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { pairedId: 'n-1', status: 'assigned', entryId: 'manual' }));
      expect(await repos.sms.get('n-1')).toEqual(expected);
    });

    // Ticket 11: up to three signals per payment. Every signal linked to the assigned one, either
    // way, gets the entry when it has none.
    it.each<{ case: string; linked: PaymentSignal[] }>([
      {
        case: 'a third signal linked to the partner gets the entry id',
        linked: [
          sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1' }),
          sms('e-1', { source: 'email', upiRef: null, status: 'matched', pairedId: 'n-1' }),
        ],
      },
      {
        case: 'a third signal linked to the assigned one gets the entry id',
        linked: [
          sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1' }),
          sms('e-1', { source: 'email', upiRef: null, status: 'matched', pairedId: 's1' }),
        ],
      },
    ])('$case', async ({ linked }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1', { pairedId: 'n-1' }), NOW);
      for (const row of linked) await repos.sms.insert(row, NOW);
      await repos.sms.assign('s1', assigned, NOW);
      for (const row of linked) expect(await repos.sms.get(row.id)).toEqual({ ...row, entryId: 'manual' });
    });

    // Architecture review bug 4: the repository itself refuses a signal that is not in To review,
    // so a second assign cannot insert a second entry and orphan the first.
    it.each<{ case: string; saved: PaymentSignal }>([
      { case: 'an already assigned signal', saved: sms('s1', { status: 'assigned', entryId: 'pay' }) },
      { case: 'a signal matched to a payment', saved: sms('s1', { status: 'matched', entryId: 'pay' }) },
      { case: 'an ignored signal', saved: sms('s1', { status: 'ignored' }) },
    ])('$case is refused and inserts no entry', async ({ saved }) => {
      const repos = await seeded();
      await repos.sms.insert(saved, NOW);
      await expect(repos.sms.assign('s1', assigned, NOW)).rejects.toThrow(SignalNotUnassignedError);
      expect(await repos.sms.get('s1')).toEqual(saved);
      expect(await repos.entries.get('manual')).toBeNull();
    });

    it('assigning the same signal twice keeps the first entry only', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.sms.assign('s1', assigned, NOW);
      await expect(repos.sms.assign('s1', { ...assigned, id: 'second', upiRef: null }, NOW)).rejects.toThrow(SignalNotUnassignedError);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { status: 'assigned', entryId: 'manual' }));
      expect(await repos.entries.get('second')).toBeNull();
    });

    it('missing SMS throws and inserts no entry', async () => {
      const repos = await seeded();
      await expect(repos.sms.assign('nope', assigned, NOW)).rejects.toThrow();
      expect(await repos.entries.get('manual')).toBeNull();
    });

    it('UPI reference used by another entry throws and leaves the SMS unassigned', async () => {
      const repos = await seeded();
      await repos.sms.insert(sms('s1'), NOW);
      await repos.entries.update('pay', { upiRef: REF }, NOW);
      await expect(repos.sms.assign('s1', assigned, NOW)).rejects.toThrow(DuplicateUpiRefError);
      expect(await repos.sms.get('s1')).toEqual(sms('s1'));
    });
  });

  // .scratch/payment-signals/spec.md, duplicate rule: the second signal of a payment links to the first.
  describe(`${name}: pair`, () => {
    /** A notification for the same payment, no reference, 4 minutes earlier. */
    const notif = (over: Partial<PaymentSignal> = {}) =>
      sms('n-1', { source: 'notification', app: 'gpay', sender: 'GPay', upiRef: null, payeeUpiId: null, receivedAt: '2026-12-20T04:27:00.000Z', ...over });
    const ATTACH = { verification: 'sms', upiRef: REF, merchantUpiId: 'tea@okaxis' } as const;
    const ADDED = entry('added', { source: 'notification', verification: 'notification', amount: 20000, upiRef: null, merchantUpiId: null, smsId: 'n-1' });

    it.each<{ case: string; partner: PaymentSignal; second: PaymentSignal; partnerPatch: object; entryPatch: PairEntry | null; expected: { second: PaymentSignal; partner: PaymentSignal; entry: object | null } }>([
      {
        case: 'SMS attaches to the entry a notification made, links both ways and fills the entry',
        partner: notif({ status: 'assigned', entryId: 'added' }),
        second: sms('s1', { status: 'matched', entryId: 'added', pairedId: 'n-1' }),
        partnerPatch: { upiRef: REF, payeeUpiId: 'tea@okaxis' },
        entryPatch: { patch: ATTACH, expected: 'confirmed' },
        expected: {
          second: sms('s1', { status: 'matched', entryId: 'added', pairedId: 'n-1' }),
          partner: notif({ status: 'assigned', entryId: 'added', pairedId: 's1', upiRef: REF, payeeUpiId: 'tea@okaxis' }),
          entry: { ...ADDED, ...ATTACH },
        },
      },
      {
        case: 'SMS for a notification in To review links both and fills the To review row',
        partner: notif(),
        second: sms('s1', { status: 'matched', pairedId: 'n-1' }),
        partnerPatch: { upiRef: REF },
        entryPatch: null,
        expected: { second: sms('s1', { status: 'matched', pairedId: 'n-1' }), partner: notif({ pairedId: 's1', upiRef: REF }), entry: ADDED },
      },
      // SPEC.md section 5, tracked accounts: a debit from an undecided or ignored account takes its
      // To review partner with it.
      {
        case: 'a held SMS holds the notification in To review it pairs with',
        partner: notif(),
        second: sms('s1', { status: 'held', pairedId: 'n-1', bankId: 'hdfc', accountLast4: '1234' }),
        partnerPatch: { status: 'held' },
        entryPatch: null,
        expected: { second: sms('s1', { status: 'held', pairedId: 'n-1', bankId: 'hdfc', accountLast4: '1234' }), partner: notif({ status: 'held', pairedId: 's1' }), entry: ADDED },
      },
      {
        case: 'an ignored SMS ignores the notification in To review it pairs with',
        partner: notif(),
        second: sms('s1', { status: 'ignored', pairedId: 'n-1', bankId: 'hdfc', accountLast4: '5678' }),
        partnerPatch: { status: 'ignored' },
        entryPatch: null,
        expected: { second: sms('s1', { status: 'ignored', pairedId: 'n-1', bankId: 'hdfc', accountLast4: '5678' }), partner: notif({ status: 'ignored', pairedId: 's1' }), entry: ADDED },
      },
    ])('$case', async ({ partner, second, partnerPatch, entryPatch, expected }) => {
      const repos = await seeded();
      await repos.entries.insert(ADDED, NOW);
      await repos.sms.insert(partner, NOW);
      await expect(repos.sms.pair(second, partnerPatch, entryPatch, NOW)).resolves.toBe(true);
      expect(await repos.sms.get(second.id)).toEqual(expected.second);
      expect(await repos.sms.get(partner.id)).toEqual(expected.partner);
      expect(await repos.entries.get('added')).toEqual(expected.entry);
    });

    // Ticket 11: a payment can have up to three signals. A third links to one of the pair, which keeps its own link.
    it.each<{ case: string; second: PaymentSignal; partnerPatch: object }>([
      { case: 'an email links to the notification of a notification and SMS pair', second: sms('e-1', { source: 'email', status: 'matched', entryId: 'added', pairedId: 'n-1' }), partnerPatch: {} },
      { case: 'an email links to the SMS of the pair and fills its payee name', second: sms('e-1', { source: 'email', status: 'matched', entryId: 'added', pairedId: 's1' }), partnerPatch: { payeeName: 'SHARMA TEA STALL' } },
    ])('$case', async ({ second, partnerPatch }) => {
      const repos = await seeded();
      await repos.entries.insert(ADDED, NOW);
      const pair = [notif({ status: 'assigned', entryId: 'added', pairedId: 's1' }), sms('s1', { status: 'matched', entryId: 'added', pairedId: 'n-1', upiRef: null })];
      for (const row of pair) await repos.sms.insert(row, NOW);
      await expect(repos.sms.pair(second, partnerPatch, { patch: ATTACH, expected: 'confirmed' }, NOW)).resolves.toBe(true);
      expect(await repos.sms.get('e-1')).toEqual(second);
      for (const row of pair) expect(await repos.sms.get(row.id)).toEqual(row.id === second.pairedId ? { ...row, ...partnerPatch } : row);
      expect(await repos.entries.get('added')).toEqual({ ...ADDED, ...ATTACH });
    });

    it('the same signal read twice writes nothing', async () => {
      const repos = await seeded();
      await repos.sms.insert(notif(), NOW);
      await repos.sms.insert(sms('s1'), NOW);
      await expect(repos.sms.pair(sms('s1', { status: 'matched', pairedId: 'n-1' }), {}, null, NOW)).resolves.toBe(false);
      expect(await repos.sms.get('n-1')).toEqual(notif());
    });

    it.each<{ case: string; setup: PaymentSignal[]; second: PaymentSignal; entryPatch: PairEntry | null; error: unknown }>([
      { case: 'missing partner throws', setup: [], second: sms('s1', { status: 'matched', pairedId: 'n-1' }), entryPatch: null, error: Error },
      { case: 'partner linked to a missing signal throws', setup: [notif({ pairedId: 's0' })], second: sms('s1', { status: 'matched', pairedId: 'n-1' }), entryPatch: null, error: Error },
      {
        case: 'partner already paired with a signal from the same source throws',
        setup: [notif({ pairedId: 's0' }), sms('s0', { status: 'matched', pairedId: 'n-1', upiRef: null })],
        second: sms('s1', { status: 'matched', pairedId: 'n-1' }),
        entryPatch: null,
        error: Error,
      },
      {
        case: 'a signal from the same source linked to the partner the other way throws',
        setup: [notif({ pairedId: 's0' }), sms('s0', { status: 'matched', pairedId: 'n-1', upiRef: null }), sms('e-0', { source: 'email', status: 'matched', pairedId: 'n-1', upiRef: null })],
        second: sms('e-1', { source: 'email', status: 'matched', pairedId: 's0' }),
        entryPatch: null,
        error: Error,
      },
      { case: 'missing entry throws', setup: [notif()], second: sms('s1', { status: 'matched', entryId: 'nope', pairedId: 'n-1' }), entryPatch: { patch: ATTACH, expected: 'confirmed' }, error: EntryNotFoundError },
      {
        case: 'UPI reference used by another entry throws',
        setup: [notif({ status: 'matched', entryId: 'pay' })],
        second: sms('s1', { status: 'matched', entryId: 'pay', pairedId: 'n-1' }),
        entryPatch: { patch: ATTACH, expected: 'pending' },
        error: DuplicateUpiRefError,
      },
      {
        // Ticket 01 follow-up: a second signal never raises an entry whose status changed since the scan read it.
        case: 'entry no longer in the status the scan read throws EntryStatusChangedError',
        setup: [notif({ status: 'matched', entryId: 'pay' })],
        second: sms('s1', { status: 'matched', entryId: 'pay', pairedId: 'n-1' }),
        entryPatch: { patch: { verification: 'sms' }, expected: 'confirmed' },
        error: EntryStatusChangedError,
      },
    ])('$case and writes nothing', async ({ setup, second, entryPatch, error }) => {
      const repos = await seeded();
      await repos.entries.insert(entry('other', { upiRef: REF }), NOW);
      for (const row of setup) await repos.sms.insert(row, NOW);
      await expect(repos.sms.pair(second, { upiRef: REF }, entryPatch, NOW)).rejects.toThrow(error as typeof Error);
      expect(await repos.sms.get(second.id)).toBeNull();
      for (const row of setup) expect(await repos.sms.get(row.id)).toEqual(row);
      expect(await repos.entries.get('pay')).toEqual(PENDING);
    });
  });

  // Architecture review, Database: `entry_id` has no foreign key, so the repository checks the
  // entry is live before any write links a signal to it. Soft-deleted counts as missing.
  describe(`${name}: links only to a live entry`, () => {
    const notif = (over: Partial<PaymentSignal> = {}) =>
      sms('n-1', { source: 'notification', app: 'gpay', sender: 'GPay', upiRef: null, status: 'assigned', entryId: 'pay', ...over });

    it.each<{ case: string; entryId: string | null; saved: boolean }>([
      { case: 'insert linked to a live entry is saved', entryId: 'pay', saved: true },
      { case: 'insert with no entry is saved', entryId: null, saved: true },
      { case: 'insert linked to a missing entry is refused', entryId: 'nope', saved: false },
      { case: 'insert linked to a soft-deleted entry is refused', entryId: 'gone', saved: false },
    ])('$case', async ({ entryId, saved }) => {
      const repos = await seeded();
      await repos.entries.insert(entry('gone'), NOW);
      await repos.entries.softDelete('gone', NOW);
      const row = sms('s1', { status: 'ignored', entryId });
      if (saved) await expect(repos.sms.insert(row, NOW)).resolves.toBe(true);
      else await expect(repos.sms.insert(row, NOW)).rejects.toThrow(EntryNotFoundError);
      expect(await repos.sms.get('s1')).toEqual(saved ? row : null);
    });

    it.each<{ case: string; entryId: string | null; saved: boolean }>([
      { case: 'update to a live entry is saved', entryId: 'pay', saved: true },
      { case: 'update that clears the entry is saved', entryId: null, saved: true },
      { case: 'update to a missing entry is refused', entryId: 'nope', saved: false },
      { case: 'update to a soft-deleted entry is refused', entryId: 'gone', saved: false },
    ])('$case', async ({ entryId, saved }) => {
      const repos = await seeded();
      await repos.entries.insert(entry('gone'), NOW);
      await repos.entries.softDelete('gone', NOW);
      const before = sms('s1', { status: 'matched', entryId: 'pay' });
      await repos.sms.insert(before, NOW);
      const attempt = repos.sms.update('s1', { entryId }, NOW);
      if (saved) await attempt;
      else await expect(attempt).rejects.toThrow(EntryNotFoundError);
      expect(await repos.sms.get('s1')).toEqual(saved ? { ...before, entryId } : before);
    });

    it.each<{ case: string; partner: PaymentSignal; second: PaymentSignal; partnerPatch: object }>([
      { case: 'pair whose signal names a missing entry', partner: notif(), second: sms('s1', { status: 'matched', entryId: 'nope', pairedId: 'n-1' }), partnerPatch: {} },
      { case: 'pair whose partner patch names a missing entry', partner: notif({ status: 'unassigned', entryId: null }), second: sms('s1', { status: 'matched', pairedId: 'n-1' }), partnerPatch: { entryId: 'nope' } },
    ])('$case is refused and writes nothing', async ({ partner, second, partnerPatch }) => {
      const repos = await seeded();
      await repos.sms.insert(partner, NOW);
      await expect(repos.sms.pair(second, partnerPatch, null, NOW)).rejects.toThrow(EntryNotFoundError);
      expect(await repos.sms.get(second.id)).toBeNull();
      expect(await repos.sms.get(partner.id)).toEqual(partner);
    });
  });

  // Ticket 11: the signals of one payment, linked through `paired_id` either way.
  describe(`${name}: listLinked`, () => {
    const rows = [
      sms('a', { upiRef: null }),
      sms('n-1', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's1' }),
      sms('s1', { upiRef: null, status: 'matched', pairedId: 'n-1' }),
      sms('e-1', { source: 'email', upiRef: null, status: 'matched', pairedId: 's1' }),
      sms('n-2', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's2' }),
      sms('s2', { upiRef: null, status: 'matched', pairedId: 'n-2' }),
      sms('n-9', { source: 'notification', app: 'gpay', upiRef: null, status: 'matched', pairedId: 's9' }),
    ];
    it.each<{ case: string; ids: string[]; expected: string[] }>([
      { case: 'no ids: nothing', ids: [], expected: [] },
      { case: 'an unknown id: nothing', ids: ['nope'], expected: [] },
      { case: 'a lone signal: itself', ids: ['a'], expected: ['a'] },
      { case: 'a pair from either side', ids: ['s2'], expected: ['n-2', 's2'] },
      { case: 'three signals from the one linked the other way', ids: ['n-1'], expected: ['e-1', 'n-1', 's1'] },
      { case: 'three signals from the third', ids: ['e-1'], expected: ['e-1', 'n-1', 's1'] },
      { case: 'two payments at once, ordered by id', ids: ['a', 'n-2', 's1'], expected: ['a', 'e-1', 'n-1', 'n-2', 's1', 's2'] },
      { case: 'a signal linked to one not saved: the signals that exist', ids: ['n-9'], expected: ['n-9'] },
      { case: 'the same payment asked by every member: each signal once', ids: ['s1', 'e-1', 'n-1', 's1'], expected: ['e-1', 'n-1', 's1'] },
    ])('$case', async ({ ids, expected }) => {
      const repos = await seeded();
      for (const row of rows) await repos.sms.insert(row, NOW);
      expect((await repos.sms.listLinked(ids)).map((s) => s.id)).toEqual(expected);
    });
  });

  // SPEC.md section 5, new account found: Track places a held debit. The scan plans it again, and
  // the first write for it replaces the held row. A row in any other status is never replaced.
  describe(`${name}: a held row is replaced`, () => {
    const ACCOUNT = { bankId: 'hdfc', accountLast4: '1234' } as const;
    const held = (over: Partial<PaymentSignal> = {}) => sms('s1', { status: 'held', ...ACCOUNT, ...over });
    const notif = (over: Partial<PaymentSignal> = {}) =>
      sms('n-1', { source: 'notification', app: 'gpay', sender: 'GPay', upiRef: null, payeeUpiId: null, receivedAt: '2026-12-20T04:27:00.000Z', ...over });
    const ADDED = entry('added', { source: 'notification', verification: 'notification', amount: 20000, upiRef: null, merchantUpiId: null, smsId: 'n-1' });
    const ATTACH = { verification: 'sms', upiRef: REF, merchantUpiId: 'tea@okaxis' } as const;

    it.each<{ case: string; saved: PaymentSignal; expected: { written: boolean; row: PaymentSignal } }>([
      { case: 'insert over a held row replaces it', saved: held(), expected: { written: true, row: sms('s1', ACCOUNT) } },
      { case: 'insert over an ignored row writes nothing', saved: held({ status: 'ignored' }), expected: { written: false, row: held({ status: 'ignored' }) } },
      { case: 'insert over a To review row writes nothing', saved: held({ status: 'unassigned' }), expected: { written: false, row: held({ status: 'unassigned' }) } },
    ])('$case', async ({ saved, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(saved, NOW);
      await expect(repos.sms.insert(sms('s1', ACCOUNT), NOW)).resolves.toBe(expected.written);
      expect(await repos.sms.get('s1')).toEqual(expected.row);
    });

    it('insertMatched over a held row replaces it and confirms the payment', async () => {
      const repos = await seeded();
      await repos.sms.insert(held(), NOW);
      await expect(repos.sms.insertMatched(sms('s1', { ...ACCOUNT, status: 'matched', entryId: 'pay' }), CONFIRM, 'pending', NOW)).resolves.toBe(true);
      expect(await repos.sms.get('s1')).toEqual(sms('s1', { ...ACCOUNT, status: 'matched', entryId: 'pay' }));
      expect(await repos.entries.get('pay')).toEqual({ ...PENDING, ...CONFIRM });
    });

    it('pair over a held row replaces it; its partner may already point at it', async () => {
      const repos = await seeded();
      await repos.entries.insert(ADDED, NOW);
      await repos.sms.insert(notif({ status: 'assigned', entryId: 'added', pairedId: 's1' }), NOW);
      await repos.sms.insert(held({ pairedId: 'n-1' }), NOW);
      const second = sms('s1', { ...ACCOUNT, status: 'matched', entryId: 'added', pairedId: 'n-1' });
      await expect(repos.sms.pair(second, { upiRef: REF }, { patch: ATTACH, expected: 'confirmed' }, NOW)).resolves.toBe(true);
      expect(await repos.sms.get('s1')).toEqual(second);
      expect(await repos.sms.get('n-1')).toEqual(notif({ status: 'assigned', entryId: 'added', pairedId: 's1', upiRef: REF }));
      expect(await repos.entries.get('added')).toEqual({ ...ADDED, ...ATTACH });
    });

    // Ticket 11: one signal per source in a payment, a placed-again held row included.
    it('pair over a held row joins a payment that has a notification and an email', async () => {
      const repos = await seeded();
      await repos.entries.insert(ADDED, NOW);
      await repos.sms.insert(notif({ status: 'assigned', entryId: 'added', pairedId: 'e-1' }), NOW);
      await repos.sms.insert(sms('e-1', { source: 'email', status: 'matched', entryId: 'added', pairedId: 'n-1' }), NOW);
      await repos.sms.insert(held({ pairedId: 'n-1' }), NOW);
      const second = sms('s1', { ...ACCOUNT, status: 'matched', entryId: 'added', pairedId: 'n-1' });
      await expect(repos.sms.pair(second, {}, null, NOW)).resolves.toBe(true);
      expect(await repos.sms.get('s1')).toEqual(second);
      expect(await repos.sms.get('n-1')).toEqual(notif({ status: 'assigned', entryId: 'added', pairedId: 'e-1' }));
    });

    it('pair over a held row still refuses a payment that already has an SMS', async () => {
      const repos = await seeded();
      await repos.sms.insert(notif({ pairedId: 's0' }), NOW);
      await repos.sms.insert(sms('s0', { status: 'matched', pairedId: 'n-1', upiRef: null }), NOW);
      await repos.sms.insert(held(), NOW);
      await expect(repos.sms.pair(sms('s1', { ...ACCOUNT, status: 'matched', pairedId: 'n-1' }), {}, null, NOW)).rejects.toThrow();
      expect(await repos.sms.get('s1')).toEqual(held());
    });
  });

  describe(`${name}: listReceivedBetween`, () => {
    it.each<{ case: string; from: string; to: string; expected: string[] }>([
      { case: 'bounds are inclusive, oldest first, ties by id', from: '2026-12-20T04:21:00.000Z', to: '2026-12-20T04:41:00.000Z', expected: ['a', 'b', 'c', 'd'] },
      { case: 'a window that holds one signal', from: '2026-12-20T04:30:00.000Z', to: '2026-12-20T04:32:00.000Z', expected: ['b', 'c'] },
      { case: 'one millisecond past each edge leaves the edge signals out', from: '2026-12-20T04:21:00.001Z', to: '2026-12-20T04:40:59.999Z', expected: ['b', 'c'] },
      { case: 'an empty window is empty', from: '2026-12-20T05:00:00.000Z', to: '2026-12-20T06:00:00.000Z', expected: [] },
    ])('$case', async ({ from, to, expected }) => {
      const repos = await seeded();
      await repos.sms.insert(sms('d', { receivedAt: '2026-12-20T04:41:00.000Z', status: 'ignored' }), NOW);
      await repos.sms.insert(sms('c', { receivedAt: '2026-12-20T04:31:00.000Z' }), NOW);
      await repos.sms.insert(sms('b', { receivedAt: '2026-12-20T04:31:00.000Z', source: 'notification', app: 'gpay' }), NOW);
      await repos.sms.insert(sms('a', { receivedAt: '2026-12-20T04:21:00.000Z' }), NOW);
      expect((await repos.sms.listReceivedBetween(from, to)).map((s) => s.id)).toEqual(expected);
    });
  });
}

import { WALLETS } from '@/repositories/entries/contract';
import { memoryRepositories } from '@/testing/services';
import type { Entry } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal, type MerchantMemory } from '@/types/payments';
import type { MerchantNameMemory } from '@/types/signals';

import { fixedClock } from './clock';
import { sequentialIds } from './ids';
import { LedgerWrites } from './ledger-writes';
import { SignalAssigner } from './signal-assign';

const NOW = '2026-12-20T04:32:00.000Z';
const REF = '612345678901';

function signal(id: string, over: Partial<PaymentSignal> = {}): PaymentSignal {
  return {
    id, receivedAt: '2026-12-20T04:31:00.000Z', sender: 'AX-HDFCBK', amount: 20000, payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea',
    upiRef: REF, status: 'unassigned', entryId: null, source: 'sms', app: null, pairedId: null, ...NO_ORIGIN, ...over,
  };
}
const notif = (id: string, over: Partial<PaymentSignal> = {}) => signal(id, { source: 'notification', app: 'gpay', sender: 'GPay', ...over });
const email = (id: string, over: Partial<PaymentSignal> = {}) =>
  signal(id, { source: 'email', sender: 'HDFC Bank', bankId: 'hdfc', accountLast4: '4321', mailboxId: 'mb1', messageId: id.slice('e-mb1-'.length), ...over });

type Row = {
  case: string;
  saved: PaymentSignal[];
  assign: string;
  learn: boolean;
  /** The memory write rejects. */
  memoryFails?: boolean;
  entry: Partial<Entry>;
  learned: boolean;
  memory: MerchantMemory[];
  names: MerchantNameMemory[];
};

// SPEC.md F3 and section 5, payments made outside bapp: a saved signal becomes a confirmed debit; story 33, memory.
describe('SignalAssigner.assign', () => {
  it.each<Row>([
    {
      case: 'an SMS becomes a confirmed sms debit and its payee UPI ID is remembered',
      saved: [signal('s1')], assign: 's1', learn: true,
      entry: { status: 'confirmed', verification: 'sms', source: 'sms', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 's1', resolvedAt: NOW, periodKey: '2026-12' },
      learned: true, memory: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Sharma Tea' }], names: [],
    },
    {
      case: 'with no payee UPI ID, the payee name is remembered',
      saved: [notif('n-1', { payeeUpiId: null, upiRef: null })], assign: 'n-1', learn: true,
      entry: { verification: 'notification', source: 'notification', merchantUpiId: null, merchantName: 'Sharma Tea' },
      learned: true, memory: [], names: [{ nameKey: 'sharma tea', walletId: 'food', lastName: 'Sharma Tea' }],
    },
    {
      case: 'with neither payee UPI ID nor name, nothing is remembered',
      saved: [notif('n-1', { payeeUpiId: null, payeeName: null, upiRef: null })], assign: 'n-1', learn: true,
      entry: { merchantUpiId: null, merchantName: null }, learned: false, memory: [], names: [],
    },
    {
      case: 'without learn, nothing is remembered',
      saved: [signal('s1')], assign: 's1', learn: false,
      entry: { verification: 'sms' }, learned: false, memory: [], names: [],
    },
    {
      case: 'memory is a hint: its write failing keeps the entry and reports nothing learned',
      saved: [signal('s1')], assign: 's1', learn: true, memoryFails: true,
      entry: { verification: 'sms', smsId: 's1' }, learned: false, memory: [], names: [],
    },
    {
      case: 'duplicate rule: a notification paired with an SMS takes sms verification and the missing reference and UPI ID',
      saved: [signal('s1', { status: 'matched', payeeName: null, pairedId: 'n-1' }), notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 's1' })],
      assign: 'n-1', learn: true,
      entry: { verification: 'sms', source: 'notification', merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', upiRef: REF, smsId: 'n-1' },
      learned: true, memory: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Sharma Tea' }], names: [],
    },
    // SPEC.md F3: the debit is verified by the signal's source, `email` for a bank email.
    {
      case: 'a bank email becomes a confirmed email debit',
      saved: [email('e-mb1-m1')], assign: 'e-mb1-m1', learn: true,
      entry: { status: 'confirmed', verification: 'email', source: 'email', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'e-mb1-m1' },
      learned: true, memory: [{ upiId: 'tea@okaxis', walletId: 'food', lastName: 'Sharma Tea' }], names: [],
    },
    {
      case: 'duplicate rule: a notification paired with a bank email takes email verification and the reference',
      saved: [email('e-mb1-m1', { status: 'matched', pairedId: 'n-1' }), notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 'e-mb1-m1' })],
      assign: 'n-1', learn: false,
      entry: { verification: 'email', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'n-1' },
      learned: false, memory: [], names: [],
    },
    {
      case: 'duplicate rule: an SMS paired with a bank email keeps sms verification (equal strength)',
      saved: [email('e-mb1-m1', { status: 'matched', pairedId: 's1' }), signal('s1', { pairedId: 'e-mb1-m1' })],
      assign: 's1', learn: false,
      entry: { verification: 'sms', source: 'sms', upiRef: REF, smsId: 's1' },
      learned: false, memory: [], names: [],
    },
    // Ticket 11: three signals for one payment. The first bank signal to arrive sets verification;
    // a missing reference or payee comes from any linked signal.
    {
      case: 'three signals: a notification takes sms from the earlier SMS and the reference and UPI ID from the email',
      saved: [
        notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 's1' }),
        signal('s1', { status: 'matched', payeeUpiId: null, upiRef: null, pairedId: 'n-1' }),
        email('e-mb1-m1', { status: 'matched', receivedAt: '2026-12-20T04:31:30.000Z', pairedId: 's1' }),
      ],
      assign: 'n-1', learn: false,
      entry: { verification: 'sms', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'n-1' },
      learned: false, memory: [], names: [],
    },
    {
      case: 'three signals: a notification takes email from the earlier email',
      saved: [
        notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 's1' }),
        signal('s1', { status: 'matched', receivedAt: '2026-12-20T04:31:30.000Z', pairedId: 'n-1' }),
        email('e-mb1-m1', { status: 'matched', pairedId: 'n-1' }),
      ],
      assign: 'n-1', learn: false,
      entry: { verification: 'email', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF },
      learned: false, memory: [], names: [],
    },
  ])('$case', async ({ saved, assign, learn, memoryFails, entry, learned, memory, names }) => {
    const repos = memoryRepositories();
    const deps = { clock: fixedClock(NOW), ids: sequentialIds() };
    for (const w of WALLETS) await repos.wallets.insert(w, NOW);
    for (const s of saved) await repos.paymentSignals.insert(s, NOW);
    if (memoryFails) {
      repos.merchants.upsert = () => Promise.reject(new Error('disk full'));
      repos.merchants.upsertName = () => Promise.reject(new Error('disk full'));
    }
    const assigner = new SignalAssigner(repos, new LedgerWrites(repos, deps), deps);
    const sms = saved.find((s) => s.id === assign)!;

    const result = await assigner.assign(sms, WALLETS[0], learn);

    expect(result.entry).toMatchObject({ walletId: 'food', kind: 'debit', amount: 20000, occurredAt: sms.receivedAt, ...entry });
    expect(result.learned).toBe(learned);
    expect(await repos.entries.get(result.entry.id)).toEqual(result.entry);
    expect(await repos.paymentSignals.get(assign)).toMatchObject({ status: 'assigned', entryId: result.entry.id });
    expect(await repos.merchants.list()).toEqual(memory);
    expect(await repos.merchants.listNames()).toEqual(names);
  });
});

import { WALLETS } from '@/repositories/entries/contract';
import { memoryRepositories } from '@/testing/services';
import type { Entry } from '@/types/ledger';
import { NO_ORIGIN, type PaymentSignal } from '@/types/payments';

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
  entry: Partial<Entry>;
};

// SPEC.md F3 and section 5, payments made outside bapp: a saved signal becomes a confirmed debit. Nothing is remembered.
describe('SignalAssigner.assign', () => {
  it.each<Row>([
    {
      case: 'an SMS becomes a confirmed sms debit',
      saved: [signal('s1')], assign: 's1',
      entry: { status: 'confirmed', verification: 'sms', source: 'sms', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 's1', resolvedAt: NOW, periodKey: '2026-12' },
    },
    {
      case: 'duplicate rule: a notification paired with an SMS takes sms verification and the missing reference and UPI ID',
      saved: [signal('s1', { status: 'matched', payeeName: null, pairedId: 'n-1' }), notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 's1' })],
      assign: 'n-1',
      entry: { verification: 'sms', source: 'notification', merchantUpiId: 'tea@okaxis', merchantName: 'Sharma Tea', upiRef: REF, smsId: 'n-1' },
    },
    // SPEC.md F3: the debit is verified by the signal's source, `email` for a bank email.
    {
      case: 'a bank email becomes a confirmed email debit',
      saved: [email('e-mb1-m1')], assign: 'e-mb1-m1',
      entry: { status: 'confirmed', verification: 'email', source: 'email', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'e-mb1-m1' },
    },
    {
      case: 'duplicate rule: a notification paired with a bank email takes email verification and the reference',
      saved: [email('e-mb1-m1', { status: 'matched', pairedId: 'n-1' }), notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 'e-mb1-m1' })],
      assign: 'n-1',
      entry: { verification: 'email', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'n-1' },
    },
    {
      case: 'duplicate rule: an SMS paired with a bank email keeps sms verification (equal strength)',
      saved: [email('e-mb1-m1', { status: 'matched', pairedId: 's1' }), signal('s1', { pairedId: 'e-mb1-m1' })],
      assign: 's1',
      entry: { verification: 'sms', source: 'sms', upiRef: REF, smsId: 's1' },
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
      assign: 'n-1',
      entry: { verification: 'sms', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF, smsId: 'n-1' },
    },
    {
      case: 'three signals: a notification takes email from the earlier email',
      saved: [
        notif('n-1', { payeeUpiId: null, upiRef: null, pairedId: 's1' }),
        signal('s1', { status: 'matched', receivedAt: '2026-12-20T04:31:30.000Z', pairedId: 'n-1' }),
        email('e-mb1-m1', { status: 'matched', pairedId: 'n-1' }),
      ],
      assign: 'n-1',
      entry: { verification: 'email', source: 'notification', merchantUpiId: 'tea@okaxis', upiRef: REF },
    },
  ])('$case', async ({ saved, assign, entry }) => {
    const repos = memoryRepositories();
    const deps = { clock: fixedClock(NOW), ids: sequentialIds() };
    for (const w of WALLETS) await repos.wallets.insert(w, NOW);
    for (const s of saved) await repos.paymentSignals.insert(s, NOW);
    const assigner = new SignalAssigner(repos, new LedgerWrites(repos, deps), deps);
    const sms = saved.find((s) => s.id === assign)!;

    const result = await assigner.assign(sms, WALLETS[0]);

    expect(result).toMatchObject({ walletId: 'food', kind: 'debit', amount: 20000, occurredAt: sms.receivedAt, ...entry });
    expect(await repos.entries.get(result.id)).toEqual(result);
    expect(await repos.paymentSignals.get(assign)).toMatchObject({ status: 'assigned', entryId: result.id });
  });
});

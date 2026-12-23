import type { ReadSignal, SignalSource } from '@/types/signals';

import { mergePast } from './merge';

const T0 = Date.parse('2026-12-10T05:00:00.000Z');
const MIN = 60_000;
const at = (ms: number) => new Date(T0 + ms).toISOString();

const signal = (source: SignalSource, id: string, over: Partial<ReadSignal> = {}): ReadSignal => ({
  id, source, app: null, sender: 'HDFC Bank', receivedAt: at(0), amount: 20000, payeeName: null, payeeUpiId: null, upiRef: null,
  bankId: 'hdfc', accountLast4: '4321', mailboxId: source === 'email' ? 'mb1' : null, messageId: source === 'email' ? id : null, ...over,
});
const sms = (id: string, over: Partial<ReadSignal> = {}) => signal('sms', id, over);
const email = (id: string, over: Partial<ReadSignal> = {}) => signal('email', id, over);

// SPEC.md section 7, F1: the same payment from bank SMS and bank email counts once.
describe('mergePast', () => {
  it.each<{ case: string; lists: ReadSignal[][]; expected: string[] }>([
    { case: 'nothing read', lists: [], expected: [] },
    { case: 'one source is kept as it is', lists: [[sms('s1'), sms('s2')]], expected: ['s1', 's2'] },
    { case: 'equal reference, days apart', lists: [[sms('s1', { upiRef: '1' })], [email('e1', { upiRef: '1', receivedAt: at(2 * 24 * 60 * MIN) })]], expected: ['s1'] },
    { case: 'no reference, exactly 10 minutes apart', lists: [[sms('s1')], [email('e1', { receivedAt: at(10 * MIN) })]], expected: ['s1'] },
    { case: 'no reference, past 10 minutes', lists: [[sms('s1')], [email('e1', { receivedAt: at(10 * MIN + 1) })]], expected: ['s1', 'e1'] },
    { case: 'different references', lists: [[sms('s1', { upiRef: '1' })], [email('e1', { upiRef: '2' })]], expected: ['s1', 'e1'] },
    { case: 'different amounts', lists: [[sms('s1')], [email('e1', { amount: 20001 })]], expected: ['s1', 'e1'] },
    { case: 'two equal payments, one email: one to one', lists: [[sms('s1'), sms('s2', { receivedAt: at(MIN) })], [email('e1')]], expected: ['s1', 's2'] },
    { case: 'one SMS, two equal emails: the second is its own payment', lists: [[sms('s1')], [email('e1', { upiRef: '1' }), email('e2', { upiRef: '2', receivedAt: at(MIN) })]], expected: ['s1', 'e2'] },
    {
      case: 'the equal reference wins over an earlier one near in time',
      lists: [[sms('s1'), sms('s2', { upiRef: '7', receivedAt: at(MIN) })], [email('e1', { upiRef: '7' }), email('e2', { upiRef: '8' })]],
      expected: ['s1', 's2'],
    },
    { case: 'no reference, different accounts: two payments', lists: [[sms('s1')], [email('e1', { bankId: 'icici', accountLast4: '9999' })]], expected: ['s1', 'e1'] },
    { case: 'no reference, one names no account', lists: [[sms('s1', { accountLast4: null })], [email('e1')]], expected: ['s1'] },
    { case: 'equal reference wins over the account', lists: [[sms('s1', { upiRef: '1' })], [email('e1', { upiRef: '1', accountLast4: '9999' })]], expected: ['s1'] },
    {
      case: 'three equal payments 9 minutes apart, emails newest first as Gmail lists them',
      lists: [[sms('s1'), sms('s2', { receivedAt: at(9 * MIN) }), sms('s3', { receivedAt: at(18 * MIN) })], [email('e3', { receivedAt: at(18 * MIN) }), email('e2', { receivedAt: at(9 * MIN) }), email('e1')]],
      expected: ['s1', 's2', 's3'],
    },
    { case: 'the same alert in two mailboxes', lists: [[email('e1', { upiRef: '1' }), email('e2', { upiRef: '1', mailboxId: 'mb2' })]], expected: ['e1'] },
  ])('$case', ({ lists, expected }) => {
    expect(mergePast(lists).map((s) => s.id)).toEqual(expected);
  });

  it('fills what the kept one is missing from its pair', () => {
    const [merged] = mergePast([[sms('s1', { payeeName: 'SWIGGY' })], [email('e1', { payeeName: 'Bundl', payeeUpiId: 'swiggy@ybl', upiRef: '9' })]]);
    expect(merged).toMatchObject({ id: 's1', payeeName: 'SWIGGY', payeeUpiId: 'swiggy@ybl', upiRef: '9' });
  });
});

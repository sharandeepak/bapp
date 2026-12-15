import type { CardAccess, CardRequest } from '@/types/payments';

import { MemoryWalletCardRepository } from './memory';

const REQUEST: CardRequest = {
  signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAt: '2026-12-20T04:00:00.000Z', sourceLabel: null, bankId: 'hdfc', accountLast4: '4321',
};

const SECOND: CardRequest = { ...REQUEST, signalId: 's2', upiRef: '612345678902', signalAt: '2026-12-20T04:05:00.000Z' };

// The fake follows the WalletCardRepository contract that NativeWalletCardRepository keeps.
describe('MemoryWalletCardRepository.show', () => {
  it.each<{ case: string; access: CardAccess; requests: CardRequest[]; expected: number; batches: CardRequest[][] }>([
    { case: 'queues one when the card is ready', access: 'ready', requests: [REQUEST], expected: 1, batches: [[REQUEST]] },
    { case: 'queues two in one call, in the order given', access: 'ready', requests: [REQUEST, SECOND], expected: 2, batches: [[REQUEST, SECOND]] },
    { case: 'stays shut without overlay access', access: 'needs-overlay', requests: [REQUEST], expected: 0, batches: [[REQUEST]] },
    { case: 'stays shut where the card does not exist', access: 'unavailable', requests: [REQUEST], expected: 0, batches: [[REQUEST]] },
    { case: 'an empty list sends nothing', access: 'ready', requests: [], expected: 0, batches: [] },
  ])('$case', async ({ access, requests, expected, batches }) => {
    const repo = new MemoryWalletCardRepository(access);
    await expect(repo.show(requests)).resolves.toBe(expected);
    expect(repo.batches).toEqual(batches);
    expect(repo.shown).toEqual(batches.flat());
  });

  it.each<{ case: string; signalAt: string }>([
    { case: 'a bad signal time throws', signalAt: 'not a time' },
    { case: 'an empty signal time throws', signalAt: '' },
    { case: 'the epoch itself throws', signalAt: '1970-01-01T00:00:00.000Z' },
  ])('$case, as native does, and records nothing', async ({ signalAt }) => {
    const repo = new MemoryWalletCardRepository('ready');
    await expect(repo.show([SECOND, { ...REQUEST, signalAt }])).rejects.toThrow('signal s1 has no valid time');
    expect(repo.shown).toEqual([]);
  });
});

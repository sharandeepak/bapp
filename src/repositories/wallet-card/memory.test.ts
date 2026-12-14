import type { CardAccess, CardRequest } from '@/types/payments';

import { MemoryWalletCardRepository } from './memory';

const REQUEST: CardRequest = {
  signalId: 's1', source: 'sms', amount: 20000, upiRef: '612345678901', payeeUpiId: 'tea@okaxis', payeeName: 'Sharma Tea', signalAt: '2026-12-20T04:00:00.000Z', sourceLabel: null, bankId: 'hdfc', accountLast4: '4321',
};

// The fake follows the WalletCardRepository contract that NativeWalletCardRepository keeps.
describe('MemoryWalletCardRepository.show', () => {
  it.each<{ case: string; access: CardAccess; expected: boolean }>([
    { case: 'opens when the card is ready', access: 'ready', expected: true },
    { case: 'stays shut without overlay access', access: 'needs-overlay', expected: false },
    { case: 'stays shut where the card does not exist', access: 'unavailable', expected: false },
  ])('$case', async ({ access, expected }) => {
    const repo = new MemoryWalletCardRepository(access);
    await expect(repo.show(REQUEST)).resolves.toBe(expected);
    expect(repo.shown).toEqual([REQUEST]);
  });

  it.each<{ case: string; signalAt: string }>([
    { case: 'a bad signal time throws', signalAt: 'not a time' },
    { case: 'an empty signal time throws', signalAt: '' },
    { case: 'the epoch itself throws', signalAt: '1970-01-01T00:00:00.000Z' },
  ])('$case, as native does, and records nothing', async ({ signalAt }) => {
    const repo = new MemoryWalletCardRepository('ready');
    await expect(repo.show({ ...REQUEST, signalAt })).rejects.toThrow('signal s1 has no valid time');
    expect(repo.shown).toEqual([]);
  });
});

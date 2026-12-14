import { accountQuestionId, answerFromTap } from './answer';

const DATA = { kind: 'new-account', bankId: 'hdfc', last4: '5678' };

// SPEC.md section 5, new account found: Track and Ignore on the notification answer the question.
describe('answerFromTap', () => {
  it.each<{ case: string; action: string; data: Record<string, unknown> | null; expected: ReturnType<typeof answerFromTap> }>([
    { case: 'Track', action: 'track', data: DATA, expected: { bankId: 'hdfc', last4: '5678', state: 'tracked' } },
    { case: 'Ignore', action: 'ignore', data: DATA, expected: { bankId: 'hdfc', last4: '5678', state: 'ignored' } },
    { case: 'a tap on the notification itself answers nothing', action: 'expo.modules.notifications.actions.DEFAULT', data: DATA, expected: null },
    { case: 'another notification answers nothing', action: 'track', data: { kind: 'other', bankId: 'hdfc', last4: '5678' }, expected: null },
    { case: 'no data answers nothing', action: 'track', data: null, expected: null },
    { case: 'an account with no last four answers nothing', action: 'track', data: { kind: 'new-account', bankId: 'hdfc' }, expected: null },
  ])('$case', ({ action, data, expected }) => {
    expect(answerFromTap(action, data)).toEqual(expected);
  });
});

describe('accountQuestionId', () => {
  it('one id per account, so a second post replaces the first', () => {
    expect(accountQuestionId({ bankId: 'hdfc', last4: '5678' })).toBe('new-account-hdfc-5678');
    expect(accountQuestionId({ bankId: 'sbi', last4: '5678' })).not.toBe(accountQuestionId({ bankId: 'hdfc', last4: '5678' }));
  });
});

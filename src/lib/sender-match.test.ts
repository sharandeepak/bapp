// Ticket 17, faster email detection (.scratch/bank-email/spec.md, fetch triggers): the notification
// listener reads only the sender name of a Gmail app notification and asks for a fetch when it
// names a supported bank. The contract rows are shared with the Kotlin copy in the listener.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { senderKey, senderMatches } from './sender-match';

type Contract = { names: string[]; rows: { case: string; title: string; expected: boolean }[] };
const contract = JSON.parse(readFileSync(join(__dirname, '../../modules/sms-inbox/contract/gmail-senders.json'), 'utf8')) as Contract;

describe('gmail-senders.json: senderMatches', () => {
  it.each(contract.rows)('$case', ({ title, expected }) => {
    expect(senderMatches(title, contract.names)).toBe(expected);
  });
});

describe('senderMatches: no names', () => {
  it.each<{ case: string; title: string | null; names: string[]; expected: boolean }>([
    { case: 'no supported bank: nothing matches', title: 'HDFC Bank InstaAlerts', names: [], expected: false },
    { case: 'a blank name never matches everything', title: 'HDFC Bank', names: ['  '], expected: false },
    { case: 'a notification with no title', title: null, names: ['HDFC Bank'], expected: false },
  ])('$case', ({ title, names, expected }) => {
    expect(senderMatches(title, names)).toBe(expected);
  });
});

describe('senderKey', () => {
  it.each<{ case: string; text: string; expected: string }>([
    { case: 'lower case, one space between words', text: 'HDFC  Bank', expected: 'hdfc bank' },
    { case: 'punctuation is a space', text: 'Punjab & Sind Bank', expected: 'punjab sind bank' },
    { case: 'leading and trailing spaces dropped', text: '  ICICI Bank ', expected: 'icici bank' },
    { case: 'empty', text: '', expected: '' },
  ])('$case', ({ text, expected }) => {
    expect(senderKey(text)).toBe(expected);
  });
});

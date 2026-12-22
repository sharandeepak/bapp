// Ticket 17, faster email detection: the sender names the listener matches.
import type { BankProfile } from '@/types/mail';

import { senderMatches } from '@/lib/sender-match';

import { BANK_PROFILES } from './bank-profiles';
import { gmailSenderNames } from './gmail-trigger';

const profile = (id: string, name: string, senderNames?: string[]): BankProfile => ({ id, name, senders: [`alerts@${id}.bank.in`], subjectWords: ['UPI'], ...(senderNames ? { senderNames } : {}) });

// Spec: "matches against supported banks". A bank's sender names default to its display name.
describe('gmailSenderNames', () => {
  it.each<{ case: string; profiles: BankProfile[]; expected: string[] }>([
    { case: 'no supported bank', profiles: [], expected: [] },
    { case: 'the display name, as a key', profiles: [profile('hdfc', 'HDFC Bank')], expected: ['hdfc bank'] },
    { case: 'a profile that lists its Gmail sender names uses those', profiles: [profile('sbi', 'State Bank of India', ['SBI', 'State Bank of India'])], expected: ['sbi', 'state bank of india'] },
    { case: 'the same name twice is listed once', profiles: [profile('a', 'HDFC Bank'), profile('b', 'HDFC  bank')], expected: ['hdfc bank'] },
    { case: 'a blank name is left out', profiles: [profile('x', 'HDFC Bank', ['  ', 'HDFC Bank'])], expected: ['hdfc bank'] },
  ])('$case', ({ profiles, expected }) => {
    expect(gmailSenderNames(profiles)).toEqual(expected);
  });
});

// SPEC.md section 5, beta banks: a Gmail notification from any of the 15 banks asks for a fetch.
describe('gmailSenderNames with the shipped profiles', () => {
  it.each<{ title: string; expected: boolean }>([
    { title: 'HDFC Bank InstaAlerts', expected: true },
    { title: 'SBI Alerts', expected: true },
    { title: 'State Bank of India', expected: true },
    { title: 'Punjab National Bank', expected: true },
    { title: 'Canara Bank', expected: true },
    { title: 'Kotak Mahindra Bank', expected: true },
    { title: 'IDFC FIRST Bank', expected: true },
    { title: 'Union Bank of India', expected: true },
    { title: 'Ravi Kotak', expected: false },
    { title: 'UCO Bank', expected: false },
  ])('$title: $expected', ({ title, expected }) => {
    expect(senderMatches(title, gmailSenderNames(BANK_PROFILES))).toBe(expected);
  });
});

import type { MailQuery } from '@/types/mail';

import { gmailSearches, MAX_SENDER_TERMS } from './gmail-query';

/** 2026-12-14T05:00:00Z in epoch seconds: Gmail reads `after:` as epoch seconds when given a number. */
const AFTER = '2026-12-14T05:00:00.000Z';
const AFTER_S = 1797224400;
const senders = (n: number) => Array.from({ length: n }, (_, i) => `alerts${i + 1}@bank${i + 1}.bank.in`);
const from = (list: string[]) => `from:(${list.join(' OR ')})`;

// .scratch/bank-email/spec.md, mail access interface and "A search holds at most about 25 sender
// terms": the neutral query becomes Gmail search syntax, split into several searches when longer.
describe('gmailSearches', () => {
  it.each<{ case: string; query: MailQuery; expected: string[] }>([
    {
      case: 'one bank: its old and new sender, subject words, after the time',
      query: { senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'], subjectWords: ['UPI', 'debited'], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.bank.in OR alerts@hdfcbank.net) subject:(UPI OR debited) after:${AFTER_S}`],
    },
    {
      case: 'no subject words: no subject clause',
      query: { senders: ['alerts@hdfcbank.bank.in'], subjectWords: [], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.bank.in) after:${AFTER_S}`],
    },
    {
      case: 'a subject phrase with a space is quoted',
      query: { senders: ['alerts@hdfcbank.bank.in'], subjectWords: ['UPI txn', 'debited'], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.bank.in) subject:("UPI txn" OR debited) after:${AFTER_S}`],
    },
    {
      case: 'a subject word with search characters is quoted, and its own quotes dropped',
      query: { senders: ['alerts@hdfcbank.bank.in'], subjectWords: ['a/c:', 'say "hi"'], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.bank.in) subject:("a/c:" OR "say hi") after:${AFTER_S}`],
    },
    {
      case: 'a subject word that Gmail would read as an operator is quoted',
      query: { senders: ['alerts@hdfcbank.bank.in'], subjectWords: ['-debit', '+UPI', 'OR', 'AND', 'or'], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.bank.in) subject:("-debit" OR "+UPI" OR "OR" OR "AND") after:${AFTER_S}`],
    },
    {
      case: 'after a time with milliseconds: rounded down to the second',
      query: { senders: ['alerts@hdfcbank.bank.in'], subjectWords: [], receivedAfter: '2026-12-14T05:00:00.999Z' },
      expected: [`from:(alerts@hdfcbank.bank.in) after:${AFTER_S}`],
    },
    {
      case: 'the same sender twice, any case: once, lower case',
      query: { senders: ['Alerts@HDFCBank.net', 'alerts@hdfcbank.net', ' '], subjectWords: ['UPI', 'upi'], receivedAfter: AFTER },
      expected: [`from:(alerts@hdfcbank.net) subject:(UPI) after:${AFTER_S}`],
    },
    {
      case: 'exactly 25 senders: one search',
      query: { senders: senders(MAX_SENDER_TERMS), subjectWords: ['debited'], receivedAfter: AFTER },
      expected: [`${from(senders(25))} subject:(debited) after:${AFTER_S}`],
    },
    {
      case: '26 senders: two searches, 25 and 1, each with the subject words and time',
      query: { senders: senders(26), subjectWords: ['debited'], receivedAfter: AFTER },
      expected: [`${from(senders(25))} subject:(debited) after:${AFTER_S}`, `${from(senders(26).slice(25))} subject:(debited) after:${AFTER_S}`],
    },
    {
      case: 'many banks (60 senders): three searches',
      query: { senders: senders(60), subjectWords: [], receivedAfter: AFTER },
      expected: [`${from(senders(60).slice(0, 25))} after:${AFTER_S}`, `${from(senders(60).slice(25, 50))} after:${AFTER_S}`, `${from(senders(60).slice(50))} after:${AFTER_S}`],
    },
    // .scratch/bank-email/spec.md, finding banks with unknown senders: a domain is a sender term,
    // so `from:bank.in` asks for any address under `.bank.in` (to confirm on a real inbox).
    {
      case: 'a sender domain joins the senders, lower case',
      query: { senders: ['cbsalerts.sbi@alerts.sbi.bank.in'], senderDomains: ['Bank.in'], subjectWords: ['debited'], receivedAfter: AFTER },
      expected: [`from:(cbsalerts.sbi@alerts.sbi.bank.in OR bank.in) subject:(debited) after:${AFTER_S}`],
    },
    {
      case: 'a sender domain alone',
      query: { senders: [], senderDomains: ['bank.in'], subjectWords: ['debited'], receivedAfter: AFTER },
      expected: [`from:(bank.in) subject:(debited) after:${AFTER_S}`],
    },
    {
      case: 'a leading @ or dot on a domain is dropped',
      query: { senders: [], senderDomains: ['@bank.in', '.bank.in'], subjectWords: [], receivedAfter: AFTER },
      expected: [`from:(bank.in) after:${AFTER_S}`],
    },
    {
      case: '25 senders and a domain: the domain counts as a sender term, so two searches',
      query: { senders: senders(25), senderDomains: ['bank.in'], subjectWords: [], receivedAfter: AFTER },
      expected: [`${from(senders(25))} after:${AFTER_S}`, `from:(bank.in) after:${AFTER_S}`],
    },
    {
      case: 'no senders: no search, so bapp never searches the whole mailbox',
      query: { senders: [], subjectWords: ['debited'], receivedAfter: AFTER },
      expected: [],
    },
  ])('$case', ({ query, expected }) => {
    expect(gmailSearches(query)).toEqual(expected);
  });
});

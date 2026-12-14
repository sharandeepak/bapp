// .scratch/bank-email/spec.md, mail access interface: the Gmail implementation turns the neutral
// query into Gmail search syntax, and splits a long sender list into several searches.
import type { MailQuery } from '@/types/mail';

/** A search holds at most about 25 sender terms (spec, bank profiles and parsers). */
export const MAX_SENDER_TERMS = 25;

/**
 * Gmail reads a bare word as one term; anything else is quoted. A leading `-` or `+` would be an
 * operator (exclude, exact word), and so would `OR` and `AND`, so those are quoted too. Gmail has no
 * escape for a quote, so quotes are dropped.
 */
const term = (word: string) => {
  const clean = word.replace(/"/g, '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9@._+-]*$/.test(clean) && clean !== 'OR' && clean !== 'AND' ? clean : `"${clean}"`;
};

const unique = (values: string[], key: (v: string) => string) => {
  const seen = new Set<string>();
  return values.filter((v) => {
    const k = key(v);
    if (k === '' || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * Gmail `q` strings for `query`: emails from any sender or sender domain, with a subject holding
 * any subject word, received after the time (epoch seconds, so the time zone never shifts it). A
 * domain is a bare `from:` term (`bank.in`). Google's operator page shows `from:` only with a name
 * or a full address and says nothing on domains (support.google.com/mail/answer/7190), so whether
 * it matches `alerts@canarabank.bank.in` is checked on a real inbox. One string per 25 sender
 * terms. No senders means no search: bapp never lists the whole mailbox.
 */
export function gmailSearches(query: MailQuery): string[] {
  const senders = unique(
    [...query.senders, ...(query.senderDomains ?? []).map((d) => d.trim().replace(/^[@.]+/, ''))].map((s) => s.trim().toLowerCase()),
    (s) => s,
  );
  const words = unique(
    query.subjectWords.map((w) => w.replace(/"/g, '').trim()),
    (w) => w.toLowerCase(),
  );
  const subject = words.length > 0 ? ` subject:(${words.map(term).join(' OR ')})` : '';
  const after = ` after:${Math.floor(Date.parse(query.receivedAfter) / 1000)}`;
  const searches: string[] = [];
  for (let i = 0; i < senders.length; i += MAX_SENDER_TERMS) {
    searches.push(`from:(${senders.slice(i, i + MAX_SENDER_TERMS).join(' OR ')})${subject}${after}`);
  }
  return searches;
}

// SPEC.md section 5, bank email privacy, and .scratch/bank-email/spec.md, mail sync step 5:
// unreadable alerts are counted per bank, and the newest one per bank is kept as a masked sample for
// "Share sample". Pure: no storage, no clock. Nothing else from an email is ever kept.
import type { BankProfile, MailMessage, UnreadableEmails, UnreadableSample } from '@/types/mail';

/** How many message keys per bank are kept to skip an alert read again. Covers far more than one overlap window. */
export const SEEN_KEEP = 100;

/** Every decimal digit in any script. Amounts, account numbers, references and phone numbers all become "#". */
const DIGIT = /\p{Nd}/gu;
const mask = (text: string) => text.replace(DIGIT, '#');

/** An unreadable alert found by one fetch. `key` is `<mailbox>/<message>`: ids, never email text. */
export type UnreadableFound = { bankId: string; key: string; sample: UnreadableSample };

/** The one part of an unreadable email bapp keeps: the bank's sender address, and subject and body with every digit masked. */
export function maskedSample(message: Pick<MailMessage, 'from' | 'subject' | 'body'>): UnreadableSample {
  const from = (/<([^>]+)>/.exec(message.from)?.[1] ?? message.from).trim().toLowerCase();
  return { from, subject: mask(message.subject), body: mask(message.body) };
}

/** Adds what a fetch found. An alert whose key was seen before is not counted again. The newest sample per bank wins. */
export function recordUnreadable(store: UnreadableEmails, found: readonly UnreadableFound[]): UnreadableEmails {
  const next: UnreadableEmails = { ...store };
  for (const { bankId, key, sample } of found) {
    const bank = next[bankId];
    if (bank?.seen.includes(key)) continue;
    next[bankId] = { count: (bank?.count ?? 0) + 1, seen: [...(bank?.seen ?? []), key].slice(-SEEN_KEEP), sample };
  }
  return next;
}

/** The Payment detection row: "3 bank emails couldn't be read", or null when there are none. */
export function unreadableView(store: UnreadableEmails): { count: number; line: string } | null {
  const count = Object.values(store).reduce((sum, bank) => sum + bank.count, 0);
  if (count === 0) return null;
  return { count, line: `${count} bank ${count === 1 ? 'email' : 'emails'} couldn't be read` };
}

/** The text Share sample sends: per bank, its name, the count and the masked sample. Null when there is nothing. */
export function unreadableSampleText(store: UnreadableEmails, banks: readonly BankProfile[]): string | null {
  const parts = Object.keys(store)
    .filter((id) => store[id].count > 0)
    .sort()
    .map((id) => {
      const { count, sample } = store[id];
      const name = banks.find((b) => b.id === id)?.name ?? id;
      return `${name}: ${count} couldn't be read\nFrom: ${sample.from}\nSubject: ${sample.subject}\n\n${sample.body}\n`;
    });
  return parts.length === 0 ? null : parts.join('\n');
}

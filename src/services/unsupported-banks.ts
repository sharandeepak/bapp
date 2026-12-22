// .scratch/bank-email/spec.md, "Finding banks with unknown senders": alerts from a bank with no
// profile are counted from their sender alone, never by reading their bodies, and shown as "Found
// alerts from UCO Bank. Not supported yet" with Share sample. Pure: no storage, no clock.
import type { BankProfile, DirectoryBank, MailMessage, UnsupportedBank, UnsupportedBanks } from '@/types/mail';

import { bankForSender, domainOf, senderAddress } from './bank-email-parse';
import { DISCOVERY } from './mail-search-plan';
import { maskedSample } from './unreadable-emails';

/** How many message keys per bank are kept to skip an alert found again. Covers far more than one discovery window. */
export const SEEN_KEEP = 100;

/** One alert the count search found. `key` names the bank (`UnsupportedBanks`); the ids are for Share sample. */
export type UnsupportedFound = { key: string; name: string; mailboxId: string; messageId: string; receivedAt: string };

/** Key suffix for a beta bank's alerts from an address its profile does not list. */
const OTHER_ADDRESS = '-other';

/** "Found alerts from UCO Bank. Not supported yet" and "2 alerts". */
export type UnsupportedBankView = { key: string; name: string; line: string; detail: string };

const within = (domain: string, of: string) => domain === of || domain.endsWith(`.${of}`);

/**
 * The bank an address belongs to when bapp cannot read it, or null. A listed bank's sender or
 * domain names that bank; any other `.bank.in` domain names itself (`saraswat.bank.in`). Null for a
 * supported bank's mail (its offers are not an unknown bank) and for a domain outside `.bank.in`
 * that is not listed, which only a provider's loose match returns. A beta bank's address is
 * unconfirmed, so its mail from another address is counted under its own key: a wrong address
 * shows on Payment detection instead of alerts going missing.
 */
export function unsupportedBank(from: string, profiles: readonly BankProfile[], directory: readonly DirectoryBank[]): { key: string; name: string } | null {
  const address = senderAddress(from);
  const domain = domainOf(address);
  if (domain === '') return null;
  const bank = directory.find((b) => b.senders.some((s) => s.toLowerCase() === address)) ?? directory.find((b) => b.domains.some((d) => within(domain, d)));
  if (bankForSender(from, profiles)) return null;
  if (bank) {
    const profile = profiles.find((p) => p.id === bank.id);
    if (!profile) return { key: bank.id, name: bank.name };
    return profile.beta ? { key: `${profile.id}${OTHER_ADDRESS}`, name: profile.name } : null;
  }
  for (const suffix of DISCOVERY.senderDomains) {
    if (!domain.endsWith(`.${suffix}`)) continue;
    // `alerts.saraswat.bank.in` is the bank `saraswat.bank.in`.
    const name = domain.split('.').slice(-(suffix.split('.').length + 1)).join('.');
    return { key: name, name };
  }
  return null;
}

/** Adds what a discovery found. An alert whose key was seen before is not counted again. The newest alert per bank is kept for Share sample. */
export function recordUnsupported(store: UnsupportedBanks, found: readonly UnsupportedFound[]): UnsupportedBanks {
  const next: UnsupportedBanks = { ...store };
  for (const f of found) {
    const key = `${f.mailboxId}/${f.messageId}`;
    const bank = next[f.key];
    if (bank?.seen.includes(key)) continue;
    const latest = { mailboxId: f.mailboxId, messageId: f.messageId, receivedAt: f.receivedAt };
    next[f.key] = {
      name: f.name,
      count: (bank?.count ?? 0) + 1,
      seen: [...(bank?.seen ?? []), key].slice(-SEEN_KEEP),
      latest: bank && bank.latest.receivedAt >= f.receivedAt ? bank.latest : latest,
    };
  }
  return next;
}

/**
 * The Payment detection rows, one per bank, sorted by name. Empty when none were found. A bank
 * counted before it got a profile has no row: bapp reads its emails now.
 */
export function unsupportedView(store: UnsupportedBanks, profiles: readonly BankProfile[]): UnsupportedBankView[] {
  return Object.entries(store)
    .filter(([key, bank]) => bank.count > 0 && !profiles.some((p) => p.id === key))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([key, { name, count }]) => ({ key, name, line: `Found alerts from ${name}${key.endsWith(OTHER_ADDRESS) ? " at an address bapp doesn't read yet" : '. Not supported yet'}`, detail: `${count} ${count === 1 ? 'alert' : 'alerts'}` }));
}

/** The text Share sample sends for one bank: its name and count, then its newest alert with every digit masked. */
export function unsupportedSampleText(bank: UnsupportedBank, message: Pick<MailMessage, 'from' | 'subject' | 'body'>): string {
  const sample = maskedSample(message);
  return `${bank.name}: ${bank.count} ${bank.count === 1 ? 'alert' : 'alerts'}, not supported yet\nFrom: ${sample.from}\nSubject: ${sample.subject}\n\n${sample.body}\n`;
}

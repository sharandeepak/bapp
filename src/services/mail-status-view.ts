// SPEC.md section 8, Payment detection, and .scratch/bank-email/spec.md, settings: what the Bank
// email section shows. One row per mailbox with when it was last fetched, and the reason when
// fetching is paused by the daily fuse or by back-off.
import type { FetchSkipReason, MailFetchState } from '@/types/fetch';
import type { Mailbox } from '@/types/mail';

import { timeAgo } from './detection-view';
import { backoffActive, FETCH_LIMITS, unitsToday } from './fetch-policy';

/** How many mailboxes can be connected at once. Ticket 14 raises it to two. */
export const MAILBOX_LIMIT = 1;

/** `disconnected`: consent was lost; the row offers Reconnect. Every row offers Remove. */
export type MailboxStatusRow = { id: string; address: string; line: string; disconnected: boolean };
/**
 * `canConnect`: fewer than `MAILBOX_LIMIT` are listed, so "Connect Gmail" shows. `supportedBanks`:
 * names, for the list shown before connecting, and `supportedBanksText` joined (null when none).
 * `connectedAddress`: the first connected mailbox, for onboarding's "Connected: <address>".
 * `reconnectId`: the first disconnected mailbox, which onboarding offers to reconnect.
 * `connectHint`: the Connect row's second line. `backgroundNote` (ticket 15): how bank email is
 * checked with bapp closed, and that a force-stop stops it; null while no mailbox is connected.
 */
export type MailStatusView = {
  mailboxes: MailboxStatusRow[];
  paused: string | null;
  canConnect: boolean;
  supportedBanks: string[];
  supportedBanksText: string | null;
  connectedAddress: string | null;
  reconnectId: string | null;
  connectHint: string;
  backgroundNote: string | null;
};

/**
 * Ticket 15, Payment detection. Android drops a force-stopped app's background work until the app
 * opens again, and bapp cannot tell a force-stop apart from Android holding the work back.
 */
export const BACKGROUND_NOTE =
  'While bapp is closed, bank email is checked every 30 min by day and every 2 hours at night, when Android allows. If you force-stop bapp, checks stop until you open it again.';

const PAUSED: Partial<Record<FetchSkipReason, string>> = {
  fuse: 'Paused: daily limit reached, resumes at midnight',
  backoff: 'Paused: Gmail asked bapp to slow down',
};

/** The text for why fetching is paused, the daily fuse first. Null when no reason pauses every fetch. */
export function pausedText(reasons: FetchSkipReason[]): string | null {
  if (reasons.includes('fuse')) return PAUSED.fuse!;
  if (reasons.includes('backoff')) return PAUSED.backoff!;
  return null;
}

/**
 * Mailboxes in connect order, removed ones left out. 75% of the fuse is not shown: app open and
 * Refresh still fetch. A disconnected mailbox counts toward the limit: Reconnect brings it back.
 */
export function mailStatusView(mailboxes: Mailbox[], state: MailFetchState, now: string, banks: readonly { name: string }[]): MailStatusView {
  const reasons: FetchSkipReason[] = [];
  if (unitsToday(state, now) >= FETCH_LIMITS.dailyFuseUnits) reasons.push('fuse');
  const listed = mailboxes.filter((m) => m.state !== 'removed');
  const backingOff = (id: string) => {
    const backoff = state.mailboxes[id]?.backoff;
    return backoff ? backoffActive(backoff, now) : false;
  };
  if (listed.some((m) => backingOff(m.id))) reasons.push('backoff');
  const names = banks.map((b) => b.name);
  const banksText = names.length > 0 ? names.join(', ') : null;
  return {
    mailboxes: listed.map((m) => {
      if (m.state === 'needs-reconnect') return { id: m.id, address: m.address, line: 'Gmail disconnected', disconnected: true };
      const last = state.mailboxes[m.id]?.lastSuccessAt ?? null;
      return { id: m.id, address: m.address, line: last ? `Last fetched ${timeAgo(last, now)}` : 'Not fetched yet', disconnected: false };
    }),
    paused: pausedText(reasons),
    canConnect: listed.length < MAILBOX_LIMIT,
    supportedBanks: names,
    supportedBanksText: banksText,
    connectedAddress: listed.find((m) => m.state === 'connected')?.address ?? null,
    reconnectId: listed.find((m) => m.state === 'needs-reconnect')?.id ?? null,
    connectHint: banksText ? `Read-only. Supported: ${banksText}` : 'Read-only',
    backgroundNote: listed.some((m) => m.state === 'connected') ? BACKGROUND_NOTE : null,
  };
}

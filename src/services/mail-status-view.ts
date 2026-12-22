// SPEC.md section 8, Payment detection, and .scratch/bank-email/spec.md, settings: what the Bank
// email section shows. One row per mailbox with when it was last fetched, and the reason when
// fetching is paused by the daily fuse or by back-off.
import type { FetchSkipReason, MailFetchState } from '@/types/fetch';
import type { Mailbox } from '@/types/mail';

import { timeAgo } from './detection-view';
import { backoffActive, FETCH_LIMITS, unitsToday } from './fetch-policy';

/** How many mailboxes can be connected at once (spec: up to two, Gmail only at launch). */
export const MAILBOX_LIMIT = 2;

/** `disconnected`: consent was lost; the row offers Reconnect. Every row offers Remove. */
export type MailboxStatusRow = { id: string; address: string; line: string; disconnected: boolean };
/**
 * `canConnect`: fewer than `MAILBOX_LIMIT` are listed, so the Connect row shows, labelled
 * `connectLabel`: "Connect Gmail" with none listed, "Add Gmail account" with one. `supportedBanks`:
 * names, for the list shown before connecting, and `supportedBanksText` joined (null when none).
 * `betaBanksText`: the beta banks' names, joined (SPEC.md section 5, beta banks), null when none.
 * `connectedAddresses`: the connected mailboxes in connect order, for onboarding's "Connected: ...".
 * `reconnectId` and `reconnectAddress`: the first disconnected mailbox, which onboarding offers to
 * reconnect. `connectedText`: "Connected: a and b", null with none connected. `addAnotherLabel`:
 * onboarding's second action once one is connected: "Reconnect Gmail" for a disconnected mailbox,
 * else "Add Gmail account" while one more fits, else null.
 * `connectHint`: the Connect row's second line. `backgroundNote` (ticket 15): how bank email is
 * checked with bapp closed, and that a force-stop stops it; null while no mailbox is connected.
 */
export type MailStatusView = {
  mailboxes: MailboxStatusRow[];
  paused: string | null;
  canConnect: boolean;
  connectLabel: 'Connect Gmail' | 'Add Gmail account';
  supportedBanks: string[];
  supportedBanksText: string | null;
  betaBanksText: string | null;
  connectedAddresses: string[];
  reconnectId: string | null;
  reconnectAddress: string | null;
  connectedText: string | null;
  addAnotherLabel: 'Add Gmail account' | 'Reconnect Gmail' | null;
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
export function mailStatusView(mailboxes: Mailbox[], state: MailFetchState, now: string, banks: readonly { name: string; beta?: true }[]): MailStatusView {
  const reasons: FetchSkipReason[] = [];
  if (unitsToday(state, now) >= FETCH_LIMITS.dailyFuseUnits) reasons.push('fuse');
  const listed = mailboxes.filter((m) => m.state !== 'removed');
  const backingOff = (id: string) => {
    const backoff = state.mailboxes[id]?.backoff;
    return backoff ? backoffActive(backoff, now) : false;
  };
  if (listed.some((m) => backingOff(m.id))) reasons.push('backoff');
  const connected = listed.filter((m) => m.state === 'connected').map((m) => m.address);
  const disconnected = listed.find((m) => m.state === 'needs-reconnect');
  const joined = (list: string[]) => (list.length > 0 ? list.join(', ') : null);
  const names = banks.filter((b) => !b.beta).map((b) => b.name);
  const banksText = joined(names);
  const betaText = joined(banks.filter((b) => b.beta).map((b) => b.name));
  return {
    mailboxes: listed.map((m) => {
      if (m.state === 'needs-reconnect') return { id: m.id, address: m.address, line: 'Gmail disconnected', disconnected: true };
      const last = state.mailboxes[m.id]?.lastSuccessAt ?? null;
      return { id: m.id, address: m.address, line: last ? `Last fetched ${timeAgo(last, now)}` : 'Not fetched yet', disconnected: false };
    }),
    paused: pausedText(reasons),
    canConnect: listed.length < MAILBOX_LIMIT,
    connectLabel: listed.length === 0 ? 'Connect Gmail' : 'Add Gmail account',
    supportedBanks: names,
    supportedBanksText: banksText,
    betaBanksText: betaText,
    connectedAddresses: connected,
    reconnectId: disconnected?.id ?? null,
    reconnectAddress: disconnected?.address ?? null,
    connectedText: connected.length > 0 ? `Connected: ${connected.join(' and ')}` : null,
    addAnotherLabel: connected.length === 0 ? null : disconnected ? 'Reconnect Gmail' : listed.length < MAILBOX_LIMIT ? 'Add Gmail account' : null,
    connectHint: ['Read-only', banksText && `Supported: ${banksText}`, betaText && `In beta: ${betaText}`].filter(Boolean).join('. '),
    backgroundNote: listed.some((m) => m.state === 'connected') ? BACKGROUND_NOTE : null,
  };
}

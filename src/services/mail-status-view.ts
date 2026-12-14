// SPEC.md section 8, Payment detection, and .scratch/bank-email/spec.md, settings: what the Bank
// email section shows. One row per mailbox with when it was last fetched, and the reason when
// fetching is paused by the daily fuse or by back-off.
import type { FetchSkipReason, MailFetchState } from '@/types/fetch';
import type { Mailbox } from '@/types/mail';

import { timeAgo } from './detection-view';
import { backoffActive, FETCH_LIMITS, unitsToday } from './fetch-policy';

export type MailboxStatusRow = { id: string; address: string; line: string };
export type MailStatusView = { mailboxes: MailboxStatusRow[]; paused: string | null };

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

/** Mailboxes in connect order, removed ones left out. 75% of the fuse is not shown: app open and Refresh still fetch. */
export function mailStatusView(mailboxes: Mailbox[], state: MailFetchState, now: string): MailStatusView {
  const reasons: FetchSkipReason[] = [];
  if (unitsToday(state, now) >= FETCH_LIMITS.dailyFuseUnits) reasons.push('fuse');
  const listed = mailboxes.filter((m) => m.state !== 'removed');
  const backingOff = (id: string) => {
    const backoff = state.mailboxes[id]?.backoff;
    return backoff ? backoffActive(backoff, now) : false;
  };
  if (listed.some((m) => backingOff(m.id))) reasons.push('backoff');
  return {
    mailboxes: listed.map((m) => {
      const last = state.mailboxes[m.id]?.lastSuccessAt ?? null;
      return { id: m.id, address: m.address, line: last ? `Last fetched ${timeAgo(last, now)}` : 'Not fetched yet' };
    }),
    paused: pausedText(reasons),
  };
}

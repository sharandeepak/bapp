// Runs with TZ=Asia/Kolkata (jest setup).
import type { MailFetchState } from '@/types/fetch';
import type { Mailbox } from '@/types/mail';

import { mailStatusView, pausedText, type MailboxStatusRow, type MailStatusView } from './mail-status-view';

const BANKS = [{ name: 'HDFC Bank' }];

const NOW = '2026-12-14T05:00:00.000Z';
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const mb = (id: string, state: Mailbox['state'] = 'connected'): Mailbox => ({ id, address: `${id}@example.com`, state, connectedAt: '2026-12-01T00:00:00.000Z' });
const fetched = (lastSuccessAt: string | null, backoffUntil: string | null = null) => ({
  lastSuccessAt, read: {}, minute: null, backoff: backoffUntil ? { step: 1, until: backoffUntil } : null,
});
const SLOW = 'Paused: Gmail asked bapp to slow down';
const FUSE = 'Paused: daily limit reached, resumes at midnight';
const BACKGROUND_NOTE = 'While bapp is closed, bank email is checked every 30 min by day and every 2 hours at night, when Android allows. If you force-stop bapp, checks stop until you open it again.';

// SPEC.md section 8, Payment detection, and .scratch/bank-email/spec.md, settings: one row per
// mailbox with when it was last fetched, and the fuse or back-off reason when fetching is paused.
describe('mailStatusView', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; state: MailFetchState; expected: Pick<MailStatusView, 'paused'> & { mailboxes: Omit<MailboxStatusRow, 'disconnected'>[] } }>([
    { case: 'no mailbox: nothing to show', mailboxes: [], state: { mailboxes: {}, day: null }, expected: { mailboxes: [], paused: null } },
    {
      case: 'never fetched',
      mailboxes: [mb('mb1')], state: { mailboxes: {}, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'fetched 12 minutes ago',
      mailboxes: [mb('mb1')], state: { mailboxes: { mb1: fetched(ago(12 * MIN)) }, day: { key: '2026-12-14', units: 65 } },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched 12 min ago' }], paused: null },
    },
    {
      case: 'a removed mailbox is not listed',
      mailboxes: [mb('mb1'), mb('mb2', 'removed')], state: { mailboxes: { mb1: fetched(ago(30_000)) }, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched just now' }], paused: null },
    },
    {
      case: 'fuse spent today: paused',
      mailboxes: [mb('mb1')], state: { mailboxes: { mb1: fetched(ago(2 * 60 * MIN)) }, day: { key: '2026-12-14', units: 10_000 } },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched 2 h ago' }], paused: FUSE },
    },
    {
      case: '75% of the fuse: not paused, app open and Refresh still fetch',
      mailboxes: [mb('mb1')], state: { mailboxes: {}, day: { key: '2026-12-14', units: 7500 } },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'fuse spent yesterday: not paused',
      mailboxes: [mb('mb1')], state: { mailboxes: {}, day: { key: '2026-12-13', units: 10_000 } },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'back-off on one mailbox: paused',
      mailboxes: [mb('mb1'), mb('mb2')], state: { mailboxes: { mb2: fetched(null, new Date(Date.parse(NOW) + 1000).toISOString()) }, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }, { id: 'mb2', address: 'mb2@example.com', line: 'Not fetched yet' }], paused: SLOW },
    },
    {
      case: 'back-off ended: not paused',
      mailboxes: [mb('mb1')], state: { mailboxes: { mb1: fetched(null, NOW) }, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'clock moved back: a back-off ending 2 hours ahead is over',
      mailboxes: [mb('mb1')], state: { mailboxes: { mb1: fetched(null, new Date(Date.parse(NOW) + 120 * MIN).toISOString()) }, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'a removed mailbox in back-off: not paused',
      mailboxes: [mb('mb1'), mb('mb2', 'removed')], state: { mailboxes: { mb2: fetched(null, new Date(Date.parse(NOW) + 1000).toISOString()) }, day: null },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: null },
    },
    {
      case: 'fuse and back-off: the fuse is the reason',
      mailboxes: [mb('mb1')], state: { mailboxes: { mb1: fetched(null, new Date(Date.parse(NOW) + 1000).toISOString()) }, day: { key: '2026-12-14', units: 10_000 } },
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Not fetched yet' }], paused: FUSE },
    },
  ])('$case', ({ mailboxes, state, expected }) => {
    const view = mailStatusView(mailboxes, state, NOW, BANKS);
    expect({ mailboxes: view.mailboxes.map(({ id, address, line }) => ({ id, address, line })), paused: view.paused }).toEqual(expected);
  });
});

// SPEC.md section 5, connected mailboxes, and section 8, Payment detection: a disconnected mailbox
// shows "Gmail disconnected" with Reconnect; Connect Gmail shows while fewer than the limit are
// connected (one in ticket 13; ticket 14 allows two). The supported-bank list shows before connecting.
describe('mailStatusView: disconnected rows and Connect Gmail', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; expected: Pick<MailStatusView, 'mailboxes' | 'canConnect'> }>([
    { case: 'no mailbox: Connect Gmail', mailboxes: [], expected: { mailboxes: [], canConnect: true } },
    {
      case: 'one connected: no Connect',
      mailboxes: [mb('mb1')],
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Last fetched 4 min ago', disconnected: false }], canConnect: false },
    },
    {
      case: 'disconnected: "Gmail disconnected", not when it was last fetched, and no Connect',
      mailboxes: [mb('mb1', 'needs-reconnect')],
      expected: { mailboxes: [{ id: 'mb1', address: 'mb1@example.com', line: 'Gmail disconnected', disconnected: true }], canConnect: false },
    },
    { case: 'only a removed one: Connect Gmail', mailboxes: [mb('mb1', 'removed')], expected: { mailboxes: [], canConnect: true } },
  ])('$case', ({ mailboxes, expected }) => {
    // Fetched 4 minutes ago: a disconnected mailbox still says "Gmail disconnected".
    const state: MailFetchState = { mailboxes: { mb1: fetched(ago(4 * MIN)) }, day: null };
    const view = mailStatusView(mailboxes, state, NOW, BANKS);
    expect({ mailboxes: view.mailboxes, canConnect: view.canConnect }).toEqual(expected);
  });

  it('lists the supported banks', () => {
    expect(mailStatusView([], { mailboxes: {}, day: null }, NOW, BANKS).supportedBanks).toEqual(['HDFC Bank']);
  });
});

// .scratch/bank-email/spec.md, onboarding, and SPEC.md section 8: what the Connect Gmail step and
// the Connect row show. A disconnected mailbox is offered Reconnect, never Connect (it counts toward
// the limit).
describe('mailStatusView: onboarding step and Connect row text', () => {
  type Shown = Pick<MailStatusView, 'connectedAddress' | 'reconnectId' | 'supportedBanksText' | 'connectHint'>;
  it.each<{ case: string; mailboxes: Mailbox[]; banks?: { name: string }[]; expected: Shown }>([
    { case: 'none connected', mailboxes: [], expected: { connectedAddress: null, reconnectId: null, supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' } },
    { case: 'connected: its address', mailboxes: [mb('mb1')], expected: { connectedAddress: 'mb1@example.com', reconnectId: null, supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' } },
    { case: 'disconnected: Reconnect it', mailboxes: [mb('mb1', 'needs-reconnect')], expected: { connectedAddress: null, reconnectId: 'mb1', supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' } },
    { case: 'removed: as if none', mailboxes: [mb('mb1', 'removed')], expected: { connectedAddress: null, reconnectId: null, supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' } },
    { case: 'one disconnected, one connected (ticket 14): each field picks its own', mailboxes: [mb('mb1', 'needs-reconnect'), mb('mb2')], expected: { connectedAddress: 'mb2@example.com', reconnectId: 'mb1', supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' } },
    { case: 'two banks, joined', mailboxes: [], banks: [{ name: 'HDFC Bank' }, { name: 'Axis Bank' }], expected: { connectedAddress: null, reconnectId: null, supportedBanksText: 'HDFC Bank, Axis Bank', connectHint: 'Read-only. Supported: HDFC Bank, Axis Bank' } },
    { case: 'no supported bank yet', mailboxes: [], banks: [], expected: { connectedAddress: null, reconnectId: null, supportedBanksText: null, connectHint: 'Read-only' } },
  ])('$case', ({ mailboxes, banks = BANKS, expected }) => {
    const { connectedAddress, reconnectId, supportedBanksText, connectHint } = mailStatusView(mailboxes, { mailboxes: {}, day: null }, NOW, banks);
    expect({ connectedAddress, reconnectId, supportedBanksText, connectHint }).toEqual(expected);
  });
});

// Ticket 15: Payment detection says how bank email is checked while bapp is closed, and that a
// force-stopped bapp is not checked until you open it (Android drops its background work).
describe('mailStatusView: background note', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; expected: string | null }>([
    { case: 'no mailbox: no note', mailboxes: [], expected: null },
    { case: 'connected: the schedule and force-stop', mailboxes: [mb('mb1')], expected: BACKGROUND_NOTE },
    { case: 'only disconnected: no note, nothing is checked', mailboxes: [mb('mb1', 'needs-reconnect')], expected: null },
    { case: 'only removed: no note', mailboxes: [mb('mb1', 'removed')], expected: null },
    { case: 'one disconnected, one connected: the note', mailboxes: [mb('mb1', 'needs-reconnect'), mb('mb2')], expected: BACKGROUND_NOTE },
  ])('$case', ({ mailboxes, expected }) => {
    expect(mailStatusView(mailboxes, { mailboxes: {}, day: null }, NOW, BANKS).backgroundNote).toBe(expected);
  });
});

describe('pausedText', () => {
  it.each([
    { reasons: [], expected: null },
    { reasons: ['fuse'], expected: FUSE },
    { reasons: ['backoff'], expected: SLOW },
    { reasons: ['backoff', 'fuse'], expected: FUSE },
    { reasons: ['merge-gap'], expected: null },
  ] as const)('$reasons', ({ reasons, expected }) => {
    expect(pausedText([...reasons])).toBe(expected);
  });
});

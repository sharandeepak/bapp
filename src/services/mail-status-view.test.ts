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
// shows "Gmail disconnected" with Reconnect. Up to two mailboxes: "Connect Gmail" with none, "Add
// Gmail account" with one (connected or disconnected), nothing with two. The supported-bank list
// shows before connecting.
describe('mailStatusView: disconnected rows and Add Gmail account', () => {
  const row = (id: string, line: string, disconnected = false): MailboxStatusRow => ({ id, address: `${id}@example.com`, line, disconnected });
  it.each<{ case: string; mailboxes: Mailbox[]; expected: Pick<MailStatusView, 'mailboxes' | 'canConnect' | 'connectLabel'> }>([
    { case: 'no mailbox: Connect Gmail', mailboxes: [], expected: { mailboxes: [], canConnect: true, connectLabel: 'Connect Gmail' } },
    { case: 'one connected: Add Gmail account', mailboxes: [mb('mb1')], expected: { mailboxes: [row('mb1', 'Last fetched 4 min ago')], canConnect: true, connectLabel: 'Add Gmail account' } },
    {
      case: 'one disconnected: "Gmail disconnected", not when it was last fetched, and Add Gmail account',
      mailboxes: [mb('mb1', 'needs-reconnect')],
      expected: { mailboxes: [row('mb1', 'Gmail disconnected', true)], canConnect: true, connectLabel: 'Add Gmail account' },
    },
    { case: 'two connected: no third', mailboxes: [mb('mb1'), mb('mb2')], expected: { mailboxes: [row('mb1', 'Last fetched 4 min ago'), row('mb2', 'Not fetched yet')], canConnect: false, connectLabel: 'Add Gmail account' } },
    {
      case: 'one connected and one disconnected: the disconnected one still counts, no third',
      mailboxes: [mb('mb1'), mb('mb2', 'needs-reconnect')],
      expected: { mailboxes: [row('mb1', 'Last fetched 4 min ago'), row('mb2', 'Gmail disconnected', true)], canConnect: false, connectLabel: 'Add Gmail account' },
    },
    { case: 'only a removed one: Connect Gmail', mailboxes: [mb('mb1', 'removed')], expected: { mailboxes: [], canConnect: true, connectLabel: 'Connect Gmail' } },
    { case: 'one connected, one removed: Add Gmail account', mailboxes: [mb('mb1'), mb('mb2', 'removed')], expected: { mailboxes: [row('mb1', 'Last fetched 4 min ago')], canConnect: true, connectLabel: 'Add Gmail account' } },
  ])('$case', ({ mailboxes, expected }) => {
    // Fetched 4 minutes ago: a disconnected mailbox still says "Gmail disconnected".
    const state: MailFetchState = { mailboxes: { mb1: fetched(ago(4 * MIN)) }, day: null };
    const { mailboxes: rows, canConnect, connectLabel } = mailStatusView(mailboxes, state, NOW, BANKS);
    expect({ mailboxes: rows, canConnect, connectLabel }).toEqual(expected);
  });

  it('lists the supported banks', () => {
    expect(mailStatusView([], { mailboxes: {}, day: null }, NOW, BANKS).supportedBanks).toEqual(['HDFC Bank']);
  });
});

// .scratch/bank-email/spec.md, onboarding, and SPEC.md section 8: what the Connect Gmail step and
// the Connect row show. Onboarding lists every connected address and offers "Add another Gmail"
// while one more fits. A disconnected mailbox is offered Reconnect.
describe('mailStatusView: beta banks', () => {
  it.each<{ case: string; banks: { name: string; beta?: true }[]; expected: Pick<MailStatusView, 'supportedBanks' | 'supportedBanksText' | 'betaBanksText' | 'connectHint'> }>([
    { case: 'none in beta', banks: [{ name: 'HDFC Bank' }], expected: { supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: null, connectHint: 'Read-only. Supported: HDFC Bank' } },
    {
      case: 'listed apart from supported banks',
      banks: [{ name: 'SBI', beta: true }, { name: 'HDFC Bank' }, { name: 'Canara Bank', beta: true }],
      expected: { supportedBanks: ['HDFC Bank'], supportedBanksText: 'HDFC Bank', betaBanksText: 'SBI, Canara Bank', connectHint: 'Read-only. Supported: HDFC Bank. In beta: SBI, Canara Bank' },
    },
    { case: 'only beta', banks: [{ name: 'SBI', beta: true }], expected: { supportedBanks: [], supportedBanksText: null, betaBanksText: 'SBI', connectHint: 'Read-only. In beta: SBI' } },
  ])('$case', ({ banks, expected }) => {
    expect(mailStatusView([], { mailboxes: {}, day: null }, NOW, banks)).toMatchObject(expected);
  });
});

describe('mailStatusView: onboarding step and Connect row text', () => {
  type Shown = Pick<MailStatusView, 'connectedAddresses' | 'reconnectId' | 'supportedBanksText' | 'connectHint'>;
  const banks = { supportedBanksText: 'HDFC Bank', connectHint: 'Read-only. Supported: HDFC Bank' };
  it.each<{ case: string; mailboxes: Mailbox[]; banks?: { name: string }[]; expected: Shown }>([
    { case: 'none connected', mailboxes: [], expected: { connectedAddresses: [], reconnectId: null, ...banks } },
    { case: 'connected: its address', mailboxes: [mb('mb1')], expected: { connectedAddresses: ['mb1@example.com'], reconnectId: null, ...banks } },
    { case: 'two connected: both addresses, in connect order', mailboxes: [mb('mb1'), mb('mb2')], expected: { connectedAddresses: ['mb1@example.com', 'mb2@example.com'], reconnectId: null, ...banks } },
    { case: 'disconnected: Reconnect it', mailboxes: [mb('mb1', 'needs-reconnect')], expected: { connectedAddresses: [], reconnectId: 'mb1', ...banks } },
    { case: 'removed: as if none', mailboxes: [mb('mb1', 'removed')], expected: { connectedAddresses: [], reconnectId: null, ...banks } },
    { case: 'one disconnected, one connected: each field picks its own', mailboxes: [mb('mb1', 'needs-reconnect'), mb('mb2')], expected: { connectedAddresses: ['mb2@example.com'], reconnectId: 'mb1', ...banks } },
    { case: 'two banks, joined', mailboxes: [], banks: [{ name: 'HDFC Bank' }, { name: 'Axis Bank' }], expected: { connectedAddresses: [], reconnectId: null, supportedBanksText: 'HDFC Bank, Axis Bank', connectHint: 'Read-only. Supported: HDFC Bank, Axis Bank' } },
    { case: 'no supported bank yet', mailboxes: [], banks: [], expected: { connectedAddresses: [], reconnectId: null, supportedBanksText: null, connectHint: 'Read-only' } },
  ])('$case', ({ mailboxes, banks: names = BANKS, expected }) => {
    const { connectedAddresses, reconnectId, supportedBanksText, connectHint } = mailStatusView(mailboxes, { mailboxes: {}, day: null }, NOW, names);
    expect({ connectedAddresses, reconnectId, supportedBanksText, connectHint }).toEqual(expected);
  });
});

// Ticket 14, onboarding: once a mailbox is connected the step says which ones, and offers a second
// action: Reconnect a disconnected mailbox first, else "Add Gmail account" while one more fits.
describe('mailStatusView: onboarding second action', () => {
  type Shown = Pick<MailStatusView, 'connectedText' | 'addAnotherLabel' | 'reconnectAddress'>;
  it.each<{ case: string; mailboxes: Mailbox[]; expected: Shown }>([
    { case: 'none: no text, no second action', mailboxes: [], expected: { connectedText: null, addAnotherLabel: null, reconnectAddress: null } },
    { case: 'one connected: Add Gmail account', mailboxes: [mb('mb1')], expected: { connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', reconnectAddress: null } },
    { case: 'two connected: both named, no second action', mailboxes: [mb('mb1'), mb('mb2')], expected: { connectedText: 'Connected: mb1@example.com and mb2@example.com', addAnotherLabel: null, reconnectAddress: null } },
    { case: 'one connected, one disconnected: Reconnect, naming the account', mailboxes: [mb('mb1'), mb('mb2', 'needs-reconnect')], expected: { connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Reconnect Gmail', reconnectAddress: 'mb2@example.com' } },
    { case: 'only a disconnected one: the first action is Reconnect, no second', mailboxes: [mb('mb1', 'needs-reconnect')], expected: { connectedText: null, addAnotherLabel: null, reconnectAddress: 'mb1@example.com' } },
    { case: 'one connected, one removed: Add Gmail account', mailboxes: [mb('mb1'), mb('mb2', 'removed')], expected: { connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Add Gmail account', reconnectAddress: null } },
    { case: 'disconnected listed before the connected one: still Reconnect it', mailboxes: [mb('mb1', 'needs-reconnect'), mb('mb2')], expected: { connectedText: 'Connected: mb2@example.com', addAnotherLabel: 'Reconnect Gmail', reconnectAddress: 'mb1@example.com' } },
    { case: 'two disconnected: the first is offered, no second action', mailboxes: [mb('mb1', 'needs-reconnect'), mb('mb2', 'needs-reconnect')], expected: { connectedText: null, addAnotherLabel: null, reconnectAddress: 'mb1@example.com' } },
    { case: 'connected, removed, then disconnected: the removed one is skipped', mailboxes: [mb('mb1'), mb('mb2', 'removed'), mb('mb3', 'needs-reconnect')], expected: { connectedText: 'Connected: mb1@example.com', addAnotherLabel: 'Reconnect Gmail', reconnectAddress: 'mb3@example.com' } },
  ])('$case', ({ mailboxes, expected }) => {
    const { connectedText, addAnotherLabel, reconnectAddress } = mailStatusView(mailboxes, { mailboxes: {}, day: null }, NOW, BANKS);
    expect({ connectedText, addAnotherLabel, reconnectAddress }).toEqual(expected);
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

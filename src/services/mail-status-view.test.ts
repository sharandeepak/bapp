// Runs with TZ=Asia/Kolkata (jest setup).
import type { MailFetchState } from '@/types/fetch';
import type { Mailbox } from '@/types/mail';

import { mailStatusView, pausedText } from './mail-status-view';

const NOW = '2026-12-14T05:00:00.000Z';
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const mb = (id: string, state: Mailbox['state'] = 'connected'): Mailbox => ({ id, address: `${id}@example.com`, state, connectedAt: '2026-12-01T00:00:00.000Z' });
const fetched = (lastSuccessAt: string | null, backoffUntil: string | null = null) => ({
  lastSuccessAt, read: {}, minute: null, backoff: backoffUntil ? { step: 1, until: backoffUntil } : null,
});
const SLOW = 'Paused: Gmail asked bapp to slow down';
const FUSE = 'Paused: daily limit reached, resumes at midnight';

// SPEC.md section 8, Payment detection, and .scratch/bank-email/spec.md, settings: one row per
// mailbox with when it was last fetched, and the fuse or back-off reason when fetching is paused.
describe('mailStatusView', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; state: MailFetchState; expected: ReturnType<typeof mailStatusView> }>([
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
    expect(mailStatusView(mailboxes, state, NOW)).toEqual(expected);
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

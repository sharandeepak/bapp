import type { Mailbox, MailMessage, MailQuery } from '@/types/mail';

import { MailboxNotConnectedError, MailRateLimitError } from './index';
import { MemoryMailRepository, READ_UNITS, SEARCH_UNITS } from './memory';

const MB: Mailbox = { id: 'mb1', address: 'me@example.com', state: 'connected', connectedAt: '2026-12-01T00:00:00.000Z' };
const AFTER = '2026-12-14T05:00:00.000Z';
const msg = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({
  id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn', body: 'text', receivedAt: '2026-12-14T05:10:00.000Z', sentAt: '2026-12-14T05:09:58.000Z', ...over,
});
const QUERY: MailQuery = { senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'], subjectWords: ['UPI', 'debited'], receivedAfter: AFTER };

// .scratch/bank-email/spec.md, testing seam 1: the memory mailbox answers a provider-neutral search
// and records each call with its units.
describe('MemoryMailRepository.search', () => {
  it.each<{ case: string; messages: MailMessage[]; query?: Partial<MailQuery>; expected: string[] }>([
    { case: 'a bank alert received after the time', messages: [msg('m1')], expected: ['m1'] },
    { case: 'the old sender address, any case', messages: [msg('m1', { from: 'Alerts@HDFCBank.net' })], expected: ['m1'] },
    { case: 'another sender is not found', messages: [msg('m1', { from: 'friend@example.com' })], expected: [] },
    { case: 'a subject with no subject word is not found', messages: [msg('m1', { subject: 'Your statement' })], expected: [] },
    { case: 'no subject words: any subject', messages: [msg('m1', { subject: 'Your statement' })], query: { subjectWords: [] }, expected: ['m1'] },
    { case: 'received exactly at the time', messages: [msg('m1', { receivedAt: AFTER })], expected: ['m1'] },
    { case: 'received a millisecond before the time', messages: [msg('m1', { receivedAt: '2026-12-14T04:59:59.999Z' })], expected: [] },
    { case: 'newest first', messages: [msg('m1'), msg('m2', { receivedAt: '2026-12-14T05:20:00.000Z' })], expected: ['m2', 'm1'] },
    { case: 'an empty mailbox', messages: [], expected: [] },
  ])('$case', async ({ messages, query, expected }) => {
    const mail = new MemoryMailRepository([MB]);
    for (const m of messages) mail.deliver('mb1', m);
    await expect(mail.search('mb1', { ...QUERY, ...query })).resolves.toEqual({ messageIds: expected, units: SEARCH_UNITS });
  });
});

describe('MemoryMailRepository calls, consent and limits', () => {
  it('reads one message as plain text and records both calls with their units', async () => {
    const mail = new MemoryMailRepository([MB]);
    mail.deliver('mb1', msg('m1'));
    await mail.search('mb1', QUERY);
    await expect(mail.read('mb1', 'm1')).resolves.toEqual({ message: msg('m1'), units: READ_UNITS });
    expect(mail.calls.map((c) => [c.kind, c.units])).toEqual([['search', SEARCH_UNITS], ['read', READ_UNITS]]);
  });

  it.each<{ case: string; act: (mail: MemoryMailRepository) => void; authorization: string; error: unknown }>([
    { case: 'connected: ready', act: () => undefined, authorization: 'ready', error: null },
    { case: 'consent lost: needs reconnect, and search refuses', act: (m) => m.loseConsent('mb1'), authorization: 'needs-reconnect', error: MailboxNotConnectedError },
    { case: 'removed: needs reconnect, and search refuses', act: (m) => void m.disconnect('mb1'), authorization: 'needs-reconnect', error: MailboxNotConnectedError },
    { case: 'rate-limited: the next call throws', act: (m) => m.rateLimit(), authorization: 'ready', error: MailRateLimitError },
  ])('$case', async ({ act, authorization, error }) => {
    const mail = new MemoryMailRepository([MB]);
    act(mail);
    await expect(mail.authorize('mb1')).resolves.toBe(authorization);
    const search = mail.search('mb1', QUERY);
    if (error) await expect(search).rejects.toBeInstanceOf(error);
    else await expect(search).resolves.toEqual({ messageIds: [], units: SEARCH_UNITS });
  });

  it('connect adds a connected mailbox at the current time', async () => {
    const mail = new MemoryMailRepository([], () => '2026-12-14T05:00:00.000Z');
    await expect(mail.connect()).resolves.toEqual({ id: 'mb1', address: 'mailbox1@example.com', state: 'connected', connectedAt: '2026-12-14T05:00:00.000Z' });
    await expect(mail.listMailboxes()).resolves.toHaveLength(1);
  });
});

// SPEC.md section 8, Reset app: every mailbox is revoked and forgotten.
describe('MemoryMailRepository.disconnectAll', () => {
  it.each<{ case: string; mailboxes: Mailbox[] }>([
    { case: 'no mailbox', mailboxes: [] },
    { case: 'a connected and a disconnected mailbox', mailboxes: [MB, { ...MB, id: 'mb2', state: 'needs-reconnect' }] },
  ])('$case: none left, and search refuses', async ({ mailboxes }) => {
    const mail = new MemoryMailRepository(mailboxes);
    await mail.disconnectAll();
    await expect(mail.listMailboxes()).resolves.toEqual([]);
    await expect(mail.authorize('mb1')).resolves.toBe('needs-reconnect');
    await expect(mail.search('mb1', QUERY)).rejects.toBeInstanceOf(MailboxNotConnectedError);
  });
});

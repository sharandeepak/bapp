import type { Mailbox, MailMessage, MailQuery } from '@/types/mail';

import { GMAIL_READONLY, GmailMailRepository, PickedAccountMismatchError, type GmailAuth, type GmailToken, type Http } from './gmail';
import type { GmailMessageJson } from './gmail-message';
import { MailboxNotConnectedError, MailConnectCancelledError, MailRateLimitError } from './index';
import { MemoryMailboxStore } from './mailbox-store';

/** An error class a row expects to be thrown. */
type ErrorClass = abstract new (...args: never[]) => Error;
const NOW = '2026-12-14T05:00:00.000Z';
const EARLIER = '2026-12-01T00:00:00.000Z';
const ME = 'me@gmail.com';
const MB: Mailbox = { id: 'g1', address: ME, state: 'connected', connectedAt: EARLIER };
const QUERY: MailQuery = { senders: ['alerts@hdfcbank.bank.in', 'alerts@hdfcbank.net'], subjectWords: ['UPI'], receivedAfter: NOW };
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
/** Text only the email body carries: it must never reach an error. */
const SECRET = 'Zqsecretbodytext 90876543';
const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const gmailJson = (id: string): GmailMessageJson => ({
  id, internalDate: String(Date.parse(NOW)),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'alerts@hdfcbank.net' }, { name: 'Subject', value: 'UPI txn' }], body: { data: b64(`Rs.85 debited. ${SECRET}`) } },
});

type Reply = { status: number; body?: unknown };

/**
 * A fake Google: the authorization client (account picker, consent, silent tokens) and the Gmail
 * and revoke endpoints. Records every native call and request. `replies` overrides the next answer
 * to a URL that starts with the key.
 */
class FakeGoogle {
  readonly authCalls: { email: string | null; interactive: boolean }[] = [];
  readonly cleared: string[] = [];
  readonly requests: { method: string; url: string; auth: string | null; body: string | null }[] = [];
  /** What the next authorize calls answer, in order; then `grant`. */
  authReplies: (GmailToken | Error)[] = [];
  /** The account Android's account picker returns; null: backed out of the picker; an Error: the picker failed. */
  picked: string | null | Error = ME;
  /** How many times the account picker opened. */
  picks = 0;
  /** The address Gmail's profile reports for a token; defaults to the picked account. */
  profile: string | null = null;
  /** The list pages each search answers, in order: ids and whether another page follows. */
  pages: string[][] = [];
  replies: [string, Reply | Error][] = [];
  private tokens = 0;

  readonly auth: GmailAuth = {
    pickAccount: async () => {
      this.picks += 1;
      if (this.picked instanceof Error) throw this.picked;
      return this.picked;
    },
    authorize: async (email, interactive) => {
      this.authCalls.push({ email, interactive });
      const next = this.authReplies.shift();
      if (next instanceof Error) throw next;
      if (next) return next;
      this.tokens += 1;
      return { status: 'granted', token: `tok${this.tokens}`, scopes: [GMAIL_READONLY] };
    },
    clearToken: async (token) => {
      this.cleared.push(token);
    },
  };

  readonly http: Http = async (url, init) => {
    const method = init?.method ?? 'GET';
    this.requests.push({ method, url, auth: init?.headers?.Authorization ?? null, body: init?.body ?? null });
    const i = this.replies.findIndex(([prefix]) => url.startsWith(prefix));
    if (i >= 0) {
      const [[, reply]] = this.replies.splice(i, 1);
      if (reply instanceof Error) throw reply;
      return { status: reply.status, json: async () => reply.body ?? {} };
    }
    if (url === `${API}/profile`) return { status: 200, json: async () => ({ emailAddress: this.profile ?? this.picked }) };
    if (url.startsWith(`${API}/messages?`)) {
      const page = this.pages.shift() ?? [];
      const more = new URL(url).searchParams.get('pageToken') === null && this.pages.length > 0 && page.length > 0 && page[page.length - 1] === '…';
      const ids = page.filter((id) => id !== '…');
      return { status: 200, json: async () => ({ messages: ids.map((id) => ({ id, threadId: id })), ...(more ? { nextPageToken: 'p2' } : {}) }) };
    }
    const read = /\/messages\/([^?]+)\?format=full$/.exec(url);
    if (read) return { status: 200, json: async () => gmailJson(read[1]) };
    // format=metadata with `fields` returns only the id, received time and the asked headers.
    const sender = /\/messages\/([^?]+)\?format=metadata&/.exec(url);
    if (sender) return { status: 200, json: async () => ({ id: sender[1], internalDate: String(Date.parse(NOW)), payload: { headers: [{ name: 'From', value: 'Canara Bank <alerts@canarabank.bank.in>' }] } }) };
    if (url === REVOKE) return { status: 200, json: async () => ({}) };
    return { status: 404, json: async () => ({}) };
  };

  get gets() {
    return this.requests.filter((r) => r.method === 'GET').map((r) => r.url);
  }
}

function setup(mailboxes: Mailbox[] = [MB]) {
  const google = new FakeGoogle();
  const store = new MemoryMailboxStore(mailboxes);
  const mail = new GmailMailRepository({ auth: google.auth, http: google.http, store, now: () => NOW });
  return { google, store, mail };
}

const gmailError = (status: number, reason: string, message = `${reason} ${SECRET}`): Reply => ({ status, body: { error: { code: status, message, errors: [{ reason, message }] } } });

// .scratch/bank-email/spec.md, mail access interface: connects one mailbox with the consent screen,
// in the foreground only.
describe('GmailMailRepository.connect', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; arrange?: (g: FakeGoogle) => void; expected: Mailbox | ErrorClass; stored: Mailbox[] }>([
    { case: 'first mailbox: the account picker always opens, consent is for the picked account', mailboxes: [], expected: { id: 'g1', address: ME, state: 'connected', connectedAt: NOW }, stored: [{ id: 'g1', address: ME, state: 'connected', connectedAt: NOW }] },
    { case: 'the address is kept in lower case', mailboxes: [], arrange: (g) => { g.picked = 'Me@Gmail.com'; }, expected: { id: 'g1', address: ME, state: 'connected', connectedAt: NOW }, stored: [{ id: 'g1', address: ME, state: 'connected', connectedAt: NOW }] },
    { case: 'picked with spaces and capitals, profile in lower case: the same account, connected', mailboxes: [], arrange: (g) => { g.picked = ' Me@Gmail.com '; g.profile = ME; }, expected: { id: 'g1', address: ME, state: 'connected', connectedAt: NOW }, stored: [{ id: 'g1', address: ME, state: 'connected', connectedAt: NOW }] },
    { case: 'backed out of the account picker: no consent asked, nothing saved', mailboxes: [], arrange: (g) => { g.picked = null; }, expected: MailConnectCancelledError, stored: [] },
    { case: 'the account picker failed: the error, no consent asked, nothing saved', mailboxes: [], arrange: (g) => { g.picked = new Error('picker failed'); }, expected: Error, stored: [] },
    { case: 'cancelled at the consent screen: nothing saved', mailboxes: [], arrange: (g) => { g.authReplies = [{ status: 'cancelled' }]; }, expected: MailConnectCancelledError, stored: [] },
    { case: 'the token belongs to another account than the one picked: refused, nothing saved', mailboxes: [], arrange: (g) => { g.profile = 'other@gmail.com'; }, expected: PickedAccountMismatchError, stored: [] },
    { case: 'a second account picked, the token for the connected one: refused, the list unchanged', mailboxes: [{ ...MB, state: 'needs-reconnect' }], arrange: (g) => { g.picked = 'other@gmail.com'; g.profile = ME; }, expected: PickedAccountMismatchError, stored: [{ ...MB, state: 'needs-reconnect' }] },
    { case: 'read access unticked on the consent screen: nothing saved', mailboxes: [], arrange: (g) => { g.authReplies = [{ status: 'granted', token: 't', scopes: ['email'] }]; }, expected: Error, stored: [] },
    { case: 'no network for the profile: nothing saved', mailboxes: [], arrange: (g) => { g.replies = [[`${API}/profile`, new TypeError('Network request failed')]]; }, expected: Error, stored: [] },
    { case: 'the account already connected: unchanged', mailboxes: [MB], expected: MB, stored: [MB] },
    { case: 'a removed account: connected again from now, same id', mailboxes: [{ ...MB, state: 'removed' }], expected: { ...MB, connectedAt: NOW }, stored: [{ ...MB, connectedAt: NOW }] },
    { case: 'a disconnected account: connected, keeps its connection time', mailboxes: [{ ...MB, state: 'needs-reconnect' }], expected: MB, stored: [MB] },
    {
      case: 'another account: a second mailbox with its own id',
      mailboxes: [MB], arrange: (g) => { g.picked = 'other@gmail.com'; },
      expected: { id: 'g2', address: 'other@gmail.com', state: 'connected', connectedAt: NOW },
      stored: [MB, { id: 'g2', address: 'other@gmail.com', state: 'connected', connectedAt: NOW }],
    },
  ])('$case', async ({ mailboxes, arrange, expected, stored }) => {
    const { google, mail } = setup(mailboxes);
    arrange?.(google);
    if (typeof expected === 'function') await expect(mail.connect()).rejects.toBeInstanceOf(expected);
    else await expect(mail.connect()).resolves.toEqual(expected);
    // An account granted before (spike 06) returns a token with no UI, so the picker opens first, every time.
    expect(google.picks).toBe(1);
    expect(google.authCalls).toEqual(typeof google.picked === 'string' ? [{ email: google.picked, interactive: true }] : []);
    await expect(mail.listMailboxes()).resolves.toEqual(stored);
  });
});

// SPEC.md section 5, bank email privacy: email text never leaves the phone, so a connect error names no address.
describe('GmailMailRepository.connect error text', () => {
  it.each<{ case: string; arrange: (g: FakeGoogle) => void }>([
    { case: 'the token for another account than the one picked', arrange: (g) => { g.picked = 'picked.person@gmail.com'; g.profile = 'token.person@gmail.com'; } },
    { case: 'backed out of the account picker', arrange: (g) => { g.picked = null; } },
  ])('$case', async ({ arrange }) => {
    const { google, mail } = setup([]);
    arrange(google);
    const error = await mail.connect().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toMatch(/person|@/);
  });
});

// SPEC.md section 5, connected mailboxes: "Gmail disconnected. Reconnect" asks consent for that account.
describe('GmailMailRepository.reconnect', () => {
  it.each<{ case: string; arrange?: (g: FakeGoogle) => void; id?: string; start?: Mailbox['state']; expected: Mailbox | ErrorClass; stored: Mailbox[] }>([
    { case: 'consent for the same account: connected, keeps its connection time', expected: MB, stored: [MB] },
    { case: 'another account picked: refused, still disconnected', arrange: (g) => { g.picked = 'other@gmail.com'; }, expected: Error, stored: [{ ...MB, state: 'needs-reconnect' }] },
    { case: 'cancelled: still disconnected', arrange: (g) => { g.authReplies = [{ status: 'cancelled' }]; }, expected: MailConnectCancelledError, stored: [{ ...MB, state: 'needs-reconnect' }] },
    { case: 'an unknown mailbox', id: 'g9', expected: MailboxNotConnectedError, stored: [{ ...MB, state: 'needs-reconnect' }] },
    { case: 'read access unticked: refused, still disconnected', arrange: (g) => { g.authReplies = [{ status: 'granted', token: 't', scopes: ['email'] }]; }, expected: Error, stored: [{ ...MB, state: 'needs-reconnect' }] },
    { case: 'a removed mailbox: connected again from now', start: 'removed', expected: { ...MB, connectedAt: NOW }, stored: [{ ...MB, connectedAt: NOW }] },
  ])('$case', async ({ arrange, id = 'g1', start = 'needs-reconnect', expected, stored }) => {
    const { google, mail } = setup([{ ...MB, state: start }]);
    arrange?.(google);
    if (typeof expected === 'function') await expect(mail.reconnect(id)).rejects.toBeInstanceOf(expected);
    else await expect(mail.reconnect(id)).resolves.toEqual(expected);
    if (id === 'g1') expect(google.authCalls[0]).toEqual({ email: ME, interactive: true });
    // Reconnect asks for the mailbox's own account: no picker.
    expect(google.picks).toBe(0);
    await expect(mail.listMailboxes()).resolves.toEqual(stored);
  });
});

// Spec, mail access interface: authorizes without UI when consent exists; when consent is needed
// again it reports "needs reconnect" and never shows UI.
describe('GmailMailRepository.authorize', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; arrange?: (g: FakeGoogle) => void; expected: string | ErrorClass; native: number; stored: Mailbox['state'] | null }>([
    { case: 'consent exists: ready, with no UI', mailboxes: [MB], expected: 'ready', native: 1, stored: 'connected' },
    { case: 'consent revoked: needs reconnect, saved', mailboxes: [MB], arrange: (g) => { g.authReplies = [{ status: 'needs-consent' }]; }, expected: 'needs-reconnect', native: 1, stored: 'needs-reconnect' },
    { case: 'a token without read access: needs reconnect, saved', mailboxes: [MB], arrange: (g) => { g.authReplies = [{ status: 'granted', token: 't', scopes: ['email'] }]; }, expected: 'needs-reconnect', native: 1, stored: 'needs-reconnect' },
    { case: 'already disconnected: no call', mailboxes: [{ ...MB, state: 'needs-reconnect' }], expected: 'needs-reconnect', native: 0, stored: 'needs-reconnect' },
    { case: 'removed: no call', mailboxes: [{ ...MB, state: 'removed' }], expected: 'needs-reconnect', native: 0, stored: 'removed' },
    { case: 'unknown: no call', mailboxes: [], expected: 'needs-reconnect', native: 0, stored: null },
    { case: 'Google unreachable: throws, still connected', mailboxes: [MB], arrange: (g) => { g.authReplies = [new Error('Network error')]; }, expected: Error, native: 1, stored: 'connected' },
  ])('$case', async ({ mailboxes, arrange, expected, native, stored }) => {
    const { google, mail } = setup(mailboxes);
    arrange?.(google);
    if (typeof expected === 'function') await expect(mail.authorize('g1')).rejects.toBeInstanceOf(expected);
    else await expect(mail.authorize('g1')).resolves.toBe(expected);
    expect(google.authCalls).toEqual(Array.from({ length: native }, () => ({ email: ME, interactive: false })));
    expect((await mail.listMailboxes()).find((m) => m.id === 'g1')?.state ?? null).toBe(stored);
  });
});

const senders = (n: number) => Array.from({ length: n }, (_, i) => `a${i}@bank.bank.in`);
const qOf = (url: string) => new URL(url).searchParams.get('q');

// Spec, mail access interface: searches with the neutral query, split at 25 sender terms, and
// returns message ids with the units the calls cost (5 per list call).
describe('GmailMailRepository.search', () => {
  it.each<{ case: string; query?: Partial<MailQuery>; pages: string[][]; expected: { messageIds: string[]; byDomain?: string[]; units: number }; calls: number }>([
    { case: 'one bank: one list call', pages: [['m2', 'm1']], expected: { messageIds: ['m2', 'm1'], units: 5 }, calls: 1 },
    { case: 'nothing found', pages: [[]], expected: { messageIds: [], units: 5 }, calls: 1 },
    { case: '26 senders: two searches, ids merged, each once', query: { senders: senders(26) }, pages: [['m3', 'm1'], ['m2', 'm1']], expected: { messageIds: ['m3', 'm1', 'm2'], units: 10 }, calls: 2 },
    { case: 'a second page: two calls', pages: [['m3', '…'], ['m2']], expected: { messageIds: ['m3', 'm2'], units: 10 }, calls: 2 },
    { case: 'no senders: no call, no units', query: { senders: [] }, pages: [], expected: { messageIds: [], units: 0 }, calls: 0 },
    { case: 'senders and a domain: searched apart, and an id both found is not by domain alone', query: { senderDomains: ['canarabank.bank.in'] }, pages: [['m2', 'm1'], ['m3', 'm1']], expected: { messageIds: ['m2', 'm1', 'm3'], byDomain: ['m3'], units: 10 }, calls: 2 },
    { case: 'a domain alone: one list call, every id by domain', query: { senders: [], senderDomains: ['canarabank.bank.in'] }, pages: [['m1']], expected: { messageIds: ['m1'], byDomain: ['m1'], units: 5 }, calls: 1 },
  ])('$case', async ({ query, pages, expected, calls }) => {
    const { google, mail } = setup();
    google.pages = pages;
    await expect(mail.search('g1', { ...QUERY, ...query })).resolves.toEqual({ byDomain: [], ...expected });
    expect(google.gets).toHaveLength(calls);
  });

  it('sends the Gmail query with the token, and reuses the token for the next call', async () => {
    const { google, mail } = setup();
    google.pages = [['m1'], ['m1']];
    await mail.search('g1', QUERY);
    await mail.search('g1', QUERY);
    expect(google.requests.map((r) => [qOf(r.url), new URL(r.url).searchParams.get('maxResults'), r.auth])).toEqual([
      ['from:(alerts@hdfcbank.bank.in OR alerts@hdfcbank.net) subject:(UPI) after:1797224400', '500', 'Bearer tok1'],
      ['from:(alerts@hdfcbank.bank.in OR alerts@hdfcbank.net) subject:(UPI) after:1797224400', '500', 'Bearer tok1'],
    ]);
    expect(google.authCalls).toHaveLength(1);
  });

  it.each<{ case: string; mailboxes?: Mailbox[]; arrange: (g: FakeGoogle) => void; expected: ErrorClass; state: Mailbox['state']; cleared: string[]; result?: string[] }>([
    { case: 'an expired token: cleared, a new one, and the search goes on', arrange: (g) => { g.replies = [[`${API}/messages?`, { status: 401 }]]; g.pages = [['m1']]; }, expected: Error, state: 'connected', cleared: ['tok1'], result: ['m1'] },
    { case: 'refused twice: needs reconnect', arrange: (g) => { g.replies = [[`${API}/messages?`, { status: 401 }], [`${API}/messages?`, { status: 401 }]]; }, expected: MailboxNotConnectedError, state: 'needs-reconnect', cleared: ['tok1', 'tok2'] },
    { case: 'refused, and consent is gone: needs reconnect', arrange: (g) => { g.replies = [[`${API}/messages?`, { status: 401 }]]; g.authReplies = [{ status: 'granted', token: 'tok1', scopes: [GMAIL_READONLY] }, { status: 'needs-consent' }]; }, expected: MailboxNotConnectedError, state: 'needs-reconnect', cleared: ['tok1'] },
    { case: 'too many requests: rate limit', arrange: (g) => { g.replies = [[`${API}/messages?`, { status: 429 }]]; }, expected: MailRateLimitError, state: 'connected', cleared: [] },
    { case: 'user rate limit exceeded: rate limit', arrange: (g) => { g.replies = [[`${API}/messages?`, gmailError(403, 'userRateLimitExceeded')]]; }, expected: MailRateLimitError, state: 'connected', cleared: [] },
    { case: 'rate limit exceeded: rate limit', arrange: (g) => { g.replies = [[`${API}/messages?`, gmailError(403, 'rateLimitExceeded')]]; }, expected: MailRateLimitError, state: 'connected', cleared: [] },
    { case: 'daily limit exceeded: rate limit, not disconnected', arrange: (g) => { g.replies = [[`${API}/messages?`, gmailError(403, 'dailyLimitExceeded')]]; }, expected: MailRateLimitError, state: 'connected', cleared: [] },
    { case: 'read access missing: needs reconnect', arrange: (g) => { g.replies = [[`${API}/messages?`, gmailError(403, 'insufficientPermissions')]]; }, expected: MailboxNotConnectedError, state: 'needs-reconnect', cleared: ['tok1'] },
    { case: 'consent revoked before the search: needs reconnect, no request', arrange: (g) => { g.authReplies = [{ status: 'needs-consent' }]; }, expected: MailboxNotConnectedError, state: 'needs-reconnect', cleared: [] },
    { case: 'not connected: no request', mailboxes: [{ ...MB, state: 'needs-reconnect' }], arrange: () => undefined, expected: MailboxNotConnectedError, state: 'needs-reconnect', cleared: [] },
    { case: 'a server error: an error with the status only', arrange: (g) => { g.replies = [[`${API}/messages?`, gmailError(500, 'backendError')]]; }, expected: Error, state: 'connected', cleared: [] },
  ])('$case', async ({ mailboxes, arrange, expected, state, cleared, result }) => {
    const { google, mail } = setup(mailboxes);
    arrange(google);
    const search = mail.search('g1', QUERY);
    if (result) await expect(search).resolves.toEqual({ messageIds: result, byDomain: [], units: 10 });
    else await expect(search).rejects.toBeInstanceOf(expected);
    expect((await mail.listMailboxes())[0].state).toBe(state);
    expect(google.cleared).toEqual(cleared);
  });

  it.each<{ case: string; reply: Reply }>([
    { case: 'refused twice', reply: { status: 401 } },
    { case: 'read access refused', reply: gmailError(403, 'insufficientPermissions') },
  ])('$case after a Remove that ran meanwhile: stays removed', async ({ reply }) => {
    const { google, store, mail } = setup();
    // Remove finishes while the request is out; Gmail then refuses the token.
    google.replies = [[`${API}/messages?`, reply], [`${API}/messages?`, reply]];
    const http = google.http;
    const withRemove: Http = async (url, init) => {
      await store.save([{ ...MB, state: 'removed' }]);
      return http(url, init);
    };
    const racing = new GmailMailRepository({ auth: google.auth, http: withRemove, store, now: () => NOW });
    await expect(racing.search('g1', QUERY)).rejects.toBeInstanceOf(MailboxNotConnectedError);
    await expect(mail.listMailboxes()).resolves.toEqual([{ ...MB, state: 'removed' }]);
  });
});

// Spec, mail access interface: reads one message as plain text, with the units it cost (60 with the full body).
describe('GmailMailRepository.read', () => {
  it('reads the full message as plain text', async () => {
    const { google, mail } = setup();
    const { message, units } = await mail.read('g1', 'm1');
    expect(units).toBe(60);
    expect(message).toEqual<MailMessage>({ id: 'm1', from: 'alerts@hdfcbank.net', subject: 'UPI txn', body: `Rs.85 debited. ${SECRET}`, receivedAt: NOW, sentAt: null });
    expect(google.gets).toEqual([`${API}/messages/m1?format=full`]);
  });

  it.each<{ case: string; reply: Reply; expected: ErrorClass }>([
    { case: 'the email was deleted', reply: { status: 404 }, expected: Error },
    { case: 'a rate limit', reply: gmailError(403, 'userRateLimitExceeded'), expected: MailRateLimitError },
    { case: 'a server error that quotes text', reply: gmailError(500, 'backendError'), expected: Error },
  ])('$case: throws, and the error carries no email text', async ({ reply, expected }) => {
    const { google, mail } = setup();
    google.replies = [[`${API}/messages/m1`, reply]];
    const error: unknown = await mail.read('g1', 'm1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(expected);
    const text = error instanceof Error ? `${error.name} ${error.message} ${JSON.stringify(error)}` : '';
    expect(text).not.toContain('Zqsecret');
    expect(text).not.toContain('90876543');
  });
});

// .scratch/bank-email/spec.md, finding banks with unknown senders: a bank bapp cannot read is counted
// from its sender alone. Gmail's quota page: messages.get costs 20 units with format=metadata, which
// omits the body; `fields` also drops the snippet, so no body text reaches the phone.
describe('GmailMailRepository.readSender', () => {
  it('asks for the From header only, with no body or snippet, for 20 units', async () => {
    const { google, mail } = setup();
    await expect(mail.readSender('g1', 'm1')).resolves.toEqual({ sender: { id: 'm1', from: 'Canara Bank <alerts@canarabank.bank.in>', receivedAt: NOW }, units: 20 });
    expect(google.gets).toEqual([`${API}/messages/m1?format=metadata&metadataHeaders=From&fields=id%2CinternalDate%2Cpayload%2Fheaders`]);
  });

  it.each<{ case: string; reply: Reply; expected: ErrorClass }>([
    { case: 'the email was deleted', reply: { status: 404 }, expected: Error },
    { case: 'a rate limit', reply: gmailError(403, 'userRateLimitExceeded'), expected: MailRateLimitError },
  ])('$case: throws', async ({ reply, expected }) => {
    const { google, mail } = setup();
    google.replies = [[`${API}/messages/m1`, reply]];
    await expect(mail.readSender('g1', 'm1')).rejects.toBeInstanceOf(expected);
  });

  it('a message with no From header has an empty sender', async () => {
    const { google, mail } = setup();
    google.replies = [[`${API}/messages/m1`, { status: 200, body: { id: 'm1', internalDate: String(Date.parse(NOW)), payload: { headers: [] } } }]];
    await expect(mail.readSender('g1', 'm1')).resolves.toMatchObject({ sender: { from: '' } });
  });
});

// SPEC.md section 5: removing a mailbox revokes bapp's access. Section 8, Reset app: every mailbox
// is revoked and forgotten; if revoking fails, nothing changes.
describe('GmailMailRepository.disconnect', () => {
  it.each<{ case: string; mailboxes?: Mailbox[]; arrange?: (g: FakeGoogle) => void; fails?: boolean; revoked: string[]; state: Mailbox['state'] }>([
    { case: 'revokes the token and marks it removed', revoked: ['tok1'], state: 'removed' },
    {
      case: 'the cached token expired (400): cleared, a new token revokes',
      arrange: (g) => { g.replies = [[REVOKE, { status: 400, body: { error: 'invalid_token' } }]]; }, revoked: ['tok1', 'tok2'], state: 'removed',
    },
    {
      case: 'the token was already revoked (400 twice): removed',
      arrange: (g) => { g.replies = [[REVOKE, { status: 400 }], [REVOKE, { status: 400 }]]; }, revoked: ['tok1', 'tok2'], state: 'removed',
    },
    { case: 'consent already revoked: removed with no revoke call', arrange: (g) => { g.authReplies = [{ status: 'needs-consent' }]; }, revoked: [], state: 'removed' },
    { case: 'a disconnected mailbox whose grant is still there: revoked and removed', mailboxes: [{ ...MB, state: 'needs-reconnect' }], revoked: ['tok1'], state: 'removed' },
    { case: 'a disconnected mailbox with consent gone: removed with no revoke call', mailboxes: [{ ...MB, state: 'needs-reconnect' }], arrange: (g) => { g.authReplies = [{ status: 'needs-consent' }]; }, revoked: [], state: 'removed' },
    { case: 'no network: throws, still connected', arrange: (g) => { g.replies = [[REVOKE, new TypeError('Network request failed')]]; }, fails: true, revoked: ['tok1'], state: 'connected' },
    { case: 'a server error: throws, still connected', arrange: (g) => { g.replies = [[REVOKE, { status: 503 }]]; }, fails: true, revoked: ['tok1'], state: 'connected' },
  ])('$case', async ({ mailboxes, arrange, fails, revoked, state }) => {
    const { google, mail } = setup(mailboxes);
    arrange?.(google);
    if (fails) await expect(mail.disconnect('g1')).rejects.toBeInstanceOf(Error);
    else await expect(mail.disconnect('g1')).resolves.toBeUndefined();
    // The token goes in the form body, never in the URL or a header.
    expect(google.requests.filter((r) => r.url === REVOKE)).toEqual(revoked.map((t) => ({ method: 'POST', url: REVOKE, auth: null, body: `token=${t}` })));
    expect((await mail.listMailboxes())[0].state).toBe(state);
    if (!fails) expect(google.cleared).toEqual(revoked);
    expect(google.authCalls.every((c) => !c.interactive)).toBe(true);
  });

  it('a removed mailbox: nothing to do', async () => {
    const { google, mail } = setup([{ ...MB, state: 'removed' }]);
    await mail.disconnect('g1');
    expect([google.authCalls, google.requests]).toEqual([[], []]);
  });
});

describe('GmailMailRepository.disconnectAll', () => {
  const OTHER: Mailbox = { id: 'g2', address: 'other@gmail.com', state: 'connected', connectedAt: EARLIER };
  it.each<{ case: string; mailboxes: Mailbox[]; arrange?: (g: FakeGoogle) => void; fails?: boolean; revokes: number; left: number; states?: Mailbox['state'][] }>([
    { case: 'no mailbox', mailboxes: [], revokes: 0, left: 0 },
    { case: 'two connected and a removed one: both revoked, none left', mailboxes: [MB, OTHER, { ...MB, id: 'g3', state: 'removed' }], revokes: 2, left: 0 },
    { case: 'the first revoke fails: throws, nothing forgotten', mailboxes: [MB, OTHER], arrange: (g) => { g.replies = [[REVOKE, new TypeError('Network request failed')]]; }, fails: true, revokes: 1, left: 2, states: ['connected', 'connected'] },
    {
      case: 'the second revoke fails: the first, already revoked, is marked removed',
      mailboxes: [MB, OTHER], arrange: (g) => { g.replies = [[REVOKE, { status: 200 }], [REVOKE, { status: 503 }]]; }, fails: true, revokes: 2, left: 2, states: ['removed', 'connected'],
    },
  ])('$case', async ({ mailboxes, arrange, fails, revokes, left, states }) => {
    const { google, mail } = setup(mailboxes);
    arrange?.(google);
    if (fails) await expect(mail.disconnectAll()).rejects.toBeInstanceOf(Error);
    else await mail.disconnectAll();
    expect(google.requests.filter((r) => r.url === REVOKE)).toHaveLength(revokes);
    await expect(mail.listMailboxes()).resolves.toHaveLength(left);
    if (states) expect((await mail.listMailboxes()).map((m) => m.state)).toEqual(states);
  });
});

describe('GmailMailRepository limits', () => {
  // Google's search operators page shows `from:` only with a name or a full address, and says
  // nothing on domains or partial matches (support.google.com/mail/answer/7190). Whether
  // `from:bank.in` matches `alerts@canarabank.bank.in` is checked on a real inbox (ticket 19).
  it('searches by sender domain', () => {
    expect(setup().mail.senderDomainSearch).toBe(true);
  });


  it("declares Gmail's per-user limit: 6,000 units a minute", () => {
    expect(setup().mail.unitsPerMinute).toBe(6000);
  });
});

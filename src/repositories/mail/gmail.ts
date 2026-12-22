// Gmail mail access (.scratch/bank-email/spec.md, "Mail access interface"; ADR 0001). Consent and
// tokens come from Android's Google authorization client (`GmailAuth`, modules/gmail-auth), the
// mail from Gmail's REST API with the read-only scope. Spike 06 proved both on a phone: a token for
// a chosen account, and a token with no UI from a background worker.
//
// Privacy (SPEC.md section 5): the token lives only in memory here and in the request header. No
// email text, token or Gmail error message goes into an error, a log or storage.
import type { Mailbox, MailQuery } from '@/types/mail';

import { gmailMessage, gmailSender, type GmailMessageJson } from './gmail-message';
import { gmailSearches } from './gmail-query';
import {
  MailboxNotConnectedError,
  MailConnectCancelledError,
  MailMessageGoneError,
  MailRateLimitError,
  type MailAuthorization,
  type MailRead,
  type MailRepository,
  type MailSearch,
  type MailSenderRead,
} from './index';
import type { MailboxStore } from './mailbox-store';

export const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const REVOKE = 'https://oauth2.googleapis.com/revoke';

/** Gmail's quota units (developers.google.com/workspace/gmail/api/reference/quota, December 2026). */
export const GMAIL_UNITS = {
  /** messages.list, per page. */
  list: 5,
  /** messages.get with `format=full`. */
  getFull: 60,
  /** messages.get with `format=metadata`, which omits the body. */
  getMetadata: 20,
  /** Per user per project per minute. */
  perMinute: 6000,
} as const;
/** Ids per list page. Gmail allows up to 500. */
const PAGE_SIZE = 500;

/** What the authorization client answered. `interactive` calls may show Google's picker and consent. */
export type GmailToken = { status: 'granted'; token: string; scopes: string[] } | { status: 'needs-consent' } | { status: 'cancelled' };

/** Android's Google authorization client (modules/gmail-auth). */
export interface GmailAuth {
  /**
   * Android's Google account picker, in the foreground: the chosen account's email, or null when
   * the person backed out. It always opens, even for an account that granted access before.
   */
  pickAccount(): Promise<string | null>;
  /**
   * A `gmail.readonly` token for `email` (null: Google picks). `interactive` may show the consent
   * screen, so only a foreground tap passes it. Otherwise a needed consent comes back as
   * `needs-consent`, with no UI.
   */
  authorize(email: string | null, interactive: boolean): Promise<GmailToken>;
  /** Drops a token from the phone's cache, so the next `authorize` asks Google for a new one. */
  clearToken(token: string): Promise<void>;
}

/** The parts of `fetch` this file uses, so tests can stand in for Google. */
export type Http = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{ status: number; json(): Promise<unknown> }>;

/** Gmail answered with an error bapp cannot act on. Carries the status only, never Gmail's message. */
export class MailProviderError extends Error {
  constructor(readonly status: number) {
    super(`Gmail didn't answer (error ${status}). Try again later.`);
    this.name = 'MailProviderError';
  }
}

/** Connect finished without read access: the consent screen's Gmail box was left unticked. */
export class MailReadAccessMissingError extends Error {
  constructor() {
    super('bapp needs permission to read Gmail. Connect again and allow it.');
    this.name = 'MailReadAccessMissingError';
  }
}

/** Connect: Google's token belongs to another account than the one picked. Nothing is saved. */
export class PickedAccountMismatchError extends Error {
  constructor() {
    super('Google answered for a different account than the one you picked. Try again.');
    this.name = 'PickedAccountMismatchError';
  }
}

/** Reconnect finished on another Google account than the mailbox's own. */
export class MailboxMismatchError extends Error {
  constructor(readonly address: string) {
    super(`Pick ${address} to reconnect it.`);
    this.name = 'MailboxMismatchError';
  }
}

/** Revoking access failed (offline, or Google did not answer). Nothing changed. */
export class MailRevokeError extends Error {
  constructor() {
    super("Couldn't remove Gmail access. Check your connection and try again.");
    this.name = 'MailRevokeError';
  }
}

/** The reason Gmail gives in `error.errors[0].reason`, if any. */
async function reasonOf(response: { json(): Promise<unknown> }): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { errors?: { reason?: unknown }[] } } | null;
    const reason = body?.error?.errors?.[0]?.reason;
    return typeof reason === 'string' ? reason : null;
  } catch {
    return null;
  }
}

/** 403 reasons that mean "slow down", not "consent gone" (Gmail's error guide: daily, user and project rate limits). */
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded']);

type Deps = { auth: GmailAuth; http: Http; store: MailboxStore; now: () => string };

export class GmailMailRepository implements MailRepository {
  readonly unitsPerMinute = GMAIL_UNITS.perMinute;
  /**
   * Gmail's `from:` with a bare domain (`from:bank.in`). Google's docs neither promise nor rule out
   * a domain match (support.google.com/mail/answer/7190), so this stays on until a real inbox shows
   * otherwise (ticket 19 phone check); a wrong match costs only sender reads, which the discovery
   * caps and the sender check filters. Set false to fall back to known senders only.
   */
  readonly senderDomainSearch = true;
  /** Tokens by mailbox id. Memory only; Android keeps its own cache. */
  private readonly tokens = new Map<string, string>();
  /** Store writes run one at a time, so two reads and writes never lose one. */
  private writes: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: Deps) {}

  listMailboxes(): Promise<Mailbox[]> {
    return this.deps.store.load();
  }

  /**
   * The account picker first, then consent for the picked account. Authorizing with no account
   * lets Google hand back a token for an account that granted access before, with no UI, so the
   * person could never pick another account (spike 06 saw this).
   */
  async connect(): Promise<Mailbox> {
    const picked = await this.deps.auth.pickAccount();
    if (picked === null) throw new MailConnectCancelledError();
    const token = await this.consent(picked);
    const address = await this.profileAddress(token);
    if (address !== picked.trim().toLowerCase()) throw new PickedAccountMismatchError();
    return this.update((list) => {
      const existing = list.find((m) => m.address === address);
      const now = this.deps.now();
      // A removed account starts again from now (only later debits count); a disconnected one keeps its time.
      const mailbox: Mailbox = existing
        ? { ...existing, state: 'connected', connectedAt: existing.state === 'removed' ? now : existing.connectedAt }
        : { id: nextId(list), address, state: 'connected', connectedAt: now };
      this.tokens.set(mailbox.id, token);
      return [existing ? list.map((m) => (m.id === mailbox.id ? mailbox : m)) : [...list, mailbox], mailbox];
    });
  }

  async reconnect(mailboxId: string): Promise<Mailbox> {
    const mailbox = (await this.deps.store.load()).find((m) => m.id === mailboxId);
    if (!mailbox) throw new MailboxNotConnectedError(mailboxId);
    const token = await this.consent(mailbox.address);
    if ((await this.profileAddress(token)) !== mailbox.address) throw new MailboxMismatchError(mailbox.address);
    const connectedAt = mailbox.state === 'removed' ? this.deps.now() : mailbox.connectedAt;
    this.tokens.set(mailboxId, token);
    return this.setMailbox(mailboxId, { state: 'connected', connectedAt });
  }

  async disconnect(mailboxId: string): Promise<void> {
    const mailbox = (await this.deps.store.load()).find((m) => m.id === mailboxId);
    if (!mailbox || mailbox.state === 'removed') return;
    await this.revoke(mailbox);
    await this.setMailbox(mailboxId, { state: 'removed' });
  }

  async disconnectAll(): Promise<void> {
    for (const mailbox of await this.deps.store.load()) {
      if (mailbox.state === 'removed') continue;
      await this.revoke(mailbox);
      // Marked at once: if a later revoke fails, this one is not left listed as connected.
      await this.setMailbox(mailbox.id, { state: 'removed' });
    }
    await this.update((): [Mailbox[], void] => [[], undefined]);
    this.tokens.clear();
  }

  async authorize(mailboxId: string): Promise<MailAuthorization> {
    const mailbox = (await this.deps.store.load()).find((m) => m.id === mailboxId);
    if (mailbox?.state !== 'connected') return 'needs-reconnect';
    return (await this.silentToken(mailbox)) === null ? 'needs-reconnect' : 'ready';
  }

  async search(mailboxId: string, query: MailQuery): Promise<MailSearch> {
    let units = 0;
    // Searched apart, so the caller knows which matches rest on a domain term alone.
    const find = async (part: MailQuery) => {
      const ids = new Set<string>();
      for (const q of gmailSearches(part)) await this.listAll(mailboxId, q, ids, () => (units += GMAIL_UNITS.list));
      return ids;
    };
    const listed = await find({ ...query, senderDomains: [] });
    const domains = await find({ ...query, senders: [] });
    const byDomain = [...domains].filter((id) => !listed.has(id));
    return { messageIds: [...listed, ...byDomain], byDomain, units };
  }

  /** Adds every message id `q` finds to `ids`, all pages. */
  private async listAll(mailboxId: string, q: string, ids: Set<string>, spent: () => void): Promise<void> {
    let pageToken: string | null = null;
    do {
      const params = new URLSearchParams({ q, maxResults: String(PAGE_SIZE) });
      if (pageToken) params.set('pageToken', pageToken);
      const body = (await this.get(mailboxId, `${API}/messages?${params.toString()}`, spent)) as {
        messages?: { id: string }[];
        nextPageToken?: string;
      };
      for (const m of body.messages ?? []) ids.add(m.id);
      pageToken = body.nextPageToken ?? null;
    } while (pageToken);
  }

  async read(mailboxId: string, messageId: string): Promise<MailRead> {
    let units = 0;
    const json = (await this.get(mailboxId, `${API}/messages/${encodeURIComponent(messageId)}?format=full`, () => (units += GMAIL_UNITS.getFull))) as GmailMessageJson;
    return { message: gmailMessage(json), units };
  }

  /**
   * `format=metadata` with only the From header; `fields` also leaves out the snippet, so no body
   * text is fetched at all.
   */
  async readSender(mailboxId: string, messageId: string): Promise<MailSenderRead> {
    let units = 0;
    const params = new URLSearchParams({ format: 'metadata', metadataHeaders: 'From', fields: 'id,internalDate,payload/headers' });
    const json = (await this.get(mailboxId, `${API}/messages/${encodeURIComponent(messageId)}?${params.toString()}`, () => (units += GMAIL_UNITS.getMetadata))) as GmailMessageJson;
    return { sender: gmailSender(json), units };
  }

  /**
   * One Gmail GET with the mailbox's token. `spent` runs for each request sent. A refused token is
   * cleared and replaced once; refused again, or consent gone, marks the mailbox `needs-reconnect`.
   */
  private async get(mailboxId: string, url: string, spent: () => void): Promise<unknown> {
    const mailbox = (await this.deps.store.load()).find((m) => m.id === mailboxId);
    if (mailbox?.state !== 'connected') throw new MailboxNotConnectedError(mailboxId);
    for (let attempt = 0; ; attempt++) {
      const token = await this.silentToken(mailbox);
      if (token === null) throw new MailboxNotConnectedError(mailboxId);
      spent();
      const response = await this.deps.http(url, { headers: { Authorization: `Bearer ${token}` } });
      if (response.status >= 200 && response.status < 300) return response.json();
      if (response.status === 401) {
        await this.forgetToken(mailboxId, token);
        if (attempt === 0) continue;
        await this.markNeedsReconnect(mailboxId);
        throw new MailboxNotConnectedError(mailboxId);
      }
      if (response.status === 429) throw new MailRateLimitError();
      if (response.status === 403) {
        if (RATE_LIMIT_REASONS.has((await reasonOf(response)) ?? '')) throw new MailRateLimitError();
        // Any other refusal (read access removed, account suspended) needs consent again.
        await this.forgetToken(mailboxId, token);
        await this.markNeedsReconnect(mailboxId);
        throw new MailboxNotConnectedError(mailboxId);
      }
      if (response.status === 404) throw new MailMessageGoneError();
      throw new MailProviderError(response.status);
    }
  }

  /** The cached token, or a new one with no UI. Null when consent is needed again: the mailbox is marked. */
  private async silentToken(mailbox: Mailbox): Promise<string | null> {
    const cached = this.tokens.get(mailbox.id);
    if (cached) return cached;
    const result = await this.deps.auth.authorize(mailbox.address, false);
    if (result.status === 'granted' && result.scopes.includes(GMAIL_READONLY)) {
      this.tokens.set(mailbox.id, result.token);
      return result.token;
    }
    await this.markNeedsReconnect(mailbox.id);
    return null;
  }

  /** Google's consent screen for one account, in the foreground. */
  private async consent(email: string | null): Promise<string> {
    const result = await this.deps.auth.authorize(email, true);
    if (result.status === 'cancelled') throw new MailConnectCancelledError();
    if (result.status !== 'granted' || !result.scopes.includes(GMAIL_READONLY)) throw new MailReadAccessMissingError();
    return result.token;
  }

  /** The address of the account the token belongs to, lower case. */
  private async profileAddress(token: string): Promise<string> {
    const response = await this.deps.http(`${API}/profile`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status !== 200) throw new MailProviderError(response.status);
    const body = (await response.json()) as { emailAddress?: unknown };
    if (typeof body.emailAddress !== 'string' || body.emailAddress === '') throw new MailProviderError(response.status);
    return body.emailAddress.trim().toLowerCase();
  }

  /**
   * Revokes bapp's access to `mailbox` at Google. A disconnected mailbox is revoked too when Google
   * still hands out a token without UI; consent already gone means nothing to revoke. Google answers
   * 400 for an expired token as well as a revoked one, so a 400 is retried once with a new token; a
   * second 400 means it was already revoked. Any other failure throws and changes nothing.
   */
  private async revoke(mailbox: Mailbox): Promise<void> {
    if (mailbox.state === 'removed') return;
    let token = this.tokens.get(mailbox.id) ?? (await this.tokenForRevoke(mailbox.address));
    for (let attempt = 0; token !== null; attempt++) {
      let status: number;
      try {
        // The token goes in the form body, so it never sits in a URL a proxy or log might keep.
        status = (await this.deps.http(REVOKE, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `token=${encodeURIComponent(token)}` })).status;
      } catch {
        throw new MailRevokeError();
      }
      if (status !== 200 && status !== 400) throw new MailRevokeError();
      await this.forgetToken(mailbox.id, token);
      if (status === 200 || attempt > 0) return;
      token = await this.tokenForRevoke(mailbox.address);
    }
  }

  /** A token to revoke with, or null when consent is already gone. Never shows UI, never marks the mailbox. */
  private async tokenForRevoke(address: string): Promise<string | null> {
    const result = await this.deps.auth.authorize(address, false);
    return result.status === 'granted' ? result.token : null;
  }

  private async forgetToken(mailboxId: string, token: string): Promise<void> {
    if (this.tokens.get(mailboxId) === token) this.tokens.delete(mailboxId);
    await this.deps.auth.clearToken(token);
  }

  /**
   * Consent lost: a connected mailbox becomes `needs-reconnect`. Checked inside the write queue, so a
   * fetch that finds out after a Remove or a Reconnect never brings back a removed mailbox.
   */
  private markNeedsReconnect(mailboxId: string): Promise<void> {
    return this.update((list): [Mailbox[], void] => {
      if (list.find((m) => m.id === mailboxId)?.state !== 'connected') return [list, undefined];
      this.tokens.delete(mailboxId);
      return [list.map((m) => (m.id === mailboxId ? { ...m, state: 'needs-reconnect' } : m)), undefined];
    });
  }

  private setMailbox(mailboxId: string, change: Partial<Mailbox>): Promise<Mailbox> {
    return this.update((list) => {
      const found = list.find((m) => m.id === mailboxId);
      if (!found) throw new MailboxNotConnectedError(mailboxId);
      const mailbox = { ...found, ...change };
      if (mailbox.state !== 'connected') this.tokens.delete(mailboxId);
      return [list.map((m) => (m.id === mailboxId ? mailbox : m)), mailbox];
    });
  }

  /** Reads the list, applies `change`, saves the new list and returns the second value. One at a time. */
  private update<T>(change: (list: Mailbox[]) => [Mailbox[], T]): Promise<T> {
    const run = this.writes.then(async () => {
      const [list, result] = change(await this.deps.store.load());
      await this.deps.store.save(list);
      return result;
    });
    this.writes = run.catch(() => undefined);
    return run;
  }
}

/** `g1`, `g2`, …: removed mailboxes stay listed, so an id is never reused until Reset forgets them all. */
function nextId(list: Mailbox[]): string {
  const n = Math.max(0, ...list.map((m) => Number(/^g(\d+)$/.exec(m.id)?.[1] ?? 0)));
  return `g${n + 1}`;
}

// Runs with TZ=Asia/Kolkata (jest setup).
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { MemoryPhoneNotificationsRepository } from '@/repositories/phone-notifications/memory';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { MailFetchState } from '@/types/fetch';
import type { Mailbox, MailMessage } from '@/types/mail';

import { movableClock } from './clock';
import type { AppEvent } from './events';
import { sequentialIds } from './ids';
import { createServices } from './index';
import { MailboxLimitError } from './mail-sync';

const CONNECTED = '2026-12-01T00:00:00.000Z';
const NOW = '2026-12-14T05:00:00.000Z';
const mailbox = (id: string, over: Partial<Mailbox> = {}): Mailbox => ({ id, address: `${id}@gmail.com`, state: 'connected', connectedAt: CONNECTED, ...over });
const DISCONNECTED = { title: 'Gmail disconnected', body: 'Reconnect mb1@gmail.com in bapp to keep counting bank email payments.' };

const hdfcEmail = (id: string): MailMessage => ({
  id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: 'You have done a UPI txn',
  body: 'Rs.85.00 has been debited from account 4321 to VPA ravi@okicici RAVI KUMAR on 14-12-26. Your UPI transaction reference number is 634800000001.',
  sentAt: NOW, receivedAt: NOW,
});

/** Consent is revoked after authorize says ready: the search is the first call to find out. */
class RevokedAfterAuthorize extends MemoryMailRepository {
  override async authorize(): Promise<'ready'> {
    return 'ready';
  }
}

async function setup(over: { mailboxes?: Mailbox[]; permission?: PermissionState; onRequest?: PermissionState; late?: boolean; fetchState?: MailFetchState } = {}) {
  const clock = movableClock(NOW);
  const mailboxes = over.mailboxes ?? [mailbox('mb1')];
  const mail = over.late ? new RevokedAfterAuthorize(mailboxes, () => clock.now()) : new MemoryMailRepository(mailboxes, () => clock.now());
  const phone = new MemoryPhoneNotificationsRepository(over.permission ?? 'granted', over.onRequest ?? 'granted');
  const repos = { ...memoryRepositories(), mail, phoneNotifications: phone };
  await repos.settings.set('onboardedAt', CONNECTED, NOW);
  if (over.fetchState) await repos.settings.set('mailFetch', over.fetchState, NOW);
  const services = createServices(repos, { clock, ids: sequentialIds() });
  const events: AppEvent['type'][] = [];
  services.events.subscribe((e) => events.push(e.type));
  return { clock, mail, phone, repos, services, events };
}

const states = async (mail: MemoryMailRepository) => Object.fromEntries((await mail.listMailboxes()).map((m) => [m.id, m.state]));

// SPEC.md section 5, connected mailboxes, and .scratch/bank-email/spec.md stories 9 to 11 and mail
// sync step 2: when consent is lost the mailbox shows disconnected, one phone notification is posted,
// and the other mailbox and SMS keep working.
describe('MailSyncService: consent lost', () => {
  it.each<{
    case: string;
    mailboxes?: Mailbox[];
    permission?: PermissionState;
    onRequest?: PermissionState;
    late?: boolean;
    refreshes: number;
    expected: { needsReconnect: string[]; posted: string[]; shown: Record<string, { title: string; body: string }>; states: Record<string, string>; searched: string[]; requests: number };
  }>([
    {
      case: 'revoked at Google: the next Refresh marks it disconnected and posts one notification',
      refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect' }, searched: [], requests: 0 },
    },
    {
      case: 'three Refreshes: still one notification',
      refreshes: 3,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect' }, searched: [], requests: 0 },
    },
    {
      case: 'revoked between authorize and search: the same, and the fetch does not fail',
      late: true, refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect' }, searched: [], requests: 0 },
    },
    {
      case: 'the other mailbox is still searched',
      mailboxes: [mailbox('mb1'), mailbox('mb2')], refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect', mb2: 'connected' }, searched: ['mb2'], requests: 0 },
    },
    {
      case: 'revoked between authorize and search, with a second mailbox: it is still searched',
      mailboxes: [mailbox('mb1'), mailbox('mb2')], late: true, refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect', mb2: 'connected' }, searched: ['mb2'], requests: 0 },
    },
    {
      case: 'notification permission not asked yet: Android asks once, then it posts',
      permission: 'undetermined', refreshes: 2,
      expected: { needsReconnect: ['mb1'], posted: ['mailbox:mb1'], shown: { 'mailbox:mb1': DISCONNECTED }, states: { mb1: 'needs-reconnect' }, searched: [], requests: 1 },
    },
    {
      case: 'notifications refused: nothing posted, the mailbox still shows disconnected',
      permission: 'undetermined', onRequest: 'denied', refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: [], shown: {}, states: { mb1: 'needs-reconnect' }, searched: [], requests: 1 },
    },
    {
      case: 'web, where bapp cannot post: nothing posted',
      permission: 'unavailable', refreshes: 1,
      expected: { needsReconnect: ['mb1'], posted: [], shown: {}, states: { mb1: 'needs-reconnect' }, searched: [], requests: 0 },
    },
  ])('$case', async ({ mailboxes, permission, onRequest, late, refreshes, expected }) => {
    const { mail, phone, services } = await setup({ mailboxes, permission, onRequest, late });
    for (const m of mailboxes ?? [mailbox('mb1')]) mail.deliver(m.id, hdfcEmail(`${m.id}-alert`));
    mail.loseConsent('mb1');
    const results = [];
    for (let i = 0; i < refreshes; i++) results.push(await services.mailSync.refresh());
    expect(results[0].fetch.needsReconnect).toEqual(expected.needsReconnect);
    expect(phone.posted).toEqual(expected.posted);
    expect(Object.fromEntries(phone.shown)).toEqual(expected.shown);
    await expect(states(mail)).resolves.toEqual(expected.states);
    expect(mail.calls.filter((c) => c.kind === 'search' && !c.query.senderDomains?.includes('bank.in')).map((c) => c.mailboxId)).toEqual(expected.searched);
    expect(phone.requests).toBe(expected.requests);
  });

  it('a disconnected mailbox tells the screens, once per loss', async () => {
    const { mail, services, events } = await setup();
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    await services.mailSync.refresh();
    expect(events.filter((e) => e === 'mailboxes-changed')).toHaveLength(1);
  });

  it('reconnected, then lost again: a second notification', async () => {
    const { mail, phone, services } = await setup();
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    await services.mailSync.reconnect('mb1');
    expect(phone.shown.size).toBe(0);
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    expect(phone.posted).toEqual(['mailbox:mb1', 'mailbox:mb1']);
  });
});

// SPEC.md section 5, connected mailboxes, and section 8, Payment detection: Connect Gmail (up to
// two mailboxes; second-mailbox.test.ts has the limit rows), Reconnect and Remove.
describe('MailSyncService.connect', () => {
  it.each<{ case: string; mailboxes: Mailbox[]; cancel?: boolean; expected: Mailbox | null | typeof MailboxLimitError; listed: Record<string, string>; events: number; searched: string[] }>([
    { case: 'no mailbox: connected now, and its first sync is due at once', mailboxes: [], expected: { id: 'mb1', address: 'mailbox1@example.com', state: 'connected', connectedAt: NOW }, listed: { mb1: 'connected' }, events: 1, searched: ['mb1'] },
    { case: 'closed at the consent screen: nothing changes, no error', mailboxes: [], cancel: true, expected: null, listed: {}, events: 0, searched: [] },
    { case: 'a removed mailbox does not count toward the limit', mailboxes: [mailbox('mb1', { state: 'removed' })], expected: { id: 'mb2', address: 'mailbox2@example.com', state: 'connected', connectedAt: NOW }, listed: { mb1: 'removed', mb2: 'connected' }, events: 1, searched: ['mb2'] },
    { case: 'two connected already: refused before any consent screen', mailboxes: [mailbox('mb1'), mailbox('mb2')], expected: MailboxLimitError, listed: { mb1: 'connected', mb2: 'connected' }, events: 0, searched: [] },
    { case: 'one connected and one disconnected: refused, Reconnect is the way back', mailboxes: [mailbox('mb1'), mailbox('mb2', { state: 'needs-reconnect' })], expected: MailboxLimitError, listed: { mb1: 'connected', mb2: 'needs-reconnect' }, events: 0, searched: [] },
  ])('$case', async ({ mailboxes, cancel, expected, listed, events, searched }) => {
    const { mail, services, events: seen } = await setup({ mailboxes });
    if (cancel) mail.cancelNextConnect();
    if (typeof expected === 'function') await expect(services.mailSync.connect()).rejects.toBeInstanceOf(expected);
    else await expect(services.mailSync.connect()).resolves.toEqual(expected);
    await expect(states(mail)).resolves.toEqual(listed);
    expect(seen.filter((e) => e === 'mailboxes-changed')).toHaveLength(events);
    // Connect returns once consent does: the first sync runs from the due timer, not inside connect.
    expect(mail.calls).toEqual([]);
    expect(services.mailSync.nextDue()).toBe(searched.length > 0 ? NOW : null);
    await services.mailSync.due();
    expect(mail.calls.filter((c) => c.kind === 'search' && !c.query.senderDomains?.includes('bank.in')).map((c) => c.mailboxId)).toEqual(searched);
  });

  it('the first sync fails: connect still resolves, the mailbox stays connected, and due() carries the error to the banner', async () => {
    const { mail, services } = await setup({ mailboxes: [] });
    mail.search = async () => {
      throw new Error('Network request failed');
    };
    await expect(services.mailSync.connect()).resolves.toMatchObject({ state: 'connected' });
    await expect(services.mailSync.due()).rejects.toThrow('Network request failed');
    await expect(states(mail)).resolves.toEqual({ mb1: 'connected' });
  });
});

describe('MailSyncService.reconnect', () => {
  it.each<{ case: string; cancel?: boolean; expected: Mailbox | null; state: string; shown: number }>([
    { case: 'consent again: connected, keeps its connection time, notification removed', expected: mailbox('mb1'), state: 'connected', shown: 0 },
    { case: 'closed at the consent screen: still disconnected, notification stays', cancel: true, expected: null, state: 'needs-reconnect', shown: 1 },
  ])('$case', async ({ cancel, expected, state, shown }) => {
    const { mail, phone, services } = await setup();
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    if (cancel) mail.cancelNextConnect();
    await expect(services.mailSync.reconnect('mb1')).resolves.toEqual(expected);
    await expect(states(mail)).resolves.toEqual({ mb1: state });
    expect(phone.shown.size).toBe(shown);
  });

  it('Reconnect fetches at once, even right after a good fetch, so what arrived while disconnected is found', async () => {
    const { mail, services } = await setup({ fetchState: { mailboxes: { mb1: { lastSuccessAt: NOW, read: {}, minute: null, backoff: null } }, day: null } });
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    await services.mailSync.reconnect('mb1');
    expect(services.mailSync.nextDue()).toBe(NOW);
    await services.mailSync.due();
    expect(mail.calls.filter((c) => c.kind === 'search' && !c.query.senderDomains?.includes('bank.in'))).toHaveLength(1);
  });

  it('a Refresh that started before Reconnect is not joined: it skipped the disconnected mailbox, so a new fetch runs', async () => {
    const { mail, services } = await setup({ mailboxes: [mailbox('mb1', { state: 'needs-reconnect' }), mailbox('mb2')] });
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let searching = () => undefined as void;
    const searched = new Promise<void>((resolve) => {
      searching = resolve;
    });
    const search = mail.search.bind(mail);
    mail.search = async (id, query) => {
      if (id === 'mb2') {
        searching();
        await gate;
      }
      return search(id, query);
    };
    const refresh = services.mailSync.refresh();
    await searched;
    await services.mailSync.reconnect('mb1');
    const due = services.mailSync.due();
    release();
    await Promise.all([refresh, due]);
    expect(mail.calls.filter((c) => c.kind === 'search' && !c.query.senderDomains?.includes('bank.in')).map((c) => c.mailboxId)).toEqual(['mb2', 'mb1', 'mb2']);
  });
});

// Stories 7 and 8: removing a mailbox revokes access; entries already made from it stay.
describe('MailSyncService.remove', () => {
  it('revokes, forgets its fetch state, removes its notification and tells the screens; entries stay', async () => {
    const { mail, phone, repos, services, events } = await setup({
      fetchState: { mailboxes: { mb1: { lastSuccessAt: NOW, read: {}, minute: null, backoff: null } }, day: { key: '2026-12-14', units: 65 } },
    });
    mail.loseConsent('mb1');
    await services.mailSync.refresh();
    const entriesBefore = await repos.entries.list({ direction: 'out', limit: 50 });
    await services.mailSync.remove('mb1');
    await expect(states(mail)).resolves.toEqual({ mb1: 'removed' });
    expect(phone.shown.size).toBe(0);
    await expect(services.settings.get('mailFetch')).resolves.toEqual({ mailboxes: {}, day: { key: '2026-12-14', units: 65 } });
    expect(events.filter((e) => e === 'mailboxes-changed').length).toBeGreaterThanOrEqual(2);
    await expect(repos.entries.list({ direction: 'out', limit: 50 })).resolves.toEqual(entriesBefore);
  });

  it('revoking fails: throws, the mailbox stays connected', async () => {
    const { mail, services } = await setup();
    mail.disconnect = async () => {
      throw new Error("Couldn't remove Gmail access. Check your connection and try again.");
    };
    await expect(services.mailSync.remove('mb1')).rejects.toThrow("Couldn't remove Gmail access");
    await expect(states(mail)).resolves.toEqual({ mb1: 'connected' });
  });

  it('Remove while a fetch is running: the fetch ends first, so its fetch state does not come back', async () => {
    const { mail, services } = await setup();
    mail.deliver('mb1', hdfcEmail('mb1-alert'));
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let searching = () => undefined as void;
    const searched = new Promise<void>((resolve) => {
      searching = resolve;
    });
    const search = mail.search.bind(mail);
    mail.search = async (id, query) => {
      searching();
      await gate;
      return search(id, query);
    };
    // The held search goes on only after revoking is done and Remove has had time to finish.
    const disconnect = mail.disconnect.bind(mail);
    mail.disconnect = async (id) => {
      await disconnect(id);
      setTimeout(release, 0);
    };
    const refresh = services.mailSync.refresh();
    await searched;
    await services.mailSync.remove('mb1');
    await refresh;
    expect((await services.settings.get('mailFetch')).mailboxes).toEqual({});
  });

  it('after Remove, Connect Gmail is allowed again', async () => {
    const { services } = await setup();
    await services.mailSync.remove('mb1');
    await expect(services.mailSync.connect()).resolves.toMatchObject({ state: 'connected' });
  });
});

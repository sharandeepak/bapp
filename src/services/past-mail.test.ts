import { MemoryMailRepository, READ_UNITS, SEARCH_UNITS } from '@/repositories/mail/memory';
import { MemorySettingsRepository } from '@/repositories/settings/memory';
import type { Mailbox, MailMessage } from '@/types/mail';
import type { ReadSignal } from '@/types/signals';

import { movableClock } from './clock';
import { PAST_MAIL, PastMailReader } from './past-mail';
import { SettingsService } from './settings-service';

const NOW = '2026-12-20T05:00:00.000Z';
const FROM = '2026-11-20T05:00:00.000Z';
const DAY = 24 * 60 * 60_000;
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const mailbox = (id: string, over: Partial<Mailbox> = {}): Mailbox => ({ id, address: `${id}@example.com`, state: 'connected', connectedAt: NOW, ...over });

const hdfc = (id: string, msAgo: number, over: Partial<MailMessage> = {}): MailMessage => ({
  id, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject: '❗  You have done a UPI txn. Check details!',
  body: `Dear Customer,\n\nRs.200.00 has been debited from account 4321 to VPA sharmatea@ybl SHARMA TEA STALL on 14-12-26. Your UPI transaction reference number is 6348${id.replace(/\D/g, '').padStart(8, '0')}.\n\nWarm Regards,\nHDFC Bank`,
  sentAt: ago(msAgo), receivedAt: ago(msAgo), ...over,
});

function setup(boxes: Mailbox[] = [mailbox('mb1')], onWait?: () => void) {
  const clock = movableClock(NOW);
  const mail = new MemoryMailRepository(boxes);
  const settings = new SettingsService(new MemorySettingsRepository(), clock);
  const waits: number[] = [];
  const reader = new PastMailReader({ mail }, { clock, settings }, async (ms) => {
    waits.push(ms);
    onWait?.();
    clock.advance(ms);
  });
  const batches: ReadSignal[][] = [];
  const read = (stop: AbortSignal = new AbortController().signal, onBatch?: () => void) =>
    reader.read({ from: FROM, to: NOW }, (b) => { batches.push(b); onBatch?.(); }, stop);
  const reads = () => mail.calls.filter((c) => c.kind === 'read').length;
  return { clock, mail, settings, reader, waits, batches, read, reads };
}
const ids = (batches: ReadSignal[][]) => batches.flat().map((s) => s.messageId);

// SPEC.md section 5, bank email: onboarding's 30-day read. It queues nothing and has its own daily allowance.
describe('PastMailReader', () => {
  it.each<{ case: string; emails: MailMessage[]; expected: string[] }>([
    { case: 'empty mailbox', emails: [], expected: [] },
    { case: 'payments from before the connection count, newest first', emails: [hdfc('1', 5 * DAY), hdfc('2', DAY)], expected: ['2', '1'] },
    { case: 'exactly 30 days back', emails: [hdfc('1', 30 * DAY)], expected: ['1'] },
    { case: 'past 30 days', emails: [hdfc('1', 30 * DAY + 1)], expected: [] },
    { case: 'not a debit', emails: [hdfc('1', DAY, { body: 'Rs.200.00 has been credited to your account 4321.' })], expected: [] },
    { case: 'another sender', emails: [hdfc('1', DAY, { from: 'Shop <hello@shop.example>' })], expected: [] },
  ])('$case', async ({ emails, expected }) => {
    const { mail, batches, read } = setup();
    for (const m of emails) mail.deliver('mb1', m);
    await expect(read()).resolves.toEqual({ complete: true });
    expect(ids(batches)).toEqual(expected);
  });

  it('sends batches as it reads', async () => {
    const { mail, batches, read } = setup();
    for (let i = 0; i < PAST_MAIL.batch + 1; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    await read();
    expect(batches.map((b) => b.length)).toEqual([PAST_MAIL.batch, 1]);
  });

  it('waits for the next minute at half the provider limit, and shows what it has first', async () => {
    const { mail, waits, batches, read } = setup();
    for (let i = 0; i < 60; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    const seen: number[] = [];
    await expect(read()).resolves.toEqual({ complete: true });
    for (const b of batches) seen.push(b.length);
    expect(waits).toEqual([MIN]);
    expect(ids(batches)).toHaveLength(60);
  });

  it('stops at its own daily allowance and leaves the normal checks their units', async () => {
    const { mail, settings, read, reads } = setup();
    const most = Math.ceil((PAST_MAIL.dailyUnits - SEARCH_UNITS) / READ_UNITS);
    for (let i = 0; i < most + 5; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    await expect(read()).resolves.toEqual({ complete: false });
    expect(reads()).toBe(most);
    await expect(settings.get('mailFetch')).resolves.toEqual({ mailboxes: {}, day: null });
    await expect(settings.get('pastMailUnits')).resolves.toMatchObject({ units: SEARCH_UNITS + most * READ_UNITS });
    await expect(settings.get('emailQueue')).resolves.toEqual([]);
  });

  it('gets a new allowance the next day', async () => {
    const { mail, clock, settings, read, batches } = setup();
    await settings.set('pastMailUnits', { key: '2026-12-20', units: PAST_MAIL.dailyUnits });
    mail.deliver('mb1', hdfc('1', DAY));
    await expect(read()).resolves.toEqual({ complete: false });
    clock.advance(DAY);
    await expect(read()).resolves.toEqual({ complete: true });
    expect(ids(batches)).toEqual(['1']);
  });

  it('reads each email once while bapp stays open', async () => {
    const { mail, batches, read, reads } = setup();
    mail.deliver('mb1', hdfc('1', DAY));
    await read();
    await read();
    expect(reads()).toBe(1);
    expect(ids(batches)).toEqual(['1', '1']);
  });

  // Back to the real number, or Category check after onboarding, reads again on the same day.
  it.each<{ case: string; newer: MailMessage[] }>([
    { case: 'same emails', newer: [] },
    { case: 'one came since, which it may not open', newer: [hdfc('9', MIN)] },
  ])('a second read past the daily allowance still hands over what is known: $case', async ({ newer }) => {
    const { mail, settings, batches, read, reads } = setup();
    mail.deliver('mb1', hdfc('1', DAY));
    mail.deliver('mb1', hdfc('2', 2 * DAY));
    await read();
    for (const m of newer) mail.deliver('mb1', m);
    for (const left of [0, SEARCH_UNITS]) {
      batches.length = 0;
      await settings.set('pastMailUnits', { key: '2026-12-20', units: PAST_MAIL.dailyUnits - left });
      await expect(read()).resolves.toEqual({ complete: left > 0 && newer.length === 0 });
      expect(ids(batches).sort()).toEqual(['1', '2']);
    }
    expect(reads()).toBe(2);
  });

  it.each<{ case: string; limited: number; expected: { complete: boolean; waits: number[] } }>([
    { case: 'one rate limit: waits 1 s and goes on', limited: 1, expected: { complete: true, waits: [1000] } },
    { case: 'two in a row: 1 s then 2 s', limited: 2, expected: { complete: true, waits: [1000, 2000] } },
    { case: 'too many in a row: gives up', limited: 99, expected: { complete: false, waits: [1000, 2000, 4000, 8000] } },
  ])('$case', async ({ limited, expected }) => {
    const { mail, waits, read } = setup();
    mail.deliver('mb1', hdfc('1', DAY));
    mail.rateLimit(limited);
    const { complete } = await read();
    expect({ complete, waits }).toEqual(expected);
  });

  it('stops between emails when asked', async () => {
    const { mail, read, reads } = setup();
    for (let i = 0; i < 25; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    const stop = new AbortController();
    await expect(read(stop.signal, () => stop.abort())).resolves.toEqual({ complete: false });
    expect(reads()).toBe(PAST_MAIL.batch);
  });

  it('stops while it waits for the next minute, and spends nothing more', async () => {
    const stop = new AbortController();
    const { mail, settings, batches, read, reads } = setup([mailbox('mb1')], () => stop.abort());
    for (let i = 0; i < 60; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    await expect(read(stop.signal)).resolves.toEqual({ complete: false });
    expect(reads()).toBeLessThan(60);
    expect(ids(batches)).toHaveLength(reads());
    await expect(settings.get('pastMailUnits')).resolves.toMatchObject({ units: SEARCH_UNITS + reads() * READ_UNITS });
  });

  it('a second read waits for the one before it, and a stopped one lets it start', async () => {
    const { mail, read, reads } = setup();
    for (let i = 0; i < 25; i++) mail.deliver('mb1', hdfc(String(i), (i + 1) * 60 * MIN));
    const stop = new AbortController();
    const first = read(stop.signal, () => stop.abort());
    const second = read();
    await expect(first).resolves.toEqual({ complete: false });
    await expect(second).resolves.toEqual({ complete: true });
    expect(reads()).toBe(25);
  });

  it('reads the other mailbox when one lost its consent', async () => {
    const { mail, batches, read } = setup([mailbox('mb1'), mailbox('mb2'), mailbox('mb3', { state: 'removed' })]);
    mail.deliver('mb2', hdfc('1', DAY));
    mail.loseConsent('mb1');
    await expect(read()).resolves.toEqual({ complete: false });
    expect(ids(batches)).toEqual(['1']);
  });

  it('skips an email deleted since the search', async () => {
    const { mail, read, batches } = setup();
    mail.deliver('mb1', hdfc('1', DAY));
    mail.deliver('mb1', hdfc('2', 2 * DAY));
    const { MailMessageGoneError } = jest.requireActual<typeof import('@/repositories/mail')>('@/repositories/mail');
    const real = mail.read.bind(mail);
    jest.spyOn(mail, 'read').mockImplementation(async (box, id) => { if (id === '1') throw new MailMessageGoneError(); return real(box, id); });
    await expect(read()).resolves.toEqual({ complete: true });
    expect(ids(batches)).toEqual(['2']);
  });

  it('hands over what it found, saves the units, then throws a network failure', async () => {
    const { mail, settings, read, batches } = setup();
    mail.deliver('mb1', hdfc('1', DAY));
    mail.deliver('mb1', hdfc('2', 2 * DAY));
    const real = mail.read.bind(mail);
    jest.spyOn(mail, 'read').mockImplementation(async (box, id) => { if (id === '2') throw new Error('No network'); return real(box, id); });
    await expect(read()).rejects.toThrow('No network');
    expect(ids(batches)).toEqual(['1']);
    await expect(settings.get('pastMailUnits')).resolves.toMatchObject({ units: SEARCH_UNITS + READ_UNITS });
  });
});

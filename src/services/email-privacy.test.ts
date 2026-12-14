// SPEC.md section 5, bank email privacy, and .scratch/bank-email/spec.md story 56: email text is
// never stored, logged or sent anywhere, crash reports included. Only the parsed fields are kept, and
// "Share sample" sends one alert with digits masked, only when you tap it.
//
// Every repository is wrapped so each call is recorded: that is everything bapp stores or sends off
// the phone (database, share sheet, files, UPI apps, the card, the mail provider's own queries).
// Every console call is recorded too (Android keeps it in the system log), and every error a fetch
// throws, which is what a screen, a crash report or a log would carry. Each test email carries marker
// words in parts no parser reads, and the test fails if a marker reaches any of them.
import { MemoryMailRepository } from '@/repositories/mail/memory';
import { memoryRepositories } from '@/testing/services';
import type { Mailbox, MailMessage } from '@/types/mail';

import * as bankEmailParse from './bank-email-parse';
import { movableClock } from './clock';
import { sequentialIds } from './ids';
import { createServices, type Repositories } from './index';

const NOW = '2026-12-14T05:03:00.000Z';
const SENT = '2026-12-14T05:01:00.000Z';
const MAILBOX: Mailbox = { id: 'mb1', address: 'me@example.com', state: 'connected', connectedAt: '2026-12-01T00:00:00.000Z' };
/** A number only the email carries, outside every parsed field. Masked to "#" wherever it may appear. */
const SECRET_DIGITS = '90876543';

type Kind = 'debit' | 'credit' | 'statement' | 'unreadable' | 'broken';
/** The marker word in an email of each kind: in the greeting, the subject and the footer, which no parser reads. */
const marker = (kind: Kind) => `Zq${kind}marker`;
const SENTENCES: Record<Kind, string> = {
  debit: 'Rs.85.00 has been debited from account 4321 to VPA ravi@okicici RAVI KUMAR on 14-12-26. Your UPI transaction reference number is 634800000001.',
  credit: 'Rs.500.00 is successfully credited to your account **4321 on 14-12-26.',
  statement: 'Your account statement for November is ready.',
  unreadable: 'Your account 4321 has been debited for a UPI txn on 14-12-26.',
  // A template a bank's own parse function cannot read: the parser throws with the email in its message.
  broken: 'BROKEN template debited',
};

function email(kind: Kind): MailMessage {
  const subject = kind === 'statement' ? `Your e-statement UPI txn ${marker(kind)}` : `You have done a UPI txn ${marker(kind)}`;
  const body = `Dear ${marker(kind)},\n\n${SENTENCES[kind]}\n\nCustomer ID ${SECRET_DIGITS}. Sent to ${marker(kind)}@example.com.\n\nWarm Regards,\nHDFC Bank`;
  return { id: `m-${kind}`, from: 'HDFC Bank InstaAlerts <alerts@hdfcbank.bank.in>', subject, body, receivedAt: SENT, sentAt: SENT };
}
const KINDS: Kind[] = ['debit', 'credit', 'statement', 'unreadable', 'broken'];

type Call = { repo: string; method: string; args: string };

/** Wraps every repository method so each call's arguments are recorded while `on()` is true. */
function recorded(repos: Repositories, on: () => boolean, calls: Call[]): Repositories {
  const wrapped = {} as Record<string, unknown>;
  for (const [name, repo] of Object.entries(repos)) {
    wrapped[name] = new Proxy(repo as object, {
      get(target, prop, receiver) {
        const value: unknown = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          if (on()) calls.push({ repo: name, method: String(prop), args: JSON.stringify(args) ?? '' });
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  }
  return wrapped as Repositories;
}

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const;

/** Every text an error carries out of the app: name, message, stack, and any extra fields. */
const errorText = (error: unknown) =>
  error instanceof Error ? [error.name, error.message, error.stack ?? '', JSON.stringify(error), String(error.cause ?? '')].join('\n') : String(error);

async function setup(fail?: (repos: Repositories, mail: MemoryMailRepository) => void) {
  const clock = movableClock(NOW);
  const mail = new MemoryMailRepository([MAILBOX], () => clock.now());
  for (const kind of KINDS) mail.deliver('mb1', email(kind));
  const base = { ...memoryRepositories(), mail };
  await base.settings.set('onboardedAt', MAILBOX.connectedAt, NOW);
  const calls: Call[] = [];
  let recording = true;
  const repos = recorded(base, () => recording, calls);
  fail?.(base, mail);
  const services = createServices(repos, { clock, ids: sequentialIds() });
  const logged: string[] = [];
  const spies = CONSOLE.map((level) => jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map((a) => (a instanceof Error ? errorText(a) : JSON.stringify(a) ?? String(a))).join(' '))));
  return { services, calls, logged, stop: () => ((recording = false), spies.forEach((s) => s.mockRestore())) };
}

let parse: jest.SpyInstance;
beforeEach(() => {
  const real = jest.requireActual<typeof bankEmailParse>('./bank-email-parse').parseBankEmail;
  parse = jest.spyOn(bankEmailParse, 'parseBankEmail').mockImplementation((bank, message) => {
    if (message.body.includes('BROKEN')) throw new Error(`Cannot read: ${message.subject} ${message.body}`);
    return real(bank, message);
  });
});
afterEach(() => parse.mockRestore());

/** Where each kind's marker word may appear: only an unreadable alert's masked sample, and only in the two places that hold it. */
const MAY_HOLD_SAMPLE = (call: Call) => (call.repo === 'settings' && call.args.startsWith('["unreadableEmails"')) || (call.repo === 'files' && call.method === 'writeText');
const SAMPLED: Kind[] = ['unreadable', 'broken'];

function leaks(texts: string[]): string[] {
  return texts.flatMap((text) => [SECRET_DIGITS, ...KINDS.map(marker)].filter((secret) => text.includes(secret)).map((secret) => `${secret} in ${text.slice(0, 200)}`));
}

describe('Bank email privacy: a Refresh, the screen and Share sample', () => {
  it('no email text is stored, logged or sent, except the masked sample when Share is tapped', async () => {
    const { services, calls, logged, stop } = await setup();

    const refresh = await services.mailSync.refresh();
    const view = await services.paymentDetection.unreadableEmails();
    const shareCallsBefore = calls.filter((c) => c.repo === 'sharer' || c.repo === 'files').length;
    const share = await services.paymentDetection.shareUnreadableSample();
    stop();

    // The run did what it should: one debit placed, two unreadable counted, the sample shared once.
    expect(refresh.fetch).toMatchObject({ read: 5, queued: 1, unreadable: { hdfc: 2 } });
    expect(view).toEqual({ count: 2, line: "2 bank emails couldn't be read" });
    expect(shareCallsBefore).toBe(0);
    expect(share).toMatchObject({ count: 2, shared: true });

    // Nothing logged, and nothing in what the screen was given.
    expect(leaks(logged)).toEqual([]);
    expect(leaks([JSON.stringify(refresh), JSON.stringify(view), JSON.stringify(share)])).toEqual([]);
    // No repository call carries email text, except the masked sample in its two places.
    const outside = calls.filter((c) => !MAY_HOLD_SAMPLE(c));
    expect(leaks(outside.map((c) => `${c.repo}.${c.method} ${c.args}`))).toEqual([]);
    // The masked sample holds no digit from the email, and no text of an email that was read.
    const sampled = calls.filter(MAY_HOLD_SAMPLE).map((c) => c.args);
    expect(sampled.length).toBeGreaterThan(0);
    for (const text of sampled) {
      expect(text).not.toContain(SECRET_DIGITS);
      for (const kind of KINDS.filter((k) => !SAMPLED.includes(k))) expect(text).not.toContain(marker(kind));
    }
  });
});

// Each failure a fetch can meet: the error that reaches the screen (and any crash report or log)
// carries no email text.
describe('Bank email privacy: errors', () => {
  it.each<{ case: string; fail: (repos: Repositories, mail: MemoryMailRepository) => void; rejects?: false }>([
    // Ticket 08: a rate limit backs off the mailbox and Refresh resolves with the paused reason.
    { case: 'the provider rate-limits a read', fail: (_, mail) => mail.rateLimit(2), rejects: false },
    {
      case: 'a read fails part way',
      fail: (_, mail) => {
        const read = mail.read.bind(mail);
        mail.read = async (mailboxId, messageId) => {
          if (messageId === 'm-statement') throw new Error('Message m-statement not found');
          return read(mailboxId, messageId);
        };
      },
    },
    {
      case: 'saving the unreadable count fails',
      fail: (repos) => {
        repos.settings.set = async () => {
          throw new Error('database is locked');
        };
      },
    },
    {
      case: 'saving a signal fails',
      fail: (repos) => {
        repos.paymentSignals.insert = async () => {
          throw new Error('disk I/O error');
        };
      },
    },
  ])('$case: the error carries no email text', async ({ fail, rejects = true }) => {
    const { services, logged, stop } = await setup(fail);
    const outcome = await services.mailSync.refresh().then(
      (result) => ({ error: null, shown: result.paused ?? '' }),
      (e: unknown) => ({ error: e, shown: errorText(e) }),
    );
    stop();
    expect(outcome.error !== null).toBe(rejects);
    expect(leaks([outcome.shown])).toEqual([]);
    expect(leaks(logged)).toEqual([]);
  });

  it('a parser that throws with the email in its message: the fetch goes on and the message is dropped', async () => {
    const { services, logged, stop } = await setup();
    const result = await services.mailSync.refresh();
    stop();
    expect(parse).toHaveBeenCalled();
    expect(result.fetch.unreadable).toEqual({ hdfc: 2 });
    expect(leaks(logged)).toEqual([]);
  });
});

// .scratch/bank-email/spec.md, "Finding banks with unknown senders": an alert from a bank bapp
// cannot read is counted from its sender alone. Its subject and body are never read during a fetch,
// so they can reach nothing; Share sample reads it on the tap and sends it with digits masked.
describe('Bank email privacy: a bank bapp cannot read yet', () => {
  const CANARA_MARKER = 'Zqcanaramarker';
  const canara: MailMessage = {
    id: 'c1',
    from: 'Canara Bank <alerts@canarabank.bank.in>',
    subject: `Debit alert ${CANARA_MARKER}`,
    body: `Dear ${CANARA_MARKER}, A/c XX1234 debited Rs 50.00. Customer ID ${SECRET_DIGITS}.`,
    receivedAt: SENT,
    sentAt: SENT,
  };
  /** The tap's file: the only place the masked alert may go. */
  const SHARED = (call: Call) => call.repo === 'files' && call.method === 'writeText';
  const canaraLeaks = (texts: string[]) => texts.filter((t) => t.includes(CANARA_MARKER) || t.includes(SECRET_DIGITS));

  it('a Refresh counts it without reading it; only Share reads it, and sends no digit', async () => {
    const clock = movableClock(NOW);
    const mail = new MemoryMailRepository([MAILBOX], () => clock.now());
    mail.deliver('mb1', canara);
    const base = { ...memoryRepositories(), mail };
    await base.settings.set('onboardedAt', MAILBOX.connectedAt, NOW);
    const calls: Call[] = [];
    const repos = recorded(base, () => true, calls);
    const services = createServices(repos, { clock, ids: sequentialIds() });
    const logged: string[] = [];
    const spies = CONSOLE.map((level) => jest.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(JSON.stringify(args))));
    try {
      const refresh = await services.mailSync.refresh();
      const view = await services.paymentDetection.unsupportedBanks();
      expect(mail.calls.map((c) => c.kind)).toEqual(['search', 'search', 'sender']);
      expect(view.map((v) => v.line)).toEqual(['Found alerts from Canara Bank. Not supported yet']);

      const share = await services.paymentDetection.shareUnsupportedSample('canara');
      expect(share).toMatchObject({ count: 1, shared: true });
      expect(mail.calls.map((c) => c.kind)).toEqual(['search', 'search', 'sender', 'read']);

      expect(canaraLeaks([...logged, JSON.stringify(refresh), JSON.stringify(view), JSON.stringify(share)])).toEqual([]);
      expect(canaraLeaks(calls.filter((c) => !SHARED(c)).map((c) => `${c.repo}.${c.method} ${c.args}`))).toEqual([]);
      const sent = calls.filter(SHARED).map((c) => c.args);
      expect(sent).toHaveLength(1);
      expect(sent[0]).not.toContain(SECRET_DIGITS);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});

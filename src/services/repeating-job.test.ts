import { MemoryMailRepository } from '@/repositories/mail/memory';
import { subscription } from '@/repositories/subscriptions/contract';
import { memoryRepositories } from '@/testing/services';
import type { Mailbox } from '@/types/mail';
import type { Subscription } from '@/types/subscriptions';

import { fixedClock } from './clock';
import { createServices } from './index';
import { sequentialIds } from './ids';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = '2026-12-14T05:00:00.000Z'; // 10:30 in India
const NIGHT = '2026-12-14T18:30:00.000Z'; // 00:00 in India
const mailbox: Mailbox = { id: 'mb1', address: 'mb1@example.com', state: 'connected', connectedAt: '2026-12-01T00:00:00.000Z' };

async function setup({ now = DAY, mailboxes = [] as Mailbox[], subscriptions = [] as Partial<Subscription>[] }) {
  const repos = { ...memoryRepositories(), mail: new MemoryMailRepository(mailboxes) };
  await repos.settings.set('onboardedAt', DAY, DAY);
  for (const [i, over] of subscriptions.entries()) await repos.subscriptions.insert(subscription(`s${i}`, { reminders: [], ...over }), now);
  return { repos, services: createServices(repos, { clock: fixedClock(now), ids: sequentialIds() }) };
}

// SPEC.md section 15, refresh without opening bapp (ADR 0003): one owner works out the interval of
// the repeating background job from both needs, mailboxes and subscriptions.
describe('the repeating background job', () => {
  it.each<{ case: string; now?: string; mailboxes?: Mailbox[]; subscriptions?: Partial<Subscription>[]; expected: number | null }>([
    { case: 'neither: none', expected: null },
    { case: 'a mailbox by day: 30 minutes', mailboxes: [mailbox], expected: 30 * MIN },
    { case: 'a subscription and no mailbox: 12 hours', subscriptions: [{}], expected: 12 * HOUR },
    { case: 'a trial counts', subscriptions: [{ state: 'trial', trialEndsOn: '2026-12-16' }], expected: 12 * HOUR },
    { case: 'both by day: the mail interval', mailboxes: [mailbox], subscriptions: [{}], expected: 30 * MIN },
    { case: 'both at night: the mail interval', now: NIGHT, mailboxes: [mailbox], subscriptions: [{}], expected: 2 * HOUR },
    { case: 'a mailbox that needs a reconnect and a subscription: 12 hours', mailboxes: [{ ...mailbox, state: 'needs-reconnect' }], subscriptions: [{}], expected: 12 * HOUR },
    { case: 'only cancelled subscriptions: none', subscriptions: [{ state: 'cancelled' }], expected: null },
    { case: 'only subscriptions with reminders off: none', subscriptions: [{ remindersOn: false }], expected: null },
    { case: 'one of three needs it', subscriptions: [{ state: 'cancelled' }, { remindersOn: false }, {}], expected: 12 * HOUR },
  ])('$case', async ({ expected, ...over }) => {
    const { repos, services } = await setup(over);
    await services.mailSync.opened();
    expect(repos.backgroundJobs.repeatMs).toBe(expected);
  });

  it('disconnecting the last mailbox keeps the job while a subscription needs it', async () => {
    const { repos, services } = await setup({ mailboxes: [mailbox], subscriptions: [{}] });
    await services.mailSync.opened();
    await repos.mail.disconnect('mb1');
    // A wake with bapp closed starts a new JS process.
    await createServices(repos, { clock: fixedClock(DAY), ids: sequentialIds() }).mailSync.background();
    expect(repos.backgroundJobs.intervals).toEqual([30 * MIN, 12 * HOUR]);
  });

  it('a wake with no mailbox makes no Gmail call and leaves an unchanged job alone', async () => {
    const { repos, services } = await setup({ subscriptions: [{}] });
    const search = jest.spyOn(repos.mail, 'search');
    await services.mailSync.left();
    expect(await services.mailSync.background()).toBeNull();
    expect(await services.mailSync.background()).toBeNull();
    expect({ intervals: repos.backgroundJobs.intervals, searches: search.mock.calls.length }).toEqual({ intervals: [12 * HOUR], searches: 0 });
  });

  it('a refresh after a subscription changed starts, then drops, the job', async () => {
    const { repos, services } = await setup({});
    await repos.subscriptions.insert(subscription('new'), DAY);
    await services.repeatingJob.refresh();
    expect(repos.backgroundJobs.repeatMs).toBe(12 * HOUR);
    await services.repeatingJob.refresh();
    expect(repos.backgroundJobs.intervals).toEqual([12 * HOUR]);
    await repos.subscriptions.update('new', { state: 'cancelled' }, DAY);
    await services.repeatingJob.refresh();
    expect(repos.backgroundJobs.repeatMs).toBeNull();
  });

  it('Reset app drops it', async () => {
    const { repos, services } = await setup({ mailboxes: [mailbox], subscriptions: [{}] });
    await services.mailSync.opened();
    await services.mailSync.forget();
    expect(repos.backgroundJobs.repeatMs).toBeNull();
  });
});

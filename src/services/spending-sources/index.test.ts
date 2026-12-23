import { MemoryMailRepository } from '@/repositories/mail/memory';
import { sampleEmails } from '@/repositories/mail/samples';
import { MemorySmsInboxRepository } from '@/repositories/sms-inbox/memory';
import { sampleSms } from '@/repositories/sms-inbox/samples';
import { fixedClock } from '@/services/clock';
import { sequentialIds } from '@/services/ids';
import { createServices } from '@/services';
import { memoryRepositories } from '@/testing/services';
import type { PermissionState } from '@/types/device';
import type { Mailbox } from '@/types/mail';

const NOW = '2026-12-20T05:00:00.000Z';
const box = (state: Mailbox['state']): Mailbox => ({ id: 'mb1', address: 'me@example.com', state, connectedAt: NOW });

type Phone = { sms?: PermissionState; afterAsk?: PermissionState; smsEnabled?: boolean; mailboxes?: Mailbox[]; android?: boolean };
async function setup({ sms = 'undetermined', afterAsk = sms, smsEnabled = false, mailboxes = [], android = true }: Phone = {}) {
  const smsInbox = new MemorySmsInboxRepository(sms);
  if (android) {
    let state = sms;
    Object.assign(smsInbox, { simulate: undefined, permission: async () => state, requestPermission: async () => (state = afterAsk) });
  }
  const mail = new MemoryMailRepository(mailboxes);
  const repos = { ...memoryRepositories(), smsInbox, mail };
  jest.spyOn(repos.deviceSettings, 'available').mockReturnValue(android);
  const services = createServices(repos, { clock: fixedClock(NOW), ids: sequentialIds() });
  await services.settings.set('smsEnabled', smsEnabled);
  const source = (id: 'sms' | 'email') => services.spending.sources.find((s) => s.id === id)!;
  return { repos, services, mail, source };
}

// SPEC.md section 7, F1: the places a past payment can be read from.
describe('spending sources', () => {
  it('offers bank SMS first, then Gmail', async () => {
    const { services } = await setup();
    expect(services.spending.sources.map((s) => s.id)).toEqual(['sms', 'email']);
  });

  it.each<{ case: string; phone: Phone; expected: { sms: string; email: string } }>([
    { case: 'a new Android phone', phone: {}, expected: { sms: 'off', email: 'off' } },
    { case: 'SMS allowed and on', phone: { sms: 'granted', smsEnabled: true }, expected: { sms: 'ready', email: 'off' } },
    { case: 'SMS allowed, Read bank SMS off', phone: { sms: 'granted' }, expected: { sms: 'off', email: 'off' } },
    { case: 'SMS denied', phone: { sms: 'denied' }, expected: { sms: 'off', email: 'off' } },
    { case: 'Gmail connected', phone: { mailboxes: [box('connected')] }, expected: { sms: 'off', email: 'ready' } },
    { case: 'Gmail disconnected', phone: { mailboxes: [box('needs-reconnect')] }, expected: { sms: 'off', email: 'off' } },
    { case: 'Gmail removed', phone: { mailboxes: [box('removed')] }, expected: { sms: 'off', email: 'off' } },
    { case: 'web and Expo Go without a made-up month', phone: { android: false, sms: 'unavailable', mailboxes: [box('connected')] }, expected: { sms: 'unavailable', email: 'unavailable' } },
  ])('state: $case', async ({ phone, expected }) => {
    const { source } = await setup(phone);
    expect({ sms: await source('sms').state(), email: await source('email').state() }).toEqual(expected);
  });

  it.each<{ case: string; phone: Phone; expected: string; smsEnabled: boolean }>([
    { case: 'allowed', phone: { afterAsk: 'granted' }, expected: 'ready', smsEnabled: true },
    { case: 'denied the first time', phone: { afterAsk: 'denied' }, expected: 'denied', smsEnabled: false },
    { case: 'denied before and again: Android stops asking', phone: { sms: 'denied', afterAsk: 'denied' }, expected: 'blocked', smsEnabled: false },
    { case: 'denied before, allowed now', phone: { sms: 'denied', afterAsk: 'granted' }, expected: 'ready', smsEnabled: true },
    { case: 'dialog closed without an answer', phone: { afterAsk: 'undetermined' }, expected: 'denied', smsEnabled: false },
  ])('turn on SMS: $case', async ({ phone, expected, smsEnabled }) => {
    const { source, services } = await setup(phone);
    await expect(source('sms').turnOn()).resolves.toBe(expected);
    await expect(services.settings.get('smsEnabled')).resolves.toBe(smsEnabled);
  });

  it.each<{ case: string; phone: Phone; cancel?: boolean; expected: string }>([
    { case: 'connects', phone: {}, expected: 'ready' },
    { case: 'Google closed', phone: {}, cancel: true, expected: 'cancelled' },
    { case: 'reconnects the disconnected one', phone: { mailboxes: [box('needs-reconnect')] }, expected: 'ready' },
    { case: 'already connected', phone: { mailboxes: [box('connected')] }, expected: 'ready' },
  ])('turn on Gmail: $case', async ({ phone, cancel, expected }) => {
    const { source, mail } = await setup(phone);
    if (cancel) mail.cancelNextConnect();
    await expect(source('email').turnOn()).resolves.toBe(expected);
    expect((await mail.listMailboxes()).length).toBe(expected === 'cancelled' ? 0 : 1);
  });

  it('the made-up month by SMS and by email is one month', async () => {
    const { services, repos } = await setup({ android: false, sms: 'unavailable', mailboxes: [box('connected')] });
    Object.assign(repos.smsInbox, { sampleMonth: sampleSms });
    Object.assign(repos.mail, { sampleMonth: sampleEmails });
    // The made-up inbox starts off, so web walks the same question Android does.
    await expect(services.spending.lastMonth()).resolves.toMatchObject({ sources: ['email'] });
    await services.spending.sources[0].turnOn();
    await expect(services.spending.lastMonth()).resolves.toMatchObject({ status: 'ready', complete: true, sources: ['sms', 'email'], picture: { amount: 13657_00, payments: 19 } });
    Object.assign(repos.smsInbox, { sampleMonth: undefined });
    await expect(services.spending.lastMonth()).resolves.toMatchObject({ sources: ['email'], picture: { amount: 13657_00, payments: 19 } });
  });
});

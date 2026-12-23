import { testServices } from '@/testing/services';

import { setupTasks, type SetupPhone } from './setup-card';

const PHONE: SetupPhone = { onDevice: true, hidden: false, sms: 'off', email: 'off', overlay: 'denied' };

// SPEC.md section 8, Home: the Finish setup card.
describe('setupTasks', () => {
  it.each<{ case: string; phone: Partial<SetupPhone>; expected: string[] }>([
    { case: 'nothing set up', phone: {}, expected: ['sms', 'email', 'card'] },
    { case: 'bank SMS on', phone: { sms: 'ready' }, expected: ['email', 'card'] },
    { case: 'Gmail connected', phone: { email: 'ready' }, expected: ['sms', 'card'] },
    { case: 'wallet card allowed', phone: { overlay: 'granted' }, expected: ['sms', 'email'] },
    { case: 'never asked for the wallet card', phone: { overlay: 'undetermined' }, expected: ['sms', 'email', 'card'] },
    { case: 'a phone with no overlay page', phone: { overlay: 'unavailable' }, expected: ['sms', 'email'] },
    { case: 'a phone with no SMS', phone: { sms: 'unavailable' }, expected: ['email', 'card'] },
    { case: 'all done', phone: { sms: 'ready', email: 'ready', overlay: 'granted' }, expected: [] },
    { case: 'closed', phone: { hidden: true }, expected: [] },
    { case: 'web and Expo Go', phone: { onDevice: false }, expected: [] },
  ])('$case', ({ phone, expected }) => {
    expect(setupTasks({ ...PHONE, ...phone })).toEqual(expected);
  });
});

describe('SetupCardService', () => {
  function android() {
    const { repos, services } = testServices();
    Object.assign(repos.smsInbox, { simulate: undefined, permission: async () => 'undetermined', requestPermission: async () => 'granted' });
    jest.spyOn(repos.deviceSettings, 'available').mockReturnValue(true);
    jest.spyOn(repos.deviceSettings, 'overlayAccess').mockResolvedValue('denied');
    jest.spyOn(repos.paymentNotifications, 'access').mockResolvedValue('denied');
    return { repos, services };
  }

  it('lists what is left, and drops the card for good once closed', async () => {
    const { services } = android();
    await expect(services.setupCard.tasks()).resolves.toEqual(['sms', 'email', 'card']);
    await services.setupCard.hide();
    await expect(services.setupCard.tasks()).resolves.toEqual([]);
    await expect(services.settings.get('setupHidden')).resolves.toBe(true);
  });

  it('SMS: turns reading on', async () => {
    const { services } = android();
    await expect(services.setupCard.run('sms')).resolves.toBe('done');
    await expect(services.settings.get('smsEnabled')).resolves.toBe(true);
  });

  it('SMS that Android no longer asks about: opens App info', async () => {
    const { repos, services } = android();
    Object.assign(repos.smsInbox, { permission: async () => 'denied', requestPermission: async () => 'denied' });
    const info = jest.spyOn(repos.deviceSettings, 'openAppInfo').mockResolvedValue();
    await expect(services.setupCard.run('sms')).resolves.toBe('blocked');
    expect(info).toHaveBeenCalledTimes(1);
  });

  it('wallet card: opens Display over other apps', async () => {
    const { repos, services } = android();
    const overlay = jest.spyOn(repos.deviceSettings, 'openOverlaySettings').mockResolvedValue();
    await expect(services.setupCard.run('card')).resolves.toBe('done');
    expect(overlay).toHaveBeenCalledTimes(1);
  });
});

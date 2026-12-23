import { smsSignals } from '../signal-readers';
import type { SourceDeps, SourceRepos, SpendingSource } from './index';

/** Bank SMS on this phone. It reads the whole window at once, so it sends one batch. */
export function smsSource({ smsInbox }: Pick<SourceRepos, 'smsInbox'>, { settings, paymentDetection }: Pick<SourceDeps, 'settings' | 'paymentDetection'>): SpendingSource {
  /** The fake inbox (web, Expo Go) can only show a development build's made-up month. */
  const fake = () => smsInbox.simulate !== undefined;
  let agreed = false;
  return {
    id: 'sms',
    async state() {
      if (fake()) {
        if (!smsInbox.sampleMonth) return 'unavailable';
        return agreed ? 'ready' : 'off';
      }
      const permission = await smsInbox.permission();
      if (permission === 'unavailable') return 'unavailable';
      return permission === 'granted' && (await settings.get('smsEnabled')) ? 'ready' : 'off';
    },
    async turnOn() {
      if (fake()) {
        agreed = true;
        return 'ready';
      }
      const before = await smsInbox.permission();
      const after = await paymentDetection.requestSmsPermission();
      if (after === 'granted') return 'ready';
      // Android shows the dialog twice at most. Denied before and still denied means it will not show again.
      return before === 'denied' && after === 'denied' ? 'blocked' : 'denied';
    },
    async readPast({ from, to }, onBatch) {
      const messages = [...(await smsInbox.readSince(from)), ...(smsInbox.sampleMonth?.(to) ?? [])];
      onBatch(smsSignals(messages.filter((m) => m.receivedAt <= to)));
      return { complete: true };
    },
  };
}

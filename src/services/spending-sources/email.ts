import type { ReadSignal } from '@/types/signals';

import { bankForSender } from '../bank-email-parse';
import { BANK_PROFILES } from '../bank-profiles';
import { emailDebitSignal, parseBankEmailSafely } from '../email-signal';
import type { SourceDeps, SourceRepos, SpendingSource } from './index';

/** Bank alert emails in Gmail. It reads one email at a time, so batches arrive over minutes. */
export function emailSource({ mail, deviceSettings }: Pick<SourceRepos, 'mail' | 'deviceSettings'>, { mailSync, pastMail }: Pick<SourceDeps, 'mailSync' | 'pastMail'>): SpendingSource {
  const live = async () => (await mail.listMailboxes()).filter((m) => m.state !== 'removed');
  return {
    id: 'email',
    async state() {
      // Gmail connects in the Android build only. Elsewhere there is only a development build's made-up month.
      if (!deviceSettings.available()) return mail.sampleMonth ? 'ready' : 'unavailable';
      return (await live()).some((m) => m.state === 'connected') ? 'ready' : 'off';
    },
    async turnOn() {
      if (!deviceSettings.available()) return 'ready';
      const mailboxes = await live();
      if (mailboxes.some((m) => m.state === 'connected')) return 'ready';
      const mailbox = mailboxes.length > 0 ? await mailSync.reconnect(mailboxes[0].id) : await mailSync.connect();
      return mailbox ? 'ready' : 'cancelled';
    },
    async readPast(window, onBatch, stop) {
      if (mail.sampleMonth) {
        onBatch(
          mail.sampleMonth(window.to).flatMap((message): ReadSignal[] => {
            const bank = bankForSender(message.from, BANK_PROFILES);
            const parsed = bank && parseBankEmailSafely(bank, message);
            return parsed?.kind === 'debit' ? [emailDebitSignal('sample', bank!, message, parsed.debit)] : [];
          }),
        );
      }
      return pastMail.read(window, onBatch, stop);
    },
  };
}

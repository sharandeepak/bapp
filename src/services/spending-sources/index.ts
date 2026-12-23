// SPEC.md section 7, F1: where the last 30 days of payments can come from. The spending picture
// knows only this shape, so a new source is one file here and one line in `spendingSources`.
import type { Repositories, ServiceDeps } from '../index';
import type { MailSyncService } from '../mail-sync';
import type { PastMailReader, PastWindow } from '../past-mail';
import type { PaymentDetectionService } from '../payment-detection-service';
import type { ReadSignal } from '@/types/signals';

import { emailSource } from './email';
import { smsSource } from './sms';

export { mergePast } from './merge';

export type SpendingSourceId = 'sms' | 'email';
/** `unavailable`: this phone or build cannot use it, so no button shows. `off`: it can be turned on. */
export type SourceState = 'unavailable' | 'off' | 'ready';
/** `blocked`: Android stopped showing the dialog, so only bapp's App info page can allow it. */
export type TurnOn = 'ready' | 'denied' | 'blocked' | 'cancelled';

export type SpendingSource = {
  readonly id: SpendingSourceId;
  state(): Promise<SourceState>;
  /** Asks for what it needs: Android's SMS dialog, or Google's account picker. */
  turnOn(): Promise<TurnOn>;
  /** Hands over debits as it finds them and saves nothing. `complete` is false when it stopped before the end. */
  readPast(window: PastWindow, onBatch: (debits: ReadSignal[]) => void, stop: AbortSignal): Promise<{ complete: boolean }>;
};

export type SourceRepos = Pick<Repositories, 'smsInbox' | 'mail' | 'deviceSettings'>;
export type SourceDeps = Pick<ServiceDeps, 'settings'> & {
  paymentDetection: Pick<PaymentDetectionService, 'requestSmsPermission'>;
  mailSync: Pick<MailSyncService, 'connect' | 'reconnect'>;
  pastMail: Pick<PastMailReader, 'read'>;
};

/** Every source, in the order the screen offers them. The first one's details win when two tell of one payment. */
export function spendingSources(repos: SourceRepos, deps: SourceDeps): SpendingSource[] {
  return [smsSource(repos, deps), emailSource(repos, deps)];
}

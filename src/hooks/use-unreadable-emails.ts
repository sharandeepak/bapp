import type { UnreadableEmailsView } from '@/services/payment-detection-service';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { UnreadableEmailsView } from '@/services/payment-detection-service';

/**
 * Settings > Payment detection, unreadable bank emails (stories 58 and 59): "3 bank emails couldn't
 * be read", or null when none were, and Share sample, which shares the masked sample only when tapped.
 * Re-reads after every fetch that counts one, because the count is a setting.
 */
export function useUnreadableEmails() {
  const { paymentDetection } = useServices();
  const { state, retry } = useServiceQuery<UnreadableEmailsView | null>('unreadable-emails', (s) => s.paymentDetection.unreadableEmails(), {
    settingKeys: ['unreadableEmails'],
  });
  const share = useAction(() => paymentDetection.shareUnreadableSample());
  return { state, retry, share: share.run, shareState: share.state };
}

import { useState } from 'react';

import type { UnsupportedBankView } from '@/services/payment-detection-service';

import { useAction } from './use-action';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { UnsupportedBankView } from '@/services/payment-detection-service';

/**
 * Settings > Payment detection, banks bapp cannot read yet (ticket 19): "Found alerts from Canara
 * Bank. Not supported yet", one row per bank, and Share sample, which reads and shares that bank's
 * newest alert with digits masked, only when tapped. Re-reads after every fetch that counts one.
 */
export function useUnsupportedBanks() {
  const { paymentDetection } = useServices();
  const { state, retry } = useServiceQuery<UnsupportedBankView[]>('unsupported-banks', (s) => s.paymentDetection.unsupportedBanks(), {
    settingKeys: ['unsupportedBanks'],
  });
  // Which bank's sample is being shared or last failed, so only its row shows it.
  const [sharingKey, setSharingKey] = useState<string | null>(null);
  const share = useAction((key: string) => {
    setSharingKey(key);
    return paymentDetection.shareUnsupportedSample(key);
  });
  return { state, retry, share: share.run, shareState: share.state, sharingKey };
}

import { useState } from 'react';

import type { ScanResult } from '@/services/sms-service';

import { useServices } from './use-services';

export type SmsSimulatorState =
  | { status: 'ready'; last: ScanResult | null }
  | { status: 'loading' }
  | { status: 'error'; error: Error };

/**
 * Web "Simulate bank SMS" dev panel (SPEC.md section 5, where it works). `simulateFor` sends a
 * sample HDFC debit SMS for the pending payment into the fake inbox, then scans. `available` is
 * false with a real SMS reader; hide the panel then.
 */
export function useSmsSimulator() {
  const { sms } = useServices();
  const [state, setState] = useState<SmsSimulatorState>({ status: 'ready', last: null });

  const simulateFor = async (entryId: string): Promise<ScanResult> => {
    setState({ status: 'loading' });
    try {
      const last = await sms.simulatePayment(entryId);
      setState({ status: 'ready', last });
      return last;
    } catch (error) {
      setState({ status: 'error', error: error as Error });
      throw error;
    }
  };

  return { available: sms.canSimulate(), state, simulateFor };
}

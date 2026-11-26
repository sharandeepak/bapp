import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import type { ScanResult } from '@/services/sms-service';

import { useServices } from './use-services';

/** SPEC.md section 5: poll every 5 seconds for up to 2 minutes while a payment is pending. */
const POLL_MS = 5_000;
const POLL_TICKS = (2 * 60_000) / POLL_MS;

export type SmsSyncState =
  | { status: 'loading' }
  | { status: 'ready'; last: ScanResult }
  | { status: 'error'; error: Error };

/**
 * Runs the SMS scan and 30-minute auto-confirm (SPEC.md section 5, when it runs): on mount, when
 * the app returns to the foreground, and every 5 s for up to 2 minutes while any payment is pending.
 * Mount once, in the root layout. Toasts and haptics listen for `payment-confirmed` elsewhere.
 */
export function useSmsSync() {
  const { sms, events } = useServices();
  const [state, setState] = useState<SmsSyncState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    let ticksLeft = 0;

    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const scan = async () => {
      try {
        const last = await sms.scanAndMatch();
        if (active) setState({ status: 'ready', last });
      } catch (error) {
        if (active) setState({ status: 'error', error: error as Error });
      }
    };
    const pending = () => sms.hasPending().catch(() => false);
    const tick = async () => {
      ticksLeft -= 1;
      await scan();
      if (ticksLeft <= 0 || !(await pending())) stop();
    };
    const startPolling = () => {
      ticksLeft = POLL_TICKS;
      timer ??= setInterval(() => void tick(), POLL_MS);
    };
    const kick = async () => {
      await scan();
      if (active && (await pending())) startPolling();
    };

    void kick();
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void kick();
    });
    // A new pending payment starts the poll even before the app leaves for the UPI app.
    const unsubscribe = events.subscribe((event) => {
      if (event.type === 'entries-changed' && !timer) void pending().then((has) => active && has && startPolling());
    });
    return () => {
      active = false;
      stop();
      appState.remove();
      unsubscribe();
    };
  }, [sms, events, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };

  return { state, retry };
}

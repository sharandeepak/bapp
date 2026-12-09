import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useServices } from './use-services';

/**
 * Keeps the outside-payment card's copy of wallets, balances, merchant memory and pending payments
 * current (SPEC.md section 5, payments made outside bapp): on mount, after any ledger or wallet
 * write, when "Read bank SMS", "Read payment notifications", "Ask about new merchants", the theme or
 * haptics change, and as the app leaves the screen, so a payment started in bapp never gets a card.
 * Mount once, beside `useSmsSync`.
 */
export function useCardSync() {
  const { sms, events, settings } = useServices();

  useEffect(() => {
    // A failed write leaves the last copy in place; the next scan publishes again.
    const publish = () => void sms.publishCardState().catch(() => undefined);
    publish();
    const unsubscribeEvents = events.subscribe((event) => {
      if (event.type === 'entries-changed' || event.type === 'wallets-changed') publish();
    });
    const unsubscribeSettings = settings.subscribe((key) => {
      if (key === 'smsEnabled' || key === 'notificationsEnabled' || key === 'askNewMerchants' || key === 'theme' || key === 'haptics') publish();
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'background') publish();
    });
    return () => {
      unsubscribeEvents();
      unsubscribeSettings();
      appState.remove();
    };
  }, [sms, events, settings]);
}

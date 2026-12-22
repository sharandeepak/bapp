// Runs app-wide jobs while the person is onboarded: the monthly cycle and the SMS scan, on
// start and on foreground (SPEC.md section 8, root layout), and the foreground bank email fetches
// (app open and a pending payment's follow-ups). Over every screen it shows:
// - the "₹200 paid from Food. ₹440 left." toast with a success haptic when an SMS confirms a
//   payment (SPEC.md section 5, design key `confirmed`),
// - an error banner with retry when the cycle or the SMS scan fails (SPEC.md section 12), or when
//   Track or Ignore tapped on a "New account found" notification could not be saved, or when
//   subscription reminders could not be set (SPEC.md section 15),
// - nothing for the outside-payment card: `useCardSync` keeps its copy of wallets current,
// - on web in development, the "Simulate bank SMS" and "Simulate UPI notification" panels.
import { usePathname } from 'expo-router';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PrimaryPill, SecondaryPill } from '@/components/button';
import { displayINR } from '@/components/format';
import { AlertIcon } from '@/components/icons';
import { Toast, type ToastMessage } from '@/components/toast';
import { useAppEvents } from '@/hooks/use-app-events';
import { useCardSync } from '@/hooks/use-card-sync';
import { useCycleOnForeground } from '@/hooks/use-cycle-on-foreground';
import { usePendingEntries } from '@/hooks/use-entries';
import { useHaptics } from '@/hooks/use-haptics';
import { useMailFetchTriggers } from '@/hooks/use-mail-fetch';
import { useSmsSimulator } from '@/hooks/use-sms-simulator';
import { useSmsSync } from '@/hooks/use-sms-sync';
import { useSubscriptionSync } from '@/hooks/use-subscriptions';
import { useNotificationAnswers } from '@/hooks/use-tracked-accounts';
import { useWalletList } from '@/hooks/use-wallets';
import { motion, navClearance, tint, useLayout, useTheme } from '@/theme';

import { SignalSimulatorPanel } from '../dev-seed/signal-simulator';

const DANGER_TINT = 0.16;
const ICON_CIRCLE = 32;

export function AppLifecycle() {
  const cycle = useCycleOnForeground();
  const sync = useSmsSync();
  const mail = useMailFetchTriggers();
  useCardSync();
  const answers = useNotificationAnswers();
  const subscriptions = useSubscriptionSync();
  const toast = usePaymentConfirmedToast();

  const failures = [
    cycle.error ? { key: 'cycle', text: "Couldn't update this month's wallets.", retry: cycle.retry } : null,
    sync.state.status === 'error' ? { key: 'sms', text: "Couldn't check bank SMS.", retry: sync.retry } : null,
    mail.error ? { key: 'mail', text: "Couldn't check bank email.", retry: mail.retry } : null,
    answers.error ? { key: 'account', text: "Couldn't save your answer about the new account.", retry: answers.retry } : null,
    subscriptions.failed ? { key: 'subscriptions', text: subscriptions.failed === 'answer' ? "Couldn't save your answer to a reminder." : "Couldn't set subscription reminders.", retry: subscriptions.retry } : null,
  ].filter((f) => f !== null);

  return (
    <>
      {failures.length > 0 ? <ErrorBanner text={failures.map((f) => f.text).join(' ')} onRetry={() => failures.forEach((f) => f.retry())} /> : null}
      {__DEV__ && Platform.OS === 'web' ? <SmsSimulatorPanel /> : null}
      <SignalSimulatorPanel />
      <Toast toast={toast.message} onHide={toast.hide} testID="payment-toast" />
    </>
  );
}

/** One toast per confirmed payment. Pending debits already count in `available`, so the list's balance is the one after this payment. */
function usePaymentConfirmedToast() {
  const haptics = useHaptics();
  const wallets = useWalletList();
  const [message, setMessage] = useState<ToastMessage | null>(null);

  useAppEvents((event) => {
    if (event.type !== 'payment-confirmed') return;
    const { entry } = event;
    const wallet = wallets.state.status === 'ready' ? wallets.state.data.find((w) => w.id === entry.walletId) : undefined;
    const paid = `${displayINR(entry.amount)} paid`;
    const text = !wallet ? `${paid}.` : wallet.hasLimit ? `${paid} from ${wallet.name}. ${displayINR(wallet.available)} left.` : `${paid} from ${wallet.name}.`;
    setMessage({ id: entry.id, text, kind: 'success' });
    void haptics.notify('success');
  });

  return { message, hide: () => setMessage(null) };
}

function ErrorBanner({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { colors, radii, shadows, reduceMotion } = useTheme();
  const { columnInset } = useLayout();
  const insets = useSafeAreaInsets();
  const entering = reduceMotion ? FadeIn.duration(motion.duration.reducedFade) : FadeInUp.duration(motion.duration.standard);

  return (
    <Animated.View
      entering={entering}
      exiting={FadeOut.duration(reduceMotion ? motion.duration.reducedFade : motion.duration.standard)}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="app-error-banner"
      style={[
        styles.banner,
        shadows.floating,
        { top: insets.top + 8, left: columnInset, right: columnInset, backgroundColor: colors.card, borderRadius: radii.pill },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: tint(colors.danger, DANGER_TINT) }]}>
        <AlertIcon color={colors.dangerInk} size={18} />
      </View>
      <AppText variant="label" style={[styles.grow, { color: colors.text }]}>
        {text}
      </AppText>
      <SecondaryPill label="Try again" surface="card" onPress={onRetry} testID="app-error-retry" />
    </Animated.View>
  );
}

/** Full-screen routes with their own footer buttons: the panel would cover them. */
const NO_PANEL_ROUTES = ['/scan', '/pay'];

/**
 * Web dev panel: sends a sample bank debit SMS for the oldest pending payment into the fake
 * inbox and runs the matcher, so the confirm toast can be seen without a phone.
 */
function SmsSimulatorPanel() {
  const { colors, radii, shadows } = useTheme();
  const { columnInset } = useLayout();
  const pathname = usePathname();
  const simulator = useSmsSimulator();
  const pending = usePendingEntries();
  const oldest = pending.state.status === 'ready' ? pending.state.data[0] : undefined;
  if (!simulator.available || !oldest || NO_PANEL_ROUTES.includes(pathname)) return null;

  const failed = simulator.state.status === 'error' ? simulator.state.error.message : null;
  const busy = simulator.state.status === 'loading';
  const payee = oldest.merchantName ?? oldest.merchantUpiId ?? 'the merchant';

  return (
    <View
      testID="sms-simulator"
      style={[styles.panel, shadows.floating, { bottom: navClearance + 12, left: columnInset, right: columnInset, backgroundColor: colors.card, borderRadius: radii.card }]}
    >
      <AppText variant="micro" style={{ color: colors.textMuted }}>
        DEV · WEB ONLY
      </AppText>
      <AppText variant="label" style={{ color: colors.text }}>
        Pending: {displayINR(oldest.amount)} to {payee}
      </AppText>
      {failed ? (
        <AppText variant="label" style={{ color: colors.dangerInk }}>
          {failed}
        </AppText>
      ) : null}
      <PrimaryPill
        label={busy ? 'Sending…' : 'Simulate bank SMS'}
        disabled={busy}
        onPress={() => void simulator.simulateFor(oldest.id).catch(() => undefined)}
        testID="sms-simulate"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { position: 'absolute', zIndex: 55, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, paddingLeft: 8, paddingRight: 6 },
  icon: { width: ICON_CIRCLE, height: ICON_CIRCLE, borderRadius: ICON_CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1 },
  panel: { position: 'absolute', zIndex: 40, padding: 12, gap: 8 },
});

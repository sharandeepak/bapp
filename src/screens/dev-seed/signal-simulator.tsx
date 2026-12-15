// Web dev panel, "Simulate UPI notification" (story 29). Sends a GPay-style payment notification
// into the fake reader (for the oldest pending payment, or ₹120 to Swiggy), then the bank SMS for
// the same payment, so the duplicate rule can be tried without a phone: one entry. "Simulate bank
// email" (.scratch/bank-email/spec.md story 66) drops an HDFC alert into the fake mailbox for the
// same payment, or ₹85 to an unknown payee; Refresh on Home or To review fetches it. "Simulate
// unreadable bank email" (stories 58 and 59) drops an alert the parser cannot read; after Refresh,
// Settings > Payment detection counts it. "Bank email from a new account" sends the ₹85 alert from
// XX5678: after the pick it is held and Settings asks "Track its debits?". Collapsed to a small
// pill so it never covers a screen. Mount once beside the "Simulate bank SMS" panel.
import { usePathname } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PrimaryPill, SecondaryPill } from '@/components/button';
import { usePendingEntries } from '@/hooks/use-entries';
import { useEmailSimulator, useSignalSimulator } from '@/hooks/use-sms-simulator';
import { useLayout, useTheme } from '@/theme';

/** Full-screen routes with their own footer buttons. */
const NO_PANEL_ROUTES = ['/scan', '/pay'];

export function SignalSimulatorPanel() {
  if (!__DEV__ || Platform.OS !== 'web') return null;
  return <Panel />;
}

function Panel() {
  const { colors, radii, shadows } = useTheme();
  const { columnInset } = useLayout();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const simulator = useSignalSimulator();
  const email = useEmailSimulator();
  const pending = usePendingEntries();
  const [open, setOpen] = useState(false);
  if (!simulator.available || NO_PANEL_ROUTES.includes(pathname)) return null;

  const oldest = pending.state.status === 'ready' ? pending.state.data[0] : undefined;
  const busy = simulator.state.status === 'loading';
  const status = simulator.state.status === 'error' ? simulator.state.error.message : simulator.lastSummary;
  const position = { top: insets.top + 8, right: columnInset };

  // Collapsed, the chip sits top centre: top right is where screens put Close, Settings and
  // other header buttons, and the chip covered them.
  if (!open) {
    return (
      <View pointerEvents="box-none" style={[styles.chipRow, { top: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open the payment signal simulator"
          onPress={() => setOpen(true)}
          testID="notif-simulator-open"
          style={[styles.chip, shadows.floating, { backgroundColor: colors.card, borderRadius: radii.pill }]}
        >
          <AppText variant="micro" style={{ color: colors.textMuted }}>
            DEV · SIGNALS
          </AppText>
        </Pressable>
      </View>
    );
  }

  return (
    <View testID="notif-simulator" style={[styles.panel, shadows.floating, position, { left: columnInset, backgroundColor: colors.card, borderRadius: radii.card }]}>
      <AppText variant="micro" style={{ color: colors.textMuted }}>
        DEV · WEB ONLY
      </AppText>
      <AppText variant="label" style={{ color: colors.text }}>
        {oldest ? 'GPay notification for the pending payment' : 'GPay notification: ₹120 to Swiggy'}
      </AppText>
      {status ? (
        <AppText variant="label" testID="notif-simulator-status" style={{ color: simulator.state.status === 'error' ? colors.dangerInk : colors.textMuted }}>
          {status}
        </AppText>
      ) : null}
      <PrimaryPill label={busy ? 'Sending…' : 'Simulate UPI notification'} disabled={busy} onPress={() => void simulator.notify(oldest?.id ?? null)} testID="notif-simulate" />
      <SecondaryPill label="Then its bank SMS" surface="card" disabled={busy || !simulator.canSendSms} onPress={() => void simulator.smsForLast()} testID="notif-simulate-sms" />
      <SecondaryPill
        label={email.state.status === 'loading' && email.lastKind === 'debit' ? 'Sending…' : oldest ? 'Simulate bank email for it' : 'Simulate bank email: ₹85 to Ravi Kumar'}
        surface="card"
        disabled={busy || !email.available || email.state.status === 'loading'}
        onPress={() => void email.send(oldest?.id ?? null)}
        testID="email-simulate"
      />
      <SecondaryPill
        label={email.state.status === 'loading' && email.lastKind === 'newAccount' ? 'Sending…' : 'Bank email from a new account (XX5678)'}
        surface="card"
        disabled={busy || !email.available || email.state.status === 'loading'}
        onPress={() => void email.sendFromNewAccount()}
        testID="email-simulate-new-account"
      />
      <SecondaryPill
        label={email.state.status === 'loading' && email.lastKind === 'unreadable' ? 'Sending…' : 'Simulate unreadable bank email'}
        surface="card"
        disabled={busy || !email.available || email.state.status === 'loading'}
        onPress={() => void email.sendUnreadable()}
        testID="email-simulate-unreadable"
      />
      <SecondaryPill
        label={email.state.status === 'loading' && email.lastKind === 'unsupported' ? 'Sending…' : 'Simulate unsupported bank email (Canara)'}
        surface="card"
        disabled={busy || !email.available || email.state.status === 'loading'}
        onPress={() => void email.sendUnsupported()}
        testID="email-simulate-unsupported"
      />
      {email.state.status === 'sent' || email.state.status === 'error' ? (
        <AppText variant="label" testID="email-simulator-status" style={{ color: email.state.status === 'error' ? colors.dangerInk : colors.textMuted }}>
          {email.state.status === 'error'
            ? email.state.error.message
            : email.lastKind === 'unreadable'
              ? 'Unreadable bank email in the fake mailbox. Tap Refresh, then open Payment detection.'
              : email.lastKind === 'unsupported'
                ? 'Canara Bank alert in the fake mailbox. Tap Refresh, then open Payment detection.'
                : 'Bank email in the fake mailbox. Tap Refresh.'}
        </AppText>
      ) : null}
      <SecondaryPill label="Close" surface="card" onPress={() => setOpen(false)} testID="notif-simulator-close" />
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { position: 'absolute', zIndex: 45, left: 0, right: 0, alignItems: 'center' },
  chip: { minHeight: 44, minWidth: 44, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  panel: { position: 'absolute', zIndex: 45, padding: 12, gap: 8 },
});

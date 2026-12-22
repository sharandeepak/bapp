// `pay-notenough` (SPEC.md F2): between tapping Pay and opening the UPI app. "Not enough in
// Food. You're ₹160 short." with "Pay anyway" and a way back. Quick add reuses it.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { displayINR } from '@/components/format';
import { AlertIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet';
import type { PayPhase } from '@/hooks/use-pay';
import type { Paise } from '@/types/ledger';
import { tint, useTheme } from '@/theme';

const ICON_CIRCLE = 64;
const WARNING_TINT = 0.2;

export type NotEnoughView = {
  walletName: string;
  shortfall: Paise;
  /**
   * How far below zero "Pay anyway" takes the wallet, for "Paying anyway takes Food to minus
   * ₹160." Null leaves that sentence out.
   */
  overspendBy: Paise | null;
};

/** Pay's not-enough phase. The payment service's shortfall is the balance after paying, below zero. */
export function payNotEnough(phase: PayPhase): NotEnoughView | null {
  return phase.name === 'not-enough' ? { walletName: phase.walletName, shortfall: phase.shortfall, overspendBy: phase.shortfall } : null;
}

type Props = {
  /** Null closes the sheet. */
  notEnough: NotEnoughView | null;
  onPayAnyway: () => void;
  onCancel: () => void;
  /** "Pick another wallet" on Pay, where the wallets are right behind the sheet. */
  cancelLabel?: string;
};

export function NotEnoughSheet({ notEnough, onPayAnyway, onCancel, cancelLabel = 'Cancel' }: Props) {
  const { colors } = useTheme();
  // Keep the last wallet and shortfall while the sheet slides away, so the text never blanks.
  const [shown, setShown] = useState(notEnough);
  if (notEnough && (notEnough.walletName !== shown?.walletName || notEnough.shortfall !== shown.shortfall || notEnough.overspendBy !== shown.overspendBy)) setShown(notEnough);
  const walletName = shown?.walletName ?? '';
  const short = shown ? displayINR(shown.shortfall) : '';
  const after = shown && shown.overspendBy !== null ? ` Paying anyway takes ${walletName} to minus ${displayINR(shown.overspendBy)}.` : '';

  return (
    <Sheet isPresented={notEnough !== null} onDismiss={onCancel} testID="pay-notenough-sheet">
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: tint(colors.warning, WARNING_TINT) }]}>
          <AlertIcon color={colors.warningInk} size={28} />
        </View>
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.centre, { color: colors.text }]}>
          Not enough in {walletName}
        </AppText>
        <AppText variant="body" style={[styles.centre, styles.line, { color: colors.textDetail }]}>
          {`You're ${short} short.${after}`}
        </AppText>
        <PrimaryPill label="Pay anyway" onPress={onPayAnyway} style={styles.stretch} testID="pay-anyway" />
        <TextLink label={cancelLabel} onPress={onCancel} testID="pay-notenough-cancel" />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  body: { alignItems: 'center', gap: 8 },
  icon: { width: ICON_CIRCLE, height: ICON_CIRCLE, borderRadius: ICON_CIRCLE / 2, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  centre: { textAlign: 'center' },
  line: { maxWidth: 300 },
  stretch: { alignSelf: 'stretch', marginTop: 16 },
});

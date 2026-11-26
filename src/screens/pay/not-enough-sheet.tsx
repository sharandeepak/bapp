// `pay-notenough` (SPEC.md F2): between tapping Pay and opening the UPI app. "Not enough in
// Food. You're ₹160 short." with "Pay anyway" and "Cancel".
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PrimaryPill, TextLink } from '@/components/button';
import { displayINR } from '@/components/format';
import { AlertIcon } from '@/components/icons';
import { Sheet } from '@/components/sheet';
import type { PayPhase } from '@/hooks/use-pay';
import { tint, useTheme } from '@/theme';

const ICON_CIRCLE = 64;
const WARNING_TINT = 0.2;

type Props = { phase: PayPhase; onPayAnyway: () => void; onCancel: () => void };

export function NotEnoughSheet({ phase, onPayAnyway, onCancel }: Props) {
  const { colors, type } = useTheme();
  const open = phase.name === 'not-enough';
  // Keep the last wallet and shortfall while the sheet slides away, so the text never blanks.
  const [shown, setShown] = useState(open ? phase : null);
  if (open && phase !== shown) setShown(phase);
  const walletName = shown?.walletName ?? '';
  const short = shown ? displayINR(shown.shortfall) : '';

  return (
    <Sheet isPresented={open} onDismiss={onCancel} testID="pay-notenough-sheet">
      <View style={styles.body}>
        <View style={[styles.icon, { backgroundColor: tint(colors.warning, WARNING_TINT) }]}>
          <AlertIcon color={colors.warningInk} size={28} />
        </View>
        <Text accessibilityRole="header" style={[type.screenTitle, styles.centre, { color: colors.text }]}>
          Not enough in {walletName}
        </Text>
        <Text style={[type.body, styles.centre, styles.line, { color: colors.textMuted }]}>
          You&apos;re {short} short. Paying anyway takes {walletName} to minus {short}.
        </Text>
        <PrimaryPill label="Pay anyway" onPress={onPayAnyway} style={styles.stretch} testID="pay-anyway" />
        <TextLink label="Cancel" onPress={onCancel} testID="pay-notenough-cancel" />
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

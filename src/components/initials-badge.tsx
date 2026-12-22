// A subscription's initials on its accent. bapp ships no brand logos. The circle keeps its size at
// any font scale, so the letters cap at 1x.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { fontFamily, tint, useTheme, type WalletAccent } from '@/theme';

type Props = {
  initials: string;
  /** Null for a stopped plan: muted letters on `cardAlt`. */
  accent: WalletAccent | null;
  size?: number;
  /** On a coloured panel the circle takes the card colour, so it stands out. */
  onPanel?: boolean;
  /** A rounded square, on service tiles and the form. */
  square?: boolean;
};

const TINT = 0.36;
const PANEL_TINT = 0.72;

export function InitialsBadge({ initials, accent, size = 40, onPanel, square }: Props) {
  const { colors } = useTheme();
  const backgroundColor = onPanel ? tint(colors.card, PANEL_TINT) : accent ? tint(colors.wallet[accent], TINT) : colors.cardAlt;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.box, { width: size, height: size, borderRadius: square ? size * 0.35 : size / 2, backgroundColor }]}>
      <AppText variant="label" maxFontSizeMultiplier={1} style={{ fontFamily: fontFamily.semiBold, color: accent || onPanel ? colors.text : colors.textMuted }}>
        {initials}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 } });

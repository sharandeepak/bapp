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
  /** The letters' size: 13 on a 40 circle. */
  fontSize?: number;
  /** The accent's share of the circle. */
  strength?: number;
  /** On a coloured panel the circle takes the card colour, so it stands out. */
  onPanel?: boolean;
  /** A rounded square, on service tiles and the form. */
  square?: boolean;
  /** Dark letters on a stopped plan, on its own screen. */
  strong?: boolean;
};

/** A 40 square on a tile, and the 48 one on the form. */
const SQUARE_RADIUS: Record<number, number> = { 40: 14, 48: 16 };

const TINT = 0.36;
const PANEL_TINT = 0.72;
/** A square on a service tile lets more of the tile through. */
const TILE_TINT = 0.7;

export function InitialsBadge({ initials, accent, size = 40, fontSize = 13, strength = TINT, onPanel, square, strong }: Props) {
  const { colors } = useTheme();
  const backgroundColor = onPanel ? (square ? tint(colors.sheet, TILE_TINT) : tint(colors.card, PANEL_TINT)) : accent ? tint(colors.wallet[accent], strength) : colors.cardAlt;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.box, { width: size, height: size, borderRadius: square ? SQUARE_RADIUS[size] ?? size / 3 : size / 2, backgroundColor }]}>
      <AppText variant="label" maxFontSizeMultiplier={1} style={{ fontFamily: fontFamily.semiBold, fontSize, lineHeight: fontSize + 4, color: accent || onPanel || strong ? colors.text : colors.textMuted }}>
        {initials}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 } });

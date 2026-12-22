// Chips from the design system: the wallet chip (emoji, name, accent dot; selected is ink
// with a filled dot, idle is a surface with a ring dot), the filter chip with a chevron, and
// the count chip ("9 spends"). Chips are at least 40 high with a 44 touch target, and grow
// with a larger font.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { Surface } from '@/components/button';
import { ChevronDownIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { fontFamily, size, useTheme, type WalletAccent } from '@/theme';

const CHIP_HEIGHT = 40;
const DOT = 8;
const CHIP_SLOP = { top: 2, bottom: 2 };

type WalletChipProps = {
  /** Omit for the "All wallets" chip, which has no emoji or dot. */
  emoji?: string;
  name: string;
  accent?: WalletAccent;
  selected: boolean;
  onPress: () => void;
  /** Card on canvas (Activity filter row), cardAlt inside a card or sheet (Pay, Add expense). */
  surface?: Surface;
  /** A colour of its own when idle, for a chip on a tinted panel. */
  idleColor?: string;
  /** 13 pt label, as on the Subscriptions sheets. */
  large?: boolean;
  testID?: string;
};

export function WalletChip({ emoji, name, accent, selected, onPress, surface = 'canvas', idleColor, large, testID }: WalletChipProps) {
  const { colors, radii } = useTheme();
  const accentColor = accent ? colors.wallet[accent] : undefined;
  const idleBg = idleColor ?? (surface === 'canvas' ? colors.card : colors.cardAlt);

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={name}
      aria-selected={selected}
      onPress={onPress}
      hitSlop={CHIP_SLOP}
      testID={testID}
      containerStyle={styles.selfStart}
      style={[
        styles.chip,
        { borderRadius: radii.pill, backgroundColor: selected ? colors.ink : idleBg, paddingLeft: emoji ? 12 : 14 },
      ]}
    >
      {emoji ? (
        <AppText variant="label" style={size.emoji.sm} maxFontSizeMultiplier={1}>
          {emoji}
        </AppText>
      ) : null}
      <AppText variant={large ? 'subsDetailStrong' : 'label'} style={[!large && styles.label, { color: selected ? colors.onInk : colors.text }]} numberOfLines={1}>
        {name}
      </AppText>
      {accentColor ? (
        <View
          style={[
            styles.dot,
            selected ? { backgroundColor: accentColor } : { borderWidth: 1.5, borderColor: accentColor },
          ]}
        />
      ) : null}
    </PressScale>
  );
}

type FilterChipProps = {
  label: string;
  onPress: () => void;
  surface?: Surface;
  /** Screen reader label, for example "Date range, This month". */
  accessibilityLabel?: string;
  testID?: string;
};

export function FilterChip({ label, onPress, surface = 'canvas', accessibilityLabel, testID }: FilterChipProps) {
  const { colors, radii } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={CHIP_SLOP}
      testID={testID}
      containerStyle={styles.selfStart}
      style={[
        styles.chip,
        styles.filter,
        { borderRadius: radii.pill, backgroundColor: surface === 'canvas' ? colors.card : colors.cardAlt },
      ]}
    >
      <AppText variant="label" style={[styles.label, { color: colors.text }]} numberOfLines={1}>
        {label}
      </AppText>
      <ChevronDownIcon color={colors.text} size={16} />
    </PressScale>
  );
}

type CountChipProps = {
  label: string;
  /** Background. Defaults to cardAlt; wallet tiles pass their own translucent surface. */
  backgroundColor?: string;
  color?: string;
};

/** Micro text in a pill, such as "9 spends". Not interactive. */
export function CountChip({ label, backgroundColor, color }: CountChipProps) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.count, { borderRadius: radii.pill, backgroundColor: backgroundColor ?? colors.cardAlt }]}>
      <AppText variant="micro" style={{ color: color ?? colors.text }} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: CHIP_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: 14,
  },
  // On the Pressable: in a column it would stretch, widening the touch area past the chip.
  selfStart: { alignSelf: 'flex-start' },
  filter: { paddingLeft: 16, paddingRight: 12, gap: 6 },
  label: { fontFamily: fontFamily.medium, flexShrink: 1 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  count: { paddingHorizontal: 9, paddingVertical: 5, alignSelf: 'flex-start' },
});

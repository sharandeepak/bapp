// Wallet form pickers from `edit` and `onb-2-sheet`:
// - SwatchRow: the 8 wallet accents as 30 circles; the selected one has a 2 ink ring with a
//   3 gap. Each swatch keeps a 44 touch target.
// - EmojiButton: the wallet emoji in a cardAlt circle (80 on the form card with an ink pencil
//   badge, 56 in the sheet). Pressing it opens the screen's emoji choice.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PencilIcon } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { WALLET_COLOR_KEYS } from '@/types/ledger';
import { useTheme, type WalletAccent } from '@/theme';

const SWATCH = 30;
const ACCENT_NAMES: Record<WalletAccent, string> = {
  lavender: 'Lavender',
  apricot: 'Apricot',
  teal: 'Teal',
  lime: 'Lime',
  coral: 'Coral',
  sky: 'Sky',
  rose: 'Rose',
  sand: 'Sand',
};

type SwatchRowProps = {
  value: WalletAccent;
  onChange: (accent: WalletAccent) => void;
};

export function SwatchRow({ value, onChange }: SwatchRowProps) {
  const { colors, size } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Colour" style={styles.swatches}>
      {WALLET_COLOR_KEYS.map((accent) => {
        const selected = accent === value;
        return (
          <CirclePressable
            key={accent}
            accessibilityRole="radio"
            accessibilityLabel={ACCENT_NAMES[accent]}
            aria-checked={selected}
            onPress={() => onChange(accent)}
            hitSlop={(size.minTouch - SWATCH) / 2}
            style={[styles.swatch, { backgroundColor: colors.wallet[accent] }]}
          >
            <View pointerEvents="none" style={[styles.ring, { borderColor: selected ? colors.ink : 'transparent' }]} />
          </CirclePressable>
        );
      })}
    </View>
  );
}

type EmojiButtonProps = {
  emoji: string;
  onPress: () => void;
  /** `large` (80, pencil badge) on the form card; `compact` (56) in the onboarding sheet. */
  variant?: 'large' | 'compact';
};

const BADGE = 28;

export function EmojiButton({ emoji, onPress, variant = 'large' }: EmojiButtonProps) {
  const { colors, size } = useTheme();
  const large = variant === 'large';
  const diameter = large ? 80 : 56;
  return (
    <CirclePressable
      accessibilityRole="button"
      accessibilityLabel={`Change emoji, now ${emoji}`}
      onPress={onPress}
      style={[styles.emojiCircle, { width: diameter, height: diameter, borderRadius: diameter / 2, backgroundColor: colors.cardAlt }]}
    >
      {/* The circle keeps its size at any font scale, so the emoji does too. */}
      <AppText variant="body" style={large ? size.emoji.xl : size.emoji.lg} maxFontSizeMultiplier={1}>
        {emoji}
      </AppText>
      {large ? (
        <View style={[styles.badge, { backgroundColor: colors.ink, borderColor: colors.card }]}>
          <PencilIcon color={colors.onInk} size={14} />
        </View>
      ) : null}
    </CirclePressable>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 5 },
  // The ring is the design's 2 outline with a 3 offset around the 30 swatch. It sits outside
  // the swatch so eight swatches still fit a 295 wide row.
  ring: { position: 'absolute', top: -5, left: -5, right: -5, bottom: -5, borderWidth: 2, borderRadius: 999 },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: SWATCH / 2 },
  emojiCircle: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: BADGE + 6,
    height: BADGE + 6,
    borderRadius: (BADGE + 6) / 2,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

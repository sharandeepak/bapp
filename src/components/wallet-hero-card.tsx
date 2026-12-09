// Wallet hero from the design system ("Wallet hero") and the `detail` screen: the accent
// card with a peeking layer behind it (45% accent over canvas, 14 above, inset 26 left and
// 12 right), "Left this month", "₹360 of ₹1,000 spent", a progress bar in the accent's
// on-colour, the reset date, and a cut-out "Add expense" pill.
import { StyleSheet, View } from 'react-native';

import { AmountText } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { ActionPill } from '@/components/button';
import { displayINR, fixedWhite } from '@/components/format';
import { ChevronDownIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { ProgressBar } from '@/components/progress-bar';
import { CutOutSlot } from '@/components/shapes';
import type { Paise } from '@/types/ledger';
import { tint, tintAlpha, useTheme, type WalletAccent } from '@/theme';

type Peek = {
  /** The next wallet, shown on the peeking layer. Pressing it switches wallets. */
  emoji: string;
  name: string;
  accent: WalletAccent;
  /** "₹120 left". */
  amountLabel: string;
  onPress: () => void;
};

type Props = {
  accent: WalletAccent;
  /** Amount left, or the amount spent when `noLimit`. */
  amount: Paise;
  /** Limited wallets: spent so far and the monthly amount, for "₹360 of ₹1,000 spent". */
  spent?: Paise;
  monthly?: Paise;
  /** Share left, 0 to 1. */
  progress?: number;
  /** "Other": "Spent this month" and "No monthly limit", no bar. */
  noLimit?: boolean;
  /** "Resets 1 Dec". */
  resetLabel: string;
  actionLabel?: string;
  onActionPress: () => void;
  /** Without a peek, the layer is this wallet's own accent at 45%, as in the design system. */
  peek?: Peek;
  testID?: string;
};

const PEEK_RISE = 14;
/** With a next wallet on the layer, it rises 44 so its label shows and stays a 44 touch target. */
const PEEK_RISE_WITH_LABEL = 44;
/** Fixed: the layer tucks under the hero, so only its top PEEK_RISE_WITH_LABEL shows; a taller layer would grow out of sight. */
const PEEK_HEIGHT = 60;
const TEXT_DIM = 0.85;

export function WalletHeroCard({ accent, amount, spent = 0, monthly = 0, progress = 0, noLimit, resetLabel, actionLabel = 'Add expense', onActionPress, peek, testID }: Props) {
  const { colors, radii, spacing } = useTheme();
  const fg = colors.onWallet[accent];
  // White text sits on a 30% white track; dark text on a 15% dark track.
  const track = tint(fg, fg === fixedWhite(colors) ? 0.3 : 0.15);
  const label = noLimit ? 'Spent this month' : 'Left this month';
  const line = noLimit ? 'No monthly limit' : `${displayINR(spent)} of ${displayINR(monthly)} spent`;

  return (
    <View style={{ marginTop: peek ? PEEK_RISE_WITH_LABEL : PEEK_RISE }} testID={testID}>
      <PeekLayer accent={peek?.accent ?? accent} peek={peek} />
      <View style={[styles.hero, { borderRadius: radii.hero, padding: spacing.cardPadding, backgroundColor: colors.wallet[accent] }]}>
        <AppText variant="label" style={[styles.dim, { color: fg }]}>
          {label}
        </AppText>
        <AmountText amount={amount} accessibilityLabel={label} variant="display" style={[styles.big, { color: fg }]} />
        <AppText variant="label" style={[styles.dim, { color: fg }]}>
          {line}
        </AppText>
        {noLimit ? null : <ProgressBar progress={progress} fillColor={fg} trackColor={track} accessibilityLabel={line} style={styles.bar} />}
        <View style={styles.resetRow}>
          <AppText variant="label" style={[styles.dim, { color: fg }]}>
            {resetLabel}
          </AppText>
        </View>
        <CutOutSlot>
          <ActionPill label={actionLabel} icon={PlusIcon} tone="ink" onPress={onActionPress} />
        </CutOutSlot>
      </View>
    </View>
  );
}

function PeekLayer({ accent, peek }: { accent: WalletAccent; peek?: Peek }) {
  const { colors, radii } = useTheme();
  const bg = tint(colors.wallet[accent], tintAlpha.heroPeek);
  if (!peek) {
    return <View pointerEvents="none" style={[styles.peek, { top: -PEEK_RISE, borderRadius: radii.card, backgroundColor: bg }]} />;
  }
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${peek.name}, ${peek.amountLabel}`}
      onPress={peek.onPress}
      containerStyle={[styles.peek, { top: -PEEK_RISE_WITH_LABEL }]}
      style={[styles.peekContent, { borderRadius: radii.card, backgroundColor: bg }]}
    >
      <AppText variant="label" style={[styles.peekName, { color: colors.text }]} numberOfLines={1}>
        {`${peek.emoji} ${peek.name}`}
      </AppText>
      <View style={styles.peekRight}>
        <AppText variant="label" style={{ color: colors.textMuted }} numberOfLines={1}>
          {peek.amountLabel}
        </AppText>
        <ChevronDownIcon color={colors.text} size={16} />
      </View>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  hero: { position: 'relative' },
  dim: { opacity: TEXT_DIM },
  big: { marginTop: 4 },
  bar: { marginTop: 16 },
  resetRow: { minHeight: 52, marginTop: 12, justifyContent: 'center' },
  peek: { position: 'absolute', left: 26, right: 12, height: PEEK_HEIGHT },
  peekContent: { height: PEEK_HEIGHT, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 18, paddingTop: 12, gap: 8 },
  peekName: { flexShrink: 1 },
  peekRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

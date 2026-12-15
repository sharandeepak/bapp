// Wallet hero from the design system ("Wallet hero") and the `detail` screen: the accent card
// with the wallet's emoji and name on its top line, "Left this month", "₹360 of ₹1,000 spent", a
// progress bar in the accent's on-colour, the reset date, and a cut-out "Add expense" pill.
//
// `WalletHeroDeck` stacks the current wallet with its previous and next neighbours. One shared
// progress value (see `@/lib/wallet-deck`) moves the three cards like a physical deck.
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { AmountText } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { ActionPill } from '@/components/button';
import { displayINR, fixedWhite } from '@/components/format';
import { ChevronDownIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { ProgressBar } from '@/components/progress-bar';
import { CutOutSlot } from '@/components/shapes';
import { deckCardStyle, PEEK_FILL, PEEK_RISE as DECK_PEEK_RISE, type DeckRole, type HeroCardView } from '@/lib/wallet-deck';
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
  /** Emoji and name for the top line. */
  emoji?: string;
  name?: string;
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
const PEEK_RISE_WITH_LABEL = DECK_PEEK_RISE;
/** Fixed: the layer tucks under the hero, so only its top PEEK_RISE_WITH_LABEL shows; a taller layer would grow out of sight. */
const PEEK_HEIGHT = 60;
const TEXT_DIM = 0.85;
/** Elevation of a card that has come all the way forward. */
const LIFT_ELEVATION = 8;

type AnimStyle = ComponentProps<typeof Animated.View>['style'];

/** Animated styles a deck card passes to its face. */
type FaceMotion = {
  /** Canvas veil that turns the full accent into the 45% peek tint. */
  veil: AnimStyle;
  /** Opacity of the amounts, bar, reset line and action. */
  body: AnimStyle;
  /** Top line in the on-accent colour. */
  front: AnimStyle;
  /** Top line in the peek colour, with the amount label. */
  back: AnimStyle;
};

type FaceProps = Omit<Props, 'peek' | 'testID'> & { amountLabel?: string; motion?: FaceMotion };

/** A card's contents, without its background. The wallet's accent fills the parent. */
function HeroFace({ accent, emoji, name, amountLabel, amount, spent = 0, monthly = 0, progress = 0, noLimit, resetLabel, actionLabel = 'Add expense', onActionPress, motion }: FaceProps) {
  const { colors, radii, spacing } = useTheme();
  const fg = colors.onWallet[accent];
  // White text sits on a 30% white track; dark text on a 15% dark track.
  const track = tint(fg, fg === fixedWhite(colors) ? 0.3 : 0.15);
  const label = noLimit ? 'Spent this month' : 'Left this month';
  const line = noLimit ? 'No monthly limit' : `${displayINR(spent)} of ${displayINR(monthly)} spent`;
  const title = name ? `${emoji ?? ''} ${name}`.trim() : null;

  return (
    <View style={{ padding: spacing.cardPadding }}>
      {motion ? <Animated.View pointerEvents="none" style={[styles.veil, { borderRadius: radii.hero, backgroundColor: colors.canvas }, motion.veil]} /> : null}
      {title ? (
        <View style={styles.titleRow}>
          <Animated.View style={motion?.front}>
            <AppText variant="cardTitle" accessibilityRole="header" numberOfLines={1} style={{ color: fg }}>
              {title}
            </AppText>
          </Animated.View>
          {motion ? (
            <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.backTitle, motion.back]}>
              <AppText variant="cardTitle" numberOfLines={1} style={styles.backName}>
                <AppText variant="cardTitle" style={{ color: colors.text }}>
                  {title}
                </AppText>
              </AppText>
              <View style={styles.peekRight}>
                <AppText variant="label" style={{ color: colors.textMuted }} numberOfLines={1}>
                  {amountLabel}
                </AppText>
                <ChevronDownIcon color={colors.text} size={16} />
              </View>
            </Animated.View>
          ) : null}
        </View>
      ) : null}
      <Animated.View style={motion?.body}>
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
      </Animated.View>
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, motion?.body]}>
        <CutOutSlot>
          <ActionPill label={actionLabel} icon={PlusIcon} tone="ink" onPress={onActionPress} />
        </CutOutSlot>
      </Animated.View>
    </View>
  );
}

/** One static card: the dev gallery, and a wallet with no neighbours to swipe to. */
export function WalletHeroCard({ peek, testID, ...face }: Props) {
  const { colors, radii } = useTheme();
  return (
    <View style={{ marginTop: peek ? PEEK_RISE_WITH_LABEL : PEEK_RISE }} testID={testID}>
      <PeekLayer accent={peek?.accent ?? face.accent} peek={peek} />
      <View style={[styles.hero, { borderRadius: radii.hero, backgroundColor: colors.wallet[face.accent] }]}>
        <HeroFace {...face} />
      </View>
    </View>
  );
}

type DeckProps = {
  current: HeroCardView;
  previous: HeroCardView | null;
  next: HeroCardView | null;
  /** Signed drag progress: 0 at rest, 1 when the next card is in front, -1 for the previous. */
  progress: SharedValue<number>;
  reduceMotion: boolean;
  actionLabel?: string;
  onActionPress: (id: string) => void;
  /** Pressing the peeking card switches to it. */
  onNextPress: () => void;
  testID?: string;
};

/** The current wallet's hero with its neighbours as a deck. With none, a plain card. */
export function WalletHeroDeck({ current, previous, next, progress, reduceMotion, actionLabel, onActionPress, onNextPress, testID }: DeckProps) {
  if (!next && !previous) {
    return <WalletHeroCard {...cardProps(current)} actionLabel={actionLabel} onActionPress={() => onActionPress(current.id)} testID={testID} />;
  }
  const shared = { progress, reduceMotion, actionLabel, onActionPress };
  return (
    <View style={{ marginTop: PEEK_RISE_WITH_LABEL }} testID={testID}>
      {previous ? <DeckCard key={`p:${previous.id}`} role="previous" card={previous} {...shared} /> : null}
      {next ? <DeckCard key={`n:${next.id}`} role="next" card={next} onPress={onNextPress} {...shared} /> : null}
      <DeckCard key={`c:${current.id}`} role="current" card={current} {...shared} />
    </View>
  );
}

function cardProps(card: HeroCardView) {
  return {
    accent: card.accent,
    emoji: card.emoji,
    name: card.name,
    amount: card.amount,
    spent: card.spent,
    monthly: card.monthly,
    progress: card.progress,
    noLimit: card.noLimit,
    resetLabel: card.resetLabel,
  };
}

type DeckCardProps = {
  role: DeckRole;
  card: HeroCardView;
  progress: SharedValue<number>;
  reduceMotion: boolean;
  actionLabel?: string;
  onActionPress: (id: string) => void;
  onPress?: () => void;
};

function DeckCard({ role, card, progress, reduceMotion, actionLabel, onActionPress, onPress }: DeckCardProps) {
  const { colors, radii } = useTheme();
  const outer = useAnimatedStyle(() => {
    const s = deckCardStyle(role, progress.get(), reduceMotion);
    return {
      transform: [{ translateY: s.translateY }, { scale: s.scale }],
      opacity: s.opacity,
      zIndex: s.zIndex,
      elevation: s.lift * LIFT_ELEVATION,
      shadowOpacity: s.lift * 0.18,
    };
  });
  // Fill 0.45 to 1 as 0 to 1.
  const veil = useAnimatedStyle(() => ({ opacity: (1 - fillShare(deckCardStyle(role, progress.get(), reduceMotion).fill)) * (1 - PEEK_FILL) }));
  const body = useAnimatedStyle(() => ({ opacity: deckCardStyle(role, progress.get(), reduceMotion).body }));
  const front = useAnimatedStyle(() => ({ opacity: fillShare(deckCardStyle(role, progress.get(), reduceMotion).fill) }));
  const back = useAnimatedStyle(() => ({ opacity: 1 - fillShare(deckCardStyle(role, progress.get(), reduceMotion).fill) }));

  const face = (
    <HeroFace {...cardProps(card)} amountLabel={card.amountLabel} actionLabel={actionLabel} onActionPress={() => onActionPress(card.id)} motion={{ veil, body, front, back }} />
  );
  const shell = [role === 'current' ? styles.current : styles.stacked, styles.deckCard, { borderRadius: radii.hero, backgroundColor: colors.wallet[card.accent], shadowColor: colors.ink }, outer];

  if (role === 'current') {
    return (
      <Animated.View style={shell} testID="wallet-hero-current">
        {face}
      </Animated.View>
    );
  }
  if (onPress) {
    return (
      <Animated.View style={shell}>
        {/* The face holds its own Add expense button, so the tap target is a sibling laid over
            it, not a wrapper: a button inside a button is invalid on web. */}
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
          {face}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Switch to ${card.name}, ${card.amountLabel}`} onPress={onPress} style={StyleSheet.absoluteFill} />
      </Animated.View>
    );
  }
  return (
    <Animated.View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden style={shell}>
      {face}
    </Animated.View>
  );
}

/** Fill 0.45 to 1 as 0 to 1. */
function fillShare(fill: number): number {
  'worklet';
  return Math.min(1, Math.max(0, (fill - PEEK_FILL) / (1 - PEEK_FILL)));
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
  deckCard: { transformOrigin: 'top', shadowOffset: { width: 0, height: 4 }, shadowRadius: 10 },
  current: { position: 'relative' },
  stacked: { position: 'absolute', top: 0, left: 0, right: 0 },
  veil: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  titleRow: { marginBottom: 8 },
  backTitle: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  backName: { flexShrink: 1 },
  dim: { opacity: TEXT_DIM },
  big: { marginTop: 4 },
  bar: { marginTop: 16 },
  resetRow: { minHeight: 52, marginTop: 12, justifyContent: 'center' },
  peek: { position: 'absolute', left: 26, right: 12, height: PEEK_HEIGHT },
  peekContent: { height: PEEK_HEIGHT, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingHorizontal: 18, paddingTop: 12, gap: 8 },
  peekName: { flexShrink: 1 },
  peekRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});

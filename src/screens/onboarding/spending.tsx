// Onboarding, after bank SMS is allowed (SPEC.md F1, "Where it goes"): the last 30 days as bubbles.
// Area is money. Tap one to see the shops inside it, then add a wallet for what was found.
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { CheckboxBox } from '@/components/checkbox';
import { EmojiCircle } from '@/components/emoji-circle';
import { InfoIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { useHaptics } from '@/hooks/use-haptics';
import { type SpendingBubbleView, useOnboardingNav, useOnboardingSpending } from '@/hooks/use-onboarding';
import { bubbleSizes } from '@/lib/bubbles';
import { motion, useLayout, useTheme } from '@/theme';

import { OnboardingFrame } from './frame';
import { Card, goToStep, useCrossfadeIn } from './parts';

const GAP = 8;
/** The selected bubble's ring sits this far outside it: a 3 gap and the 2 ring, as on the wallet colour swatches. */
const RING = 5;
/** Keeps "Entertainment" on one line at the smallest bubble and wraps "Everything else" clear of the edge. */
const PADDING = 6;
/** Shops listed under a bubble; the rest are counted. */
const MAX_SHOPS = 5;

export function OnboardingSpending() {
  const { colors, reduceMotion } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('sms');
  const { state, retry, toggleOffer } = useOnboardingSpending();
  const [openKey, setOpenKey] = useState<string | null>(null);

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };

  const view = state.status === 'ready' ? state.data : null;
  const open = view?.bubbles.find((b) => b.key === openKey) ?? view?.bubbles[0] ?? null;

  return (
    <OnboardingFrame
      step="sms"
      title="Where it goes"
      subtitle="Your UPI payments in the last 30 days, from your bank SMS. Read on this phone and not saved."
      cta={nav.cta}
      onNext={next}
      testID="onboarding-spending-screen"
    >
      {state.status === 'loading' ? <LoadingState rows={3} testID="spending-loading" /> : null}
      {state.status === 'error' ? <ErrorState title="Couldn't read your SMS" line="You can continue without this." onRetry={retry} testID="spending-error" /> : null}
      {view?.off ? <EmptyState title="Bank SMS is off" line="Go back to allow it, or continue without it." icon={InfoIcon} neutralIcon testID="spending-off" /> : null}
      {view && !view.off && open === null ? <EmptyState title="No UPI payments found" line="Your bank sent no payment SMS in the last 30 days." neutralIcon testID="spending-empty" /> : null}
      {view && open ? (
        <>
          <View style={styles.total} accessible accessibilityLabel={`${view.totalLabel}, ${view.countLabel}`}>
            <AppText variant="display" style={{ color: colors.text }} testID="spending-total">
              {view.totalLabel}
            </AppText>
            <AppText variant="label" style={{ color: colors.textDetail }}>
              {view.countLabel}
            </AppText>
          </View>
          <Bubbles
            bubbles={view.bubbles}
            openKey={open.key}
            onOpen={(key) => {
              void haptics.selection();
              setOpenKey(key);
            }}
          />
          <Card testID="spending-shops">
            <AppText variant="cardTitle" accessibilityRole="header" accessibilityLiveRegion="polite" style={{ color: colors.text }}>
              {open.label}
            </AppText>
            {open.shops.slice(0, MAX_SHOPS).map((shop) => (
              <View key={shop.key} style={styles.shop} accessible accessibilityLabel={`${shop.label}, ${shop.amountLabel}`}>
                <AppText variant="body" style={[styles.grow, { color: colors.text }]} numberOfLines={1}>
                  {shop.label}
                </AppText>
                <AppText variant="body" style={{ color: colors.textDetail }}>
                  {shop.amountLabel}
                </AppText>
              </View>
            ))}
            {open.shops.length > MAX_SHOPS ? (
              <AppText variant="label" style={{ color: colors.textDetail }}>
                {`and ${open.shops.length - MAX_SHOPS} more`}
              </AppText>
            ) : null}
          </Card>
          {view.offers.length > 0 ? (
            <Card testID="spending-offers">
              <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
                Add a wallet for these?
              </AppText>
              {view.offers.map((offer) => (
                <PressScale
                  key={offer.tag}
                  accessibilityRole="checkbox"
                  aria-checked={offer.added}
                  accessibilityLabel={`Add wallet: ${offer.name}, ${offer.amountLabel}`}
                  onPress={() => toggleOffer(offer.tag)}
                  testID={`offer-${offer.tag}`}
                  style={styles.offer}
                >
                  <EmojiCircle emoji={offer.icon} background={colors.cardAlt} />
                  <View style={styles.grow}>
                    <AppText variant="body" style={{ color: colors.text }}>
                      {offer.name}
                    </AppText>
                    <AppText variant="label" style={{ color: colors.textDetail }}>
                      {offer.amountLabel}
                    </AppText>
                  </View>
                  <CheckboxBox checked={offer.added} boxSize={22} animate={!reduceMotion} />
                </PressScale>
              ))}
              <AppText variant="label" style={{ color: colors.textDetail }}>
                You can change the amounts later.
              </AppText>
            </Card>
          ) : null}
        </>
      ) : null}
    </OnboardingFrame>
  );
}

function Bubbles({ bubbles, openKey, onOpen }: { bubbles: SpendingBubbleView[]; openKey: string; onOpen: (key: string) => void }) {
  const { colors, type, reduceMotion } = useTheme();
  const { windowWidth, columnInset } = useLayout();
  const { fontScale } = useWindowDimensions();
  const crossfade = useCrossfadeIn();
  // Bubbles grow with their text, so a large system font still fits: sizes are worked out at a font
  // scale of 1 and drawn `textScale` times as big. The row's share of the width stays the same.
  const textScale = Math.min(Math.max(fontScale, 1), type.amount.maxScale);
  const sizes = bubbleSizes(bubbles.map((b) => b.amount), (windowWidth - 2 * columnInset) / textScale).map((s) => Math.floor(s * textScale));

  return (
    <View style={styles.bubbles} accessibilityRole="radiogroup" accessibilityLabel="Where your money went" testID="spending-bubbles">
      {bubbles.map((bubble, i) => {
        const fill = bubble.colorKey ? colors.wallet[bubble.colorKey] : colors.card;
        const ink = bubble.colorKey ? colors.onWalletSmall : colors.text;
        const selected = bubble.key === openKey;
        return (
          <Animated.View key={bubble.key} entering={reduceMotion ? crossfade : FadeIn.duration(motion.duration.standard).delay(Math.min(i, motion.list.maxStaggered) * motion.list.stagger)}>
            <PressScale
              accessibilityRole="radio"
              aria-checked={selected}
              accessibilityLabel={`${bubble.label}, ${bubble.amountLabel}`}
              onPress={() => onOpen(bubble.key)}
              testID={`bubble-${bubble.key}`}
              style={[styles.bubble, { width: sizes[i], height: sizes[i], borderRadius: sizes[i] / 2, padding: PADDING * textScale, backgroundColor: fill }]}
            >
              {selected ? <View pointerEvents="none" style={[styles.ring, { borderColor: colors.ink }]} /> : null}
              <AppText variant="label" style={[styles.centre, { color: ink }]} numberOfLines={2} maxFontSizeMultiplier={textScale}>
                {bubble.label}
              </AppText>
              <AppText variant="amount" style={[styles.centre, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={textScale}>
                {bubble.amountLabel}
              </AppText>
            </PressScale>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  total: { gap: 2 },
  bubbles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: GAP },
  bubble: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', top: -RING, left: -RING, right: -RING, bottom: -RING, borderWidth: 2, borderRadius: 999 },
  centre: { textAlign: 'center' },
  shop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  offer: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  grow: { flex: 1, minWidth: 0 },
});

// Onboarding step 1, design `onb-1`: what the app does, and that it holds no money (SPEC.md F1).
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { fixedWhite } from '@/components/format';
import { useHaptics } from '@/hooks/use-haptics';
import { WELCOME_STAGE_WIDTH } from '@/lib/layout';
import { fontFamily, size, tint, useLayout, useTheme, type WalletAccent } from '@/theme';

import { OnboardingFrame } from './frame';

export function OnboardingWelcome() {
  const { colors, shadows } = useTheme();
  const { welcomeScale } = useLayout();
  const haptics = useHaptics();

  const next = () => {
    void haptics.impact('light');
    router.push('/onboarding/wallets');
  };

  return (
    <OnboardingFrame step="welcome" cta="Get started" onNext={next} testID="onboarding-welcome-screen">
      <View style={styles.intro}>
        <AppText variant="display" accessibilityRole="header" style={[styles.headline, { color: colors.text }]}>
          Spend with a plan.
        </AppText>
        <AppText variant="body" style={[styles.lead, { color: colors.textMuted }]}>
          Split your UPI spends into wallets. We never hold your money.
        </AppText>
      </View>
      {/* Decorative: three wallet cards fanned out, drawn at the design size and scaled down as one
          picture on a narrow window (never up). The outer box takes the scaled size. The text is part
          of the picture (hidden from screen readers), so it keeps its design size: grown text would
          spill out of the fixed cards and the 330 stage. */}
      <View
        style={[styles.stageBox, { width: WELCOME_STAGE_WIDTH * welcomeScale, height: STAGE_HEIGHT * welcomeScale }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.stage, { transform: [{ scale: welcomeScale }] }]}>
          <MiniCard emoji="🛒" name="Groceries" amount="₹2,150" fill={0.72} accent="teal" style={styles.left} />
          <MiniCard emoji="🎬" name="Entertainment" amount="₹500" fill={1} accent="apricot" style={styles.right} />
          <View style={[styles.hero, { backgroundColor: colors.wallet.lavender }, shadows.floating]}>
            <View style={[styles.circle, { backgroundColor: tint(fixedWhite(colors), 0.22) }]}>
              <Emoji>🍜</Emoji>
            </View>
            <AppText variant="label" style={[styles.cardLabel, { color: fixedWhite(colors), opacity: 0.85 }]} numberOfLines={1} maxFontSizeMultiplier={1}>
              Food
            </AppText>
            <AppText variant="greeting" style={[styles.heroAmount, { color: fixedWhite(colors) }]} numberOfLines={1} maxFontSizeMultiplier={1}>
              ₹1,000
            </AppText>
            <View style={[styles.bar, { backgroundColor: tint(fixedWhite(colors), 0.3) }]}>
              <View style={[styles.barFill, { width: '100%', backgroundColor: fixedWhite(colors) }]} />
            </View>
          </View>
        </View>
      </View>
    </OnboardingFrame>
  );
}

type MiniCardProps = { emoji: string; name: string; amount: string; fill: number; accent: WalletAccent; style: object };

function MiniCard({ emoji, name, amount, fill, accent, style }: MiniCardProps) {
  const { colors } = useTheme();
  return (
    <View style={[styles.mini, { backgroundColor: colors.card }, style]}>
      <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
        <Emoji>{emoji}</Emoji>
      </View>
      <AppText variant="label" style={[styles.cardLabel, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={1}>
        {name}
      </AppText>
      <AppText variant="amount" style={{ color: colors.text }} numberOfLines={1} maxFontSizeMultiplier={1}>
        {amount}
      </AppText>
      <View style={[styles.bar, { backgroundColor: colors.hairline }]}>
        <View style={[styles.barFill, { width: `${fill * 100}%`, backgroundColor: colors.wallet[accent] }]} />
      </View>
    </View>
  );
}

/** The emoji keeps its size inside the fixed 44 circle, like the rest of the picture's text. */
function Emoji({ children }: { children: string }) {
  return (
    <AppText variant="body" style={styles.emoji} maxFontSizeMultiplier={1}>
      {children}
    </AppText>
  );
}

const STAGE_HEIGHT = 330;

const styles = StyleSheet.create({
  intro: { gap: 12, marginTop: 12 },
  headline: { fontFamily: fontFamily.semiBold },
  lead: { maxWidth: 300 },
  stageBox: { alignSelf: 'center', marginTop: 20 },
  stage: { width: WELCOME_STAGE_WIDTH, height: STAGE_HEIGHT, transformOrigin: 'top left' },
  mini: { position: 'absolute', width: 170, borderRadius: 20, padding: 16 },
  left: { left: 8, top: 40, transform: [{ rotate: '-7deg' }] },
  right: { right: 6, top: 0, transform: [{ rotate: '6deg' }] },
  hero: { position: 'absolute', left: '50%', top: 150, width: 200, marginLeft: -100, borderRadius: 24, padding: 18, transform: [{ rotate: '-1deg' }] },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emoji: size.emoji.md,
  cardLabel: { marginTop: 16 },
  heroAmount: { fontFamily: fontFamily.medium },
  bar: { height: 8, borderRadius: 999, marginTop: 12, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
});

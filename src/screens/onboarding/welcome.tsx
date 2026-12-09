// Onboarding step 1, design `onb-1`: what the app does, and that it holds no money (SPEC.md F1).
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { fixedWhite } from '@/components/format';
import { useHaptics } from '@/hooks/use-haptics';
import { fontFamily, tint, useTheme, type WalletAccent } from '@/theme';

import { OnboardingFrame } from './frame';

export function OnboardingWelcome() {
  const { colors, type, shadows } = useTheme();
  const haptics = useHaptics();

  const next = () => {
    void haptics.impact('light');
    router.push('/onboarding/wallets');
  };

  return (
    <OnboardingFrame step="welcome" cta="Get started" onNext={next} testID="onboarding-welcome-screen">
      <View style={styles.intro}>
        <Text accessibilityRole="header" style={[type.display, styles.headline, { color: colors.text }]}>
          Spend with a plan.
        </Text>
        <Text style={[type.body, styles.lead, { color: colors.textMuted }]}>Split your UPI spends into wallets. We never hold your money.</Text>
      </View>
      {/* Decorative: three wallet cards fanned out. */}
      <View style={styles.stage} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <MiniCard emoji="🛒" name="Groceries" amount="₹2,150" fill={0.72} accent="teal" style={styles.left} />
        <MiniCard emoji="🎬" name="Entertainment" amount="₹500" fill={1} accent="apricot" style={styles.right} />
        <View style={[styles.hero, { backgroundColor: colors.wallet.lavender }, shadows.floating]}>
          <View style={[styles.circle, { backgroundColor: tint(fixedWhite(colors), 0.22) }]}>
            <Text style={styles.emoji}>🍜</Text>
          </View>
          <Text style={[type.label, styles.cardLabel, { color: fixedWhite(colors), opacity: 0.85 }]}>Food</Text>
          <Text style={[type.greeting, { fontFamily: fontFamily.medium, fontSize: 28, lineHeight: 32, color: fixedWhite(colors) }]}>₹1,000</Text>
          <View style={[styles.bar, { backgroundColor: tint(fixedWhite(colors), 0.3) }]}>
            <View style={[styles.barFill, { width: '100%', backgroundColor: fixedWhite(colors) }]} />
          </View>
        </View>
      </View>
    </OnboardingFrame>
  );
}

type MiniCardProps = { emoji: string; name: string; amount: string; fill: number; accent: WalletAccent; style: object };

function MiniCard({ emoji, name, amount, fill, accent, style }: MiniCardProps) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.mini, { backgroundColor: colors.card }, style]}>
      <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
        <Text style={styles.emoji}>{emoji}</Text>
      </View>
      <Text style={[type.label, styles.cardLabel, { color: colors.textMuted }]}>{name}</Text>
      <Text style={[type.amount, { color: colors.text }]}>{amount}</Text>
      <View style={[styles.bar, { backgroundColor: colors.hairline }]}>
        <View style={[styles.barFill, { width: `${fill * 100}%`, backgroundColor: colors.wallet[accent] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  intro: { gap: 12, marginTop: 12 },
  headline: { fontFamily: fontFamily.semiBold },
  lead: { maxWidth: 300 },
  stage: { height: 330, marginTop: 20 },
  mini: { position: 'absolute', width: 170, borderRadius: 20, padding: 16 },
  left: { left: 8, top: 40, transform: [{ rotate: '-7deg' }] },
  right: { right: 6, top: 0, transform: [{ rotate: '6deg' }] },
  hero: { position: 'absolute', left: '50%', top: 150, width: 200, marginLeft: -100, borderRadius: 24, padding: 18, transform: [{ rotate: '-1deg' }] },
  circle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20, lineHeight: 24 },
  cardLabel: { marginTop: 16 },
  bar: { height: 8, borderRadius: 999, marginTop: 12, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
});

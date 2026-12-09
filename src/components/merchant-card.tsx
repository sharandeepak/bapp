// Merchant card from the `pay` screen: "Paying" title with a "Change wallet" pill, then a 48
// initials circle, the merchant name and UPI ID.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { fontFamily, useTheme } from '@/theme';

type Props = {
  /** "ST" for Sharma Tea Stall, from the hook. */
  initials: string;
  name: string;
  upiId: string;
  title?: string;
  onChangeWallet: () => void;
  testID?: string;
};

const CIRCLE = 48;

export function MerchantCard({ initials, name, upiId, title = 'Paying', onChangeWallet, testID }: Props) {
  const { colors, radii, spacing } = useTheme();
  return (
    <View testID={testID} style={[styles.card, { borderRadius: radii.card, padding: spacing.cardPadding, backgroundColor: colors.card }]}>
      <View style={styles.head}>
        <AppText variant="cardTitle" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title}
        </AppText>
        <SecondaryPill label="Change wallet" surface="card" onPress={onChangeWallet} />
      </View>
      <View style={styles.merchant} accessible accessibilityLabel={`${name}, ${upiId}`}>
        <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
          {/* The circle keeps its size at any font scale, so the initials do too. */}
          <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }} maxFontSizeMultiplier={1}>
            {initials}
          </AppText>
        </View>
        <View style={styles.text}>
          <AppText variant="body" style={{ fontFamily: fontFamily.medium, color: colors.text }} numberOfLines={1}>
            {name}
          </AppText>
          <AppText variant="label" style={{ color: colors.textMuted }} numberOfLines={1}>
            {upiId}
          </AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flexShrink: 1 },
  merchant: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
});

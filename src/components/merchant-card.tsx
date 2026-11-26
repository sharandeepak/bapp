// Merchant card from the `pay` screen: "Paying" title with a "Change wallet" pill, then a 48
// initials circle, the merchant name and UPI ID.
import { StyleSheet, Text, View } from 'react-native';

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
  const { colors, type, radii, spacing } = useTheme();
  return (
    <View testID={testID} style={[styles.card, { borderRadius: radii.card, padding: spacing.cardPadding, backgroundColor: colors.card }]}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={[type.cardTitle, { color: colors.text }]}>
          {title}
        </Text>
        <SecondaryPill label="Change wallet" surface="card" onPress={onChangeWallet} />
      </View>
      <View style={styles.merchant} accessible accessibilityLabel={`${name}, ${upiId}`}>
        <View style={[styles.circle, { backgroundColor: colors.cardAlt }]}>
          <Text style={[type.body, { fontFamily: fontFamily.medium, color: colors.text }]}>{initials}</Text>
        </View>
        <View style={styles.text}>
          <Text style={[type.body, { fontFamily: fontFamily.medium, color: colors.text }]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[type.label, { color: colors.textMuted }]} numberOfLines={1}>
            {upiId}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  merchant: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  circle: { width: CIRCLE, height: CIRCLE, borderRadius: CIRCLE / 2, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
});

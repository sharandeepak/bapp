// Settings building blocks from design `settings`: a muted section label over a card, and rows
// with a 40 icon circle, label, optional value or status line, and a chevron, toggle or nothing.
// Also the sub-screen header (back circle, centred title) used by All wallets, Archived and
// UPI apps.
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { BackIcon, ChevronRightIcon, type IconProps } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { tint, useContentColumn, useTheme } from '@/theme';

type Icon = (props: IconProps) => ReactNode;

export function Section({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  const { colors, radii } = useTheme();
  return (
    <View style={styles.section} testID={testID}>
      <AppText variant="label" accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textMuted }]}>
        {title}
      </AppText>
      <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]}>{children}</View>
    </View>
  );
}

type RowProps = {
  icon: Icon;
  label: string;
  /** Muted text on the right, such as "30 min" or "None". */
  value?: string;
  /** For a value that warns. */
  valueColor?: string;
  /** A second line under the label, such as the SMS permission state. */
  status?: { text: string; color: string };
  /** Shown before the chevron, such as the UPI app logos. */
  accessory?: ReactNode;
  /** A trailing control (a toggle). Rows with a control are not pressable themselves. */
  control?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
  /** Draws the divider under the row. False for the last row of a card. */
  divider?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

export function Row({ icon: IconComponent, label, value, valueColor, status, accessory, control, onPress, destructive, divider = true, accessibilityLabel, testID }: RowProps) {
  const { colors, size } = useTheme();
  // The row is one element to a screen reader, so its name carries the value and the status line too.
  const name = accessibilityLabel ?? [label, value, status?.text].filter(Boolean).join(', ');
  const ink = destructive ? colors.dangerInk : colors.text;
  const body = (
    <>
      <View style={[styles.iconCircle, { width: size.iconButtonInRow, height: size.iconButtonInRow, backgroundColor: destructive ? tint(colors.danger, 0.14) : colors.cardAlt }]}>
        <IconComponent color={ink} size={20} />
      </View>
      <View style={styles.labels}>
        <AppText variant="body" style={{ color: ink }}>{label}</AppText>
        {status ? <AppText variant="label" style={{ color: status.color }}>{status.text}</AppText> : null}
      </View>
      {value ? <AppText variant="body" style={[styles.value, { color: valueColor ?? colors.textMuted }]} numberOfLines={1}>{value}</AppText> : null}
      {accessory}
      {control}
      {onPress && !destructive && !control ? <ChevronRightIcon color={colors.textMuted} size={18} /> : null}
    </>
  );
  const rowStyle = [styles.row, { minHeight: size.minTouch + 20, borderBottomColor: colors.hairline, borderBottomWidth: divider ? StyleSheet.hairlineWidth * 2 : 0 }];

  if (onPress && !control) {
    return (
      <PressScale accessibilityRole="button" accessibilityLabel={name} onPress={onPress} testID={testID} style={rowStyle}>
        {body}
      </PressScale>
    );
  }
  return (
    <View style={rowStyle} testID={testID} accessible={!control} accessibilityLabel={control ? undefined : name}>
      {body}
    </View>
  );
}

/** A row whose control sits under the label at full width (Theme, Wallet cards). */
export function StackedRow({ icon: IconComponent, label, note, children, divider = true }: { icon: Icon; label: string; note?: string; children: ReactNode; divider?: boolean }) {
  const { colors, size } = useTheme();
  return (
    <View style={[styles.stacked, { borderBottomColor: colors.hairline, borderBottomWidth: divider ? StyleSheet.hairlineWidth * 2 : 0 }]}>
      <View style={styles.stackedHead}>
        <View style={[styles.iconCircle, { width: size.iconButtonInRow, height: size.iconButtonInRow, backgroundColor: colors.cardAlt }]}>
          <IconComponent color={colors.text} size={20} />
        </View>
        <AppText variant="body" style={{ color: colors.text }}>{label}</AppText>
      </View>
      {children}
      {note ? <AppText variant="label" style={[styles.note, { color: colors.textMuted }]}>{note}</AppText> : null}
    </View>
  );
}

/** Back circle and centred title for pushed screens: All wallets, Archived, UPI apps. */
export function SubScreenHeader({ title }: { title: string }) {
  const { colors, size } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  return (
    <View style={[styles.header, column, { paddingTop: insets.top + 10 }]}>
      <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={() => router.back()} testID="back-button" />
      <AppText variant="screenTitle" accessibilityRole="header" style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
        {title}
      </AppText>
      <View style={{ width: size.iconButton }} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionTitle: { paddingLeft: 4 },
  card: { paddingHorizontal: 16, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  iconCircle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  labels: { flex: 1, minWidth: 0 },
  value: { flexShrink: 1, textAlign: 'right' },
  stacked: { gap: 12, paddingTop: 12, paddingBottom: 14 },
  stackedHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  note: { paddingLeft: 4 },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerTitle: { flex: 1, textAlign: 'center' },
});

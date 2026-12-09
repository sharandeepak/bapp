// Status tags from the design system ("Status tags"): micro text in a pill with a tint.
// Pending and Low use the warning tint (22%), Verified the success tint (16%), Overspend and
// Overspent the danger tint (16%), Not verified a warning outline, Cancelled a muted fill.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { type ThemeColors, tint, tintAlpha, useTheme } from '@/theme';

export type StatusTagKind = 'pending' | 'notVerified' | 'verified' | 'cancelled' | 'overspend' | 'overspent' | 'low' | 'default';

const LABELS: Record<StatusTagKind, string> = {
  pending: 'Pending',
  notVerified: 'Not verified',
  verified: 'Verified',
  cancelled: 'Cancelled',
  overspend: 'Overspend',
  overspent: 'Overspent',
  low: 'Low',
  default: 'Default',
};

type Look = { bg: string; fg: string; border: string };

function look(kind: StatusTagKind, colors: ThemeColors): Look {
  switch (kind) {
    case 'pending':
    case 'low':
      return { bg: tint(colors.warning, tintAlpha.warningTag), fg: colors.warningInk, border: 'transparent' };
    case 'notVerified':
      return { bg: 'transparent', fg: colors.warningInk, border: colors.warning };
    case 'verified':
      return { bg: tint(colors.success, tintAlpha.successTag), fg: colors.successInk, border: 'transparent' };
    case 'overspend':
    case 'overspent':
      return { bg: tint(colors.danger, tintAlpha.dangerTag), fg: colors.dangerInk, border: 'transparent' };
    case 'cancelled':
    case 'default':
      return { bg: colors.cardAlt, fg: kind === 'cancelled' ? colors.textMuted : colors.text, border: 'transparent' };
  }
}

type Props = {
  kind: StatusTagKind;
  /** Override the background and text, for a tag on a solid accent (vivid tiles). */
  backgroundColor?: string;
  color?: string;
};

export function StatusTag({ kind, backgroundColor, color }: Props) {
  const { colors, radii } = useTheme();
  const { bg, fg, border } = look(kind, colors);
  return (
    <View style={[styles.tag, { borderRadius: radii.pill, backgroundColor: backgroundColor ?? bg, borderColor: border }]}>
      <AppText variant="micro" style={{ color: color ?? fg }} numberOfLines={1}>
        {LABELS[kind]}
      </AppText>
    </View>
  );
}

export function statusTagLabel(kind: StatusTagKind): string {
  return LABELS[kind];
}

const styles = StyleSheet.create({
  tag: { paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
});

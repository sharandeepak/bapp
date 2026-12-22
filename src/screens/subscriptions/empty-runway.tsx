// No subscriptions yet (design `subs-empty`): an empty runway fading out, what the tab does, and the
// way in.
import { StyleSheet, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { PlusIcon } from '@/components/icons';
import { useTheme } from '@/theme';

const STAGE = 244;
const RAIL = 2;
const RAIL_TOP = 12;
const GHOSTS: { top: number; right: number; opacity: number; cut?: boolean }[] = [
  { top: 56, right: 0, opacity: 0.9 },
  { top: 132, right: 48, opacity: 0.6 },
  { top: 208, right: 110, opacity: 0.3, cut: true },
];

export function EmptyRunway({ onAdd }: { onAdd: () => void }) {
  const { colors } = useTheme();
  const dashed = { borderColor: colors.dash };
  return (
    <View testID="subscriptions-empty" style={styles.root}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.stage}>
        {/* Drawn, not a border: Android has no dashes on a single side. */}
        <Svg width={RAIL} height={STAGE - RAIL_TOP} style={styles.rail}>
          <Line x1={RAIL / 2} y1={0} x2={RAIL / 2} y2={STAGE - RAIL_TOP} stroke={colors.dash} strokeWidth={RAIL} strokeDasharray="6 5" />
        </Svg>
        <View style={[styles.today, { backgroundColor: colors.ink, borderColor: colors.canvas }]} />
        <AppText variant="overline" style={[styles.todayLabel, { color: colors.textMuted }]}>
          TODAY
        </AppText>
        {GHOSTS.map(({ cut, ...ghost }) => (
          <View key={ghost.top} style={[styles.ghost, ghost]}>
            <View style={[styles.node, dashed, { backgroundColor: colors.canvas }]} />
            {/* The last one runs off the stage. It is drawn whole and the stage cuts it. */}
            <View style={cut ? styles.cut : styles.grow}>
              <View style={[styles.stop, dashed]} />
            </View>
          </View>
        ))}
      </View>
      <View style={styles.text}>
        <AppText variant="sheetTitle" accessibilityRole="header" style={{ color: colors.text }}>
          Nothing on the runway
        </AppText>
        <AppText variant="subsText" style={{ color: colors.textMuted }}>
          Add a subscription or a free trial. bapp reminds you before each charge until you answer.
        </AppText>
        <PrimaryPill large icon={PlusIcon} label="Add subscription" onPress={onAdd} testID="subscriptions-empty-add" style={styles.add} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 24 },
  stage: { height: STAGE, overflow: 'hidden' },
  rail: { position: 'absolute', left: 61, top: RAIL_TOP },
  today: { position: 'absolute', left: 51, top: 2, width: 22, height: 22, borderRadius: 11, borderWidth: 4 },
  todayLabel: { position: 'absolute', left: 84, top: 6 },
  ghost: { position: 'absolute', left: 55, flexDirection: 'row', alignItems: 'center', gap: 15 },
  node: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderStyle: 'dashed' },
  grow: { flex: 1 },
  cut: { flex: 1, height: 36, overflow: 'hidden' },
  add: { alignSelf: 'flex-start', marginTop: 14 },
  stop: { height: 64, borderRadius: 22, borderWidth: 1.5, borderStyle: 'dashed' },
  text: { gap: 6, paddingHorizontal: 4 },
});

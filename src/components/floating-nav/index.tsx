// Floating tab bar from design/WalletsApp.dc.html: an ink pill 64 high, 16 from the bottom,
// with Home and Review on the left, Activity and Settings on the right, and a 76 circle
// Scan button in the centre gap with a 6 pt canvas ring.
// Built from Pressable, Reanimated and react-native-svg: @expo/ui has no tab bar, and its
// Button cannot hold the SVG icon, badge and overlapping ring this design needs.
import { StyleSheet, Text, View } from 'react-native';

import { GearIcon, HomeIcon, InboxIcon, ListIcon, QrIcon } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { useTheme } from '@/theme';

export type NavTab = 'home' | 'review' | 'activity' | 'settings';

type Props = {
  activeTab: NavTab;
  /** Unmatched bank debits. The badge shows when above zero. */
  reviewCount: number;
  /** Bottom safe-area inset; the bar sits 16 above it. */
  bottomInset: number;
  onTabPress: (tab: NavTab) => void;
  onScanPress: () => void;
};

const TABS = {
  home: { label: 'Home', Icon: HomeIcon },
  review: { label: 'Review', Icon: InboxIcon },
  activity: { label: 'Activity', Icon: ListIcon },
  settings: { label: 'Settings', Icon: GearIcon },
} as const;

const NAV_TEXT_MAX_SCALE = 1.2;

const LEFT: NavTab[] = ['home', 'review'];
const RIGHT: NavTab[] = ['activity', 'settings'];

export function FloatingNav({ activeTab, reviewCount, bottomInset, onTabPress, onScanPress }: Props) {
  const { colors, shadows, size, spacing } = useTheme();
  const nav = size.nav;
  const ringed = nav.scan + nav.scanRing * 2;

  const renderTab = (tab: NavTab) => (
    <TabButton
      key={tab}
      tab={tab}
      active={tab === activeTab}
      badge={tab === 'review' ? reviewCount : 0}
      onPress={() => onTabPress(tab)}
    />
  );

  return (
    <View
      style={[styles.root, { height: bottomInset + nav.scanBottom - nav.scanRing + ringed }]}
      testID="floating-nav"
    >
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          shadows.floating,
          {
            left: spacing.gutter,
            right: spacing.gutter,
            bottom: nav.bottom + bottomInset,
            height: nav.height,
            padding: nav.padding,
            backgroundColor: colors.nav,
          },
        ]}
      >
        <View style={styles.group}>{LEFT.map(renderTab)}</View>
        <View style={{ width: nav.centreGap }} />
        <View style={styles.group}>{RIGHT.map(renderTab)}</View>
      </View>
      <View
        style={[styles.scanSlot, { bottom: nav.scanBottom - nav.scanRing + bottomInset, marginLeft: -ringed / 2 }]}
      >
        <CirclePressable
          accessibilityRole="button"
          accessibilityLabel="Scan and pay"
          testID="nav-scan"
          onPress={onScanPress}
          style={[
            styles.scan,
            shadows.scan,
            {
              width: ringed,
              height: ringed,
              borderWidth: nav.scanRing,
              borderColor: colors.canvas,
              backgroundColor: colors.navOn,
            },
          ]}
        >
          <QrIcon color={colors.navOnText} size={nav.scanIcon} />
        </CirclePressable>
      </View>
    </View>
  );
}

type TabButtonProps = { tab: NavTab; active: boolean; badge: number; onPress: () => void };

function TabButton({ tab, active, badge, onPress }: TabButtonProps) {
  const { colors, type, size } = useTheme();
  const { label, Icon } = TABS[tab];
  const foreground = active ? colors.navOnText : colors.navIdleIcon;
  const nav = size.nav;

  return (
    <CirclePressable
      accessibilityRole="tab"
      aria-selected={active}
      accessibilityLabel={badge > 0 ? `${label}, ${badge} to review` : label}
      testID={`nav-${tab}`}
      onPress={onPress}
      style={[
        styles.tab,
        { width: nav.tabWidth, height: nav.tabHeight, backgroundColor: active ? colors.navOn : 'transparent' },
      ]}
    >
      <Icon color={foreground} size={size.icon} />
      {/* The bar has a fixed 48 pt tab, so labels stop growing at 1.2x (system tab bars do the same). */}
      <Text style={[type.navLabel, { color: foreground }]} numberOfLines={1} maxFontSizeMultiplier={NAV_TEXT_MAX_SCALE}>
        {label}
      </Text>
      {badge > 0 ? (
        <View
          style={[
            styles.badge,
            {
              minWidth: nav.badge + nav.badgeRing * 2,
              height: nav.badge + nav.badgeRing * 2,
              borderWidth: nav.badgeRing,
              borderColor: colors.nav,
              backgroundColor: colors.danger,
            },
          ]}
        >
          <Text
            style={[type.micro, styles.badgeText, { color: colors.onDanger }]}
            maxFontSizeMultiplier={NAV_TEXT_MAX_SCALE}
          >
            {String(badge)}
          </Text>
        </View>
      ) : null}
    </CirclePressable>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' },
  bar: {
    position: 'absolute',
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
  },
  group: { flex: 1, flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center' },
  tab: { borderRadius: 999, alignItems: 'center', justifyContent: 'center', gap: 2 },
  badge: {
    position: 'absolute',
    top: 0,
    right: 4,
    borderRadius: 999,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { letterSpacing: 0 },
  scanSlot: { position: 'absolute', left: '50%', pointerEvents: 'box-none' },
  scan: {
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

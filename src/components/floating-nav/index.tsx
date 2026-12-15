// Floating tab bar from design/WalletsApp.dc.html: an ink pill 64 high, 16 from the bottom,
// with Home and Review on the left, Activity and Settings on the right, and a 76 circle
// Scan button in the centre gap with a 6 pt canvas ring.
// Built from Pressable, Reanimated and react-native-svg: @expo/ui has no tab bar, and its
// Button cannot hold the SVG icon, badge and overlapping ring this design needs.
import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { AppText } from '@/components/app-text';
import { GearIcon, HomeIcon, InboxIcon, ListIcon, QrIcon } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { useLayout, useTheme } from '@/theme';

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

/** The fade starts this far above the pill's top edge. */
const FADE_LEAD = 32;

const LEFT: NavTab[] = ['home', 'review'];
const RIGHT: NavTab[] = ['activity', 'settings'];

export function FloatingNav({ activeTab, reviewCount, bottomInset, onTabPress, onScanPress }: Props) {
  const { colors, shadows, size } = useTheme();
  const { columnInset } = useLayout();
  const nav = size.nav;
  const ringed = nav.scan + nav.scanRing * 2;
  // From 32 above the pill's top to the screen bottom, safe-area inset included.
  const fadeHeight = bottomInset + nav.bottom + nav.height + FADE_LEAD;
  const rootHeight = Math.max(fadeHeight, bottomInset + nav.scanBottom - nav.scanRing + ringed);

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
      style={[styles.root, { height: rootHeight }]}
      testID="floating-nav"
    >
      <BottomFade color={colors.canvas} height={fadeHeight} />
      <View
        accessibilityRole="tablist"
        style={[
          styles.bar,
          shadows.floating,
          {
            left: columnInset,
            right: columnInset,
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

/** Canvas colour from 0 to full opacity, so rows scrolled under the nav dissolve instead of being cut. */
function BottomFade({ color, height }: { color: string; height: number }) {
  // Each gradient needs its own id: on web every inline SVG shares one id space.
  const id = `fade${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <View pointerEvents="none" style={[styles.fade, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={color} stopOpacity={0} />
            <Stop offset="1" stopColor={color} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

type TabButtonProps = { tab: NavTab; active: boolean; badge: number; onPress: () => void };

function TabButton({ tab, active, badge, onPress }: TabButtonProps) {
  const { colors, size } = useTheme();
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
      {/* The bar has a fixed 48 pt tab, so the navLabel style stops growing at 1.2x (system tab bars do the same). */}
      <AppText variant="navLabel" style={{ color: foreground }} numberOfLines={1}>
        {label}
      </AppText>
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
          <AppText variant="micro" style={[styles.badgeText, { color: colors.onDanger }]} maxFontSizeMultiplier={1}>
            {String(badge)}
          </AppText>
        </View>
      ) : null}
    </CirclePressable>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0 },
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

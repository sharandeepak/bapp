// Buttons from design/Wallets Design System.dc.html ("Buttons"): primary pill (56, ink),
// secondary pill (44, card on canvas or cardAlt on cards), text link (ink or danger ink)
// and the 48 circle icon button. Built from Pressable and Reanimated: @expo/ui Button
// cannot hold the leading logo circle, trailing chevron or the press scale this design needs.
import type { ReactNode } from 'react';
import { Pressable, type StyleProp, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useEffect } from 'react';
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { ChevronDownIcon, type IconProps } from '@/components/icons';
import { CirclePressable, PressScale, usePressScale } from '@/components/press-scale';
import { fontScaleCap, tint, type, useTheme } from '@/theme';

/** Where the control sits. Secondary pills and icon buttons step up one surface. */
export type Surface = 'canvas' | 'card';

type Icon = (props: IconProps) => ReactNode;

const DISABLED_PRIMARY = 0.35;
const DISABLED_SECONDARY = 0.5;
const LEADING_CIRCLE = 40;
const ACTION_CIRCLE = 36;
/** The trailing circle on a primary pill is onInk at 16% over the ink. */
const TRAILING_TINT = 0.16;
const SECONDARY_PADDING = 18;
const LABEL_MIN_SCALE = 0.75;

type PrimaryPillProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Looks unavailable but still takes taps, for a button that answers with what is missing. The trailing button keeps working. */
  dimmed?: boolean;
  /** A leading circle: an icon (Add expense) or a node such as a UPI app logo (Pay with GPay). */
  leading?: { icon: Icon } | { node: ReactNode };
  /** A trailing circle button, such as the UPI app switch chevron. */
  trailing?: { accessibilityLabel: string; onPress: () => void };
  /** Override the visible label for screen readers, for example "Pay 200 rupees with GPay". */
  accessibilityLabel?: string;
  /** What a dimmed button still needs. A screen reader cannot see that it is dimmed. */
  accessibilityHint?: string;
  /** 16 pt label, as on the Subscriptions screens. */
  large?: boolean;
  /** A plain icon before the label, for a pill that hugs its label. */
  icon?: Icon;
  /** 44 tall with 18 side padding, the secondary pill's size, for a pair of buttons that should match. */
  compact?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

export function PrimaryPill({ label, onPress, disabled, dimmed, leading, trailing, accessibilityLabel, accessibilityHint, large, icon: IconComponent, compact, testID, style }: PrimaryPillProps) {
  const { colors, size, radii } = useTheme();
  const { pressed, animatedStyle } = usePressScale();
  const hasSides = leading !== undefined || trailing !== undefined;
  const spacer = <View style={{ width: LEADING_CIRCLE }} />;

  // The pill scales as one piece; the main area and the trailing button are sibling
  // pressables, so neither button sits inside the other.
  return (
    <Animated.View
      style={[
        styles.pillRow,
        style,
        {
          minHeight: compact ? size.secondaryPill : size.primaryPill,
          borderRadius: radii.pill,
          backgroundColor: dimmed ? tint(colors.ink, DISABLED_PRIMARY) : colors.ink,
          paddingHorizontal: hasSides ? 8 : 0,
          opacity: disabled ? DISABLED_PRIMARY : 1,
        },
        animatedStyle,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityHint={accessibilityHint}
        aria-disabled={!!disabled}
        disabled={disabled}
        onPress={onPress}
        onPressIn={() => pressed.set(1)}
        onPressOut={() => pressed.set(0)}
        testID={testID}
        style={[styles.pillRow, IconComponent ? styles.hug : styles.grow, styles.fullHeight, { paddingHorizontal: hasSides ? 0 : compact ? SECONDARY_PADDING : IconComponent ? 28 : 24 }]}
      >
        {leading ? (
          <View style={[styles.circle, { width: LEADING_CIRCLE, height: LEADING_CIRCLE, backgroundColor: colors.onInk }]}>
            {'icon' in leading ? <leading.icon color={colors.ink} size={20} /> : leading.node}
          </View>
        ) : hasSides ? (
          spacer
        ) : null}
        {IconComponent ? <IconComponent color={colors.onInk} size={20} /> : null}
        {/* Between two circles "Pay ₹1,00,000 with PhonePe" is wider than a 360 phone allows, and so is a long label with large system text. It shrinks before it cuts off. */}
        <AppText
          variant={large ? 'subsPill' : 'primaryPill'}
          style={[IconComponent ? styles.shrink : styles.grow, styles.centre, { color: colors.onInk }]}
          numberOfLines={1}
          adjustsFontSizeToFit={!IconComponent}
          minimumFontScale={IconComponent ? undefined : LABEL_MIN_SCALE}
        >
          {label}
        </AppText>
        {hasSides && !trailing ? spacer : null}
      </Pressable>
      {trailing ? (
        <CirclePressable
          accessibilityRole="button"
          accessibilityLabel={trailing.accessibilityLabel}
          aria-disabled={!!disabled}
          onPress={trailing.onPress}
          disabled={disabled}
          hitSlop={4}
          style={[styles.circle, { width: LEADING_CIRCLE, height: LEADING_CIRCLE, backgroundColor: tint(colors.onInk, TRAILING_TINT) }]}
        >
          <ChevronDownIcon color={colors.onInk} size={18} />
        </CirclePressable>
      ) : null}
    </Animated.View>
  );
}

/**
 * Style for each pill of an equal pair. Put it on both pills in a row with `flexWrap: 'wrap'`:
 * they share the row in equal halves, and stack at full width when a half is narrower than
 * `minWidth` (the longer pill's width at font scale 1), so a label never cuts off.
 */
export function usePillPairItem(minWidth: number): ViewStyle {
  const { fontScale } = useWindowDimensions();
  return { flexGrow: 1, flexBasis: Math.ceil(minWidth * fontScaleCap(type.primaryPill.maxScale, fontScale)) };
}

type ActionPillProps = {
  label: string;
  icon: Icon;
  onPress: () => void;
  /** `summary` sits on the ink summary card (Scan & pay); `ink` on a wallet hero (Add expense). */
  tone: 'summary' | 'ink';
  testID?: string;
};

/** The 52 pill with a leading 36 circle that sits in a card's cut-out corner. */
export function ActionPill({ label, icon: IconComponent, onPress, tone, testID }: ActionPillProps) {
  const { colors, radii } = useTheme();
  const bg = tone === 'summary' ? colors.summaryPill : colors.ink;
  const fg = tone === 'summary' ? colors.summaryPillText : colors.onInk;
  const circleBg = tone === 'summary' ? colors.summary : colors.onInk;
  const circleFg = tone === 'summary' ? colors.summaryText : colors.ink;

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={[styles.pillRow, styles.action, { borderRadius: radii.pill, backgroundColor: bg }]}
    >
      <View style={[styles.circle, { width: ACTION_CIRCLE, height: ACTION_CIRCLE, backgroundColor: circleBg }]}>
        <IconComponent color={circleFg} size={20} />
      </View>
      <AppText variant="primaryPill" style={[styles.shrink, { color: fg }]} numberOfLines={1}>
        {label}
      </AppText>
    </PressScale>
  );
}

type SecondaryPillProps = {
  label: string;
  onPress: () => void;
  surface?: Surface;
  disabled?: boolean;
  icon?: Icon;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

export function SecondaryPill({ label, onPress, surface = 'canvas', disabled, icon: IconComponent, accessibilityLabel, testID, style }: SecondaryPillProps) {
  const { colors, size, radii } = useTheme();
  const fg = disabled ? colors.textMuted : colors.text;

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      // The Pressable would stretch across a column parent; keep the touch area to the pill.
      containerStyle={[styles.selfStart, style]}
      style={[
        styles.pillRow,
        styles.secondary,
        {
          minHeight: size.secondaryPill,
          borderRadius: radii.pill,
          backgroundColor: surface === 'canvas' ? colors.card : colors.cardAlt,
          opacity: disabled ? DISABLED_SECONDARY : 1,
        },
      ]}
    >
      {IconComponent ? <IconComponent color={fg} size={18} /> : null}
      <AppText variant="secondaryPill" style={{ color: fg }} numberOfLines={1}>
        {label}
      </AppText>
    </PressScale>
  );
}

type TextLinkProps = {
  label: string;
  onPress: () => void;
  /** 48 tall with a 15 pt label, as on the Subscriptions screens. */
  large?: boolean;
  /** Danger ink for destructive links such as "Archive wallet". */
  destructive?: boolean;
  disabled?: boolean;
  /** What a screen reader says when the label alone is ambiguous, such as "Remove ravi@gmail.com". */
  accessibilityLabel?: string;
  testID?: string;
};

export function TextLink({ label, onPress, large, destructive, disabled, accessibilityLabel, testID }: TextLinkProps) {
  const { colors, size } = useTheme();
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[styles.link, { minHeight: large ? size.iconButton : size.minTouch, opacity: disabled ? DISABLED_SECONDARY : 1 }]}
    >
      <AppText variant={large ? 'subsTextStrong' : 'secondaryPill'} style={{ lineHeight: 22, color: destructive ? colors.dangerInk : colors.ink }}>
        {label}
      </AppText>
    </PressScale>
  );
}

type IconButtonProps = {
  icon: Icon;
  accessibilityLabel: string;
  onPress: () => void;
  surface?: Surface;
  disabled?: boolean;
  /** 48 by default; 40 inside settings rows and sheets (still a 44 touch target). */
  compact?: boolean;
  /** For an icon drawn smaller than the usual 22. */
  iconSize?: number;
  /** The icon turns once per 800 ms. With Reduce Motion it stays still and the button dims to 50%. */
  spinning?: boolean;
  testID?: string;
};

const SPIN_MS = 800;

export function IconButton({ icon: IconComponent, accessibilityLabel, onPress, surface = 'canvas', disabled, compact, iconSize, spinning, testID }: IconButtonProps) {
  const { colors, size, reduceMotion } = useTheme();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (spinning && !reduceMotion) {
      turn.set(0);
      turn.set(withRepeat(withTiming(1, { duration: SPIN_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never }), -1, false));
    } else {
      cancelAnimation(turn);
      turn.set(0);
    }
  }, [spinning, reduceMotion, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 360}deg` }] }));
  const diameter = compact ? size.iconButtonInRow : size.iconButton;
  const slop = Math.max(0, (size.minTouch - diameter) / 2);

  return (
    <CirclePressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      hitSlop={slop}
      testID={testID}
      style={[
        styles.circle,
        {
          width: diameter,
          height: diameter,
          backgroundColor: surface === 'canvas' ? colors.card : colors.cardAlt,
          opacity: disabled || (spinning && reduceMotion) ? DISABLED_SECONDARY : 1,
        },
      ]}
    >
      <Animated.View style={spin}>
        <IconComponent color={colors.text} size={iconSize ?? (compact ? 20 : size.icon)} />
      </Animated.View>
    </CirclePressable>
  );
}

const styles = StyleSheet.create({
  pillRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  grow: { flex: 1 },
  centre: { textAlign: 'center' },
  fullHeight: { alignSelf: 'stretch' },
  circle: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  // minHeight: the cut-out slot is 52, and a larger font grows the pill rather than clipping the label.
  action: { minHeight: 52, paddingLeft: 8, paddingRight: 22 },
  shrink: { flexShrink: 1 },
  hug: { gap: 8 },
  secondary: { paddingHorizontal: SECONDARY_PADDING, gap: 8 },
  selfStart: { alignSelf: 'flex-start' },
  link: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
});

// UPI app pieces from `onb-3` and `pay-apps`:
// - UpiAppLogo: the app's logo in a circle. Logos live in assets/images/upi: Google Pay,
//   PhonePe, Paytm and BHIM are public-domain SVGs from Wikimedia Commons, cropped to the mark;
//   CRED is its white shield on black. An unknown app falls back to its letter mark.
// - UpiAppRow: drag handle, 44 logo, name, optional "Default" tag and a checkbox; at least 44 high. The row
//   toggles the app; the handle is where a reorder list starts its drag.
// - UpiAppPicker: a row of 56 logo circles with names; the selected one is ringed in ink.
import { Image, type ImageSource } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { CheckboxBox } from '@/components/checkbox';
import { fixedWhite } from '@/components/format';
import { GripIcon } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { StatusTag } from '@/components/status-tag';
import { fontFamily, tint, useTheme } from '@/theme';

export type UpiAppDisplay = {
  id: string;
  name: string;
  /** Letter mark for an app with no logo file: "G", "Pe", "P", "C", "B". */
  short: string;
};

type Logo = {
  source: ImageSource;
  /** Share of the circle the logo fills. Wordmarks need more width than square marks. */
  scale: number;
  /** CRED's mark is white, so it sits on black like its app icon. */
  dark?: boolean;
};

const LOGOS: Record<string, Logo> = {
  gpay: { source: require('../../assets/images/upi/gpay.svg'), scale: 0.58 },
  phonepe: { source: require('../../assets/images/upi/phonepe.svg'), scale: 0.72 },
  paytm: { source: require('../../assets/images/upi/paytm.svg'), scale: 0.74 },
  cred: { source: require('../../assets/images/upi/cred.png'), scale: 0.62, dark: true },
  bhim: { source: require('../../assets/images/upi/bhim.svg'), scale: 0.72 },
};

const LOGO_RING_ALPHA = 0.08;
const GRIP_WIDTH = 24;

export function UpiAppLogo({ app, size }: { app: UpiAppDisplay; size: number }) {
  const { colors } = useTheme();
  const logo = LOGOS[app.id];
  return (
    <View
      style={[
        styles.logo,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: logo?.dark ? colors.logoDark : fixedWhite(colors),
          borderColor: tint(colors.summary, LOGO_RING_ALPHA),
        },
      ]}
    >
      {logo ? (
        <Image source={logo.source} style={{ width: size * logo.scale, height: size * logo.scale }} contentFit="contain" accessible={false} />
      ) : (
        // The circle keeps its size at any font scale, so the letter mark does too.
        <AppText variant={size >= 56 ? 'cardTitle' : 'body'} style={{ fontFamily: fontFamily.semiBold, color: colors.summary }} maxFontSizeMultiplier={1}>
          {app.short}
        </AppText>
      )}
    </View>
  );
}

type RowProps = {
  app: UpiAppDisplay;
  checked: boolean;
  onToggle: () => void;
  isDefault?: boolean;
  /** Shown as a "Set default" text button on a picked row that is not the default. */
  onSetDefault?: () => void;
  /** Long-press on the handle, for the reorder list to start a drag. */
  onDragStart?: () => void;
  /** One step up or down. Screen reader users reorder with these actions instead of a drag. */
  onMove?: (direction: 'up' | 'down') => void;
  testID?: string;
};

const MOVE_ACTIONS = [
  { name: 'moveUp', label: 'Move up' },
  { name: 'moveDown', label: 'Move down' },
];

export function UpiAppRow({ app, checked, onToggle, isDefault, onSetDefault, onDragStart, onMove, testID }: RowProps) {
  const { colors, size } = useTheme();
  // The grip is 24 wide; the slop widens its touch area to 44.
  const gripSlop = { left: (size.minTouch - GRIP_WIDTH) / 2, right: (size.minTouch - GRIP_WIDTH) / 2 };
  return (
    <View style={styles.row}>
      {onDragStart ? (
        <CirclePressable
          accessibilityRole="button"
          accessibilityLabel={`Reorder ${app.name}`}
          accessibilityHint={onMove ? 'Long press and drag, or use the actions, to change the order' : 'Long press and drag to change the order'}
          accessibilityActions={onMove ? MOVE_ACTIONS : undefined}
          onAccessibilityAction={(event) => onMove?.(event.nativeEvent.actionName === 'moveUp' ? 'up' : 'down')}
          onLongPress={onDragStart}
          hitSlop={gripSlop}
          style={[styles.grip, { minHeight: size.minTouch }]}
        >
          <GripIcon color={colors.textMuted} size={18} />
        </CirclePressable>
      ) : (
        <View accessibilityElementsHidden importantForAccessibility="no" style={[styles.grip, { minHeight: size.minTouch }]}>
          <GripIcon color={colors.textMuted} size={18} />
        </View>
      )}
      <PressScale
        accessibilityRole="checkbox"
        accessibilityLabel={isDefault ? `${app.name}, default` : app.name}
        aria-checked={checked}
        onPress={onToggle}
        testID={testID}
        containerStyle={styles.grow}
        style={styles.toggle}
      >
        <UpiAppLogo app={app} size={44} />
        <AppText variant="body" style={[styles.grow, { color: colors.text }]} numberOfLines={1}>
          {app.name}
        </AppText>
        {isDefault ? <StatusTag kind="default" /> : null}
      </PressScale>
      {checked && !isDefault && onSetDefault ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`Set ${app.name} as default`}
          onPress={onSetDefault}
          testID={testID ? `${testID}-set-default` : undefined}
          style={[styles.setDefault, { minHeight: size.minTouch }]}
        >
          <AppText variant="label" style={{ color: colors.ink }}>
            Set default
          </AppText>
        </PressScale>
      ) : null}
      {/* The row above already toggles; this box is the same tap target, hidden from screen readers. */}
      <PressScale accessible={false} importantForAccessibility="no" onPress={onToggle} style={styles.box}>
        <CheckboxBox checked={checked} boxSize={22} radius={7} />
      </PressScale>
    </View>
  );
}

type PickerProps = {
  apps: UpiAppDisplay[];
  selectedId: string;
  onSelect: (id: string) => void;
};

const PICKER_LOGO = 56;

export function UpiAppPicker({ apps, selectedId, onSelect }: PickerProps) {
  const { colors } = useTheme();
  return (
    <View style={styles.picker} accessibilityRole="radiogroup">
      {apps.map((app) => {
        const selected = app.id === selectedId;
        return (
          <CirclePressable
            key={app.id}
            accessibilityRole="radio"
            accessibilityLabel={app.name}
            aria-checked={selected}
            onPress={() => onSelect(app.id)}
            style={styles.pickerItem}
          >
            <View style={[styles.ring, { borderColor: selected ? colors.ink : 'transparent' }]}>
              <UpiAppLogo app={app} size={PICKER_LOGO} />
            </View>
            <AppText variant="label" style={{ color: colors.text }} numberOfLines={1}>
              {app.name}
            </AppText>
          </CirclePressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  logo: { borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  grip: { width: GRIP_WIDTH, alignItems: 'center', justifyContent: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  grow: { flex: 1 },
  setDefault: { justifyContent: 'center', paddingHorizontal: 4 },
  box: { minHeight: 44, minWidth: 28, alignItems: 'center', justifyContent: 'center' },
  picker: { flexDirection: 'row', justifyContent: 'space-between' },
  pickerItem: { alignItems: 'center', gap: 8 },
  // 2 ink outline with a 3 gap, as the design's outline-offset.
  ring: { borderWidth: 2, borderRadius: 999, padding: 3, margin: -5 },
});

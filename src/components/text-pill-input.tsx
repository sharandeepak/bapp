// Text pill input from the design system: a cardAlt pill at least 52 high with 15 Regular text, an optional
// prefix (the "₹" on Monthly amount) and an optional trailing icon button (the note smile).
// Focus shows as a 1.5 border on the whole pill. The browser's own focus ring is off: it drew
// a square box around the inner text field, inset from the rounded pill. A solid 0 width
// outline replaces the browser's `outline-style: auto`, which Chrome draws at any width.
import { type ReactNode, useState } from 'react';
import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';

import { AppText } from '@/components/app-text';
import type { IconProps } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { fontFamily, fontScaleCap, useTheme } from '@/theme';

const HEIGHT = 52;
const TRAILING = 36;

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  /** Read by screen readers; pills often have no visible label. */
  accessibilityLabel: string;
  /** Text before the input, such as "₹". Shown in Medium. */
  prefix?: string;
  /** An icon before the text, such as the search glass. */
  icon?: (props: IconProps) => ReactNode;
  /** 15 pt text, as on the Subscriptions sheets. */
  large?: boolean;
  /** Medium weight for values such as a wallet name or amount. */
  emphasis?: boolean;
  trailingIcon?: (props: IconProps) => ReactNode;
  trailingAccessibilityLabel?: string;
  onTrailingPress?: () => void;
  /** Shown under the pill in danger ink; the pill gets a danger border. */
  error?: string;
  keyboardType?: TextInputProps['keyboardType'];
  maxLength?: number;
  editable?: boolean;
  /** The keyboard's return key. Shows "go" when set. */
  onSubmitEditing?: () => void;
  /** `card` (default) fills with cardAlt; `canvas` steps up to card. */
  surface?: 'canvas' | 'card';
  autoFocus?: boolean;
  onBlur?: () => void;
  testID?: string;
};

export function TextPillInput({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  prefix,
  icon: Icon,
  large,
  emphasis,
  trailingIcon: Trailing,
  trailingAccessibilityLabel,
  onTrailingPress,
  error,
  keyboardType,
  maxLength,
  editable = true,
  onSubmitEditing,
  surface = 'card',
  autoFocus,
  onBlur,
  testID,
}: Props) {
  const { colors, type, radii, size } = useTheme();
  const [focused, setFocused] = useState(false);
  const { maxScale, ...body } = large ? type.subsText : type.body;
  const textStyle = { fontFamily: emphasis || prefix ? fontFamily.medium : fontFamily.regular, color: colors.text };

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.pill,
          {
            borderRadius: radii.pill,
            backgroundColor: surface === 'canvas' ? colors.card : colors.cardAlt,
            paddingRight: Trailing ? 8 : 20,
            borderColor: error ? colors.danger : focused ? colors.text : 'transparent',
            opacity: editable ? 1 : 0.5,
          },
        ]}
      >
        {Icon ? (
          <View style={styles.icon}>
            <Icon color={colors.textMuted} size={18} />
          </View>
        ) : null}
        {prefix ? (
          <AppText variant="body" style={textStyle}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={surface === 'canvas' ? colors.textDetail : colors.textMuted}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={error}
          keyboardType={keyboardType}
          maxLength={maxLength}
          editable={editable}
          onSubmitEditing={onSubmitEditing}
          returnKeyType={onSubmitEditing ? 'go' : undefined}
          testID={testID}
          selectionColor={colors.ink}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          autoFocus={autoFocus}
          maxFontSizeMultiplier={fontScaleCap(maxScale)}
          style={[body, textStyle, styles.input]}
        />
        {Trailing ? (
          <CirclePressable
            accessibilityRole="button"
            accessibilityLabel={trailingAccessibilityLabel ?? accessibilityLabel}
            aria-disabled={!onTrailingPress || !editable}
            onPress={onTrailingPress}
            disabled={!onTrailingPress || !editable}
            hitSlop={(size.minTouch - TRAILING) / 2}
            style={styles.trailing}
          >
            <Trailing color={colors.textMuted} size={20} />
          </CirclePressable>
        ) : null}
      </View>
      {error ? (
        <AppText variant="label" style={[styles.error, { color: colors.dangerInk }]}>
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  pill: { minHeight: HEIGHT, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, gap: 2, borderWidth: 1.5 },
  // The 1.5 border sits inside the pill on both edges.
  input: { flex: 1, minWidth: 0, minHeight: HEIGHT - 3, paddingVertical: 0, outlineStyle: 'solid', outlineWidth: 0 },
  // With the pill's own gap and border, the icon starts 20 in and the text follows 10 after it.
  icon: { marginLeft: -1.5, marginRight: 8 },
  trailing: { width: TRAILING, height: TRAILING, borderRadius: TRAILING / 2, alignItems: 'center', justifyContent: 'center' },
  error: { paddingLeft: 20 },
});

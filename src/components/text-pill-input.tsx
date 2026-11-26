// Text pill input from the design system: a 52 cardAlt pill with 15 Regular text, an optional
// prefix (the "₹" on Monthly amount) and an optional trailing icon button (the note smile).
import type { ReactNode } from 'react';
import { StyleSheet, Text, TextInput, type TextInputProps, View } from 'react-native';

import type { IconProps } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { fontFamily, useTheme } from '@/theme';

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
  testID?: string;
};

export function TextPillInput({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  prefix,
  emphasis,
  trailingIcon: Trailing,
  trailingAccessibilityLabel,
  onTrailingPress,
  error,
  keyboardType,
  maxLength,
  editable = true,
  testID,
}: Props) {
  const { colors, type, radii, size } = useTheme();
  const textStyle = [type.body, { fontFamily: emphasis || prefix ? fontFamily.medium : fontFamily.regular, color: colors.text }];

  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.pill,
          {
            borderRadius: radii.pill,
            backgroundColor: colors.cardAlt,
            paddingRight: Trailing ? 8 : 20,
            borderColor: error ? colors.danger : 'transparent',
            opacity: editable ? 1 : 0.5,
          },
        ]}
      >
        {prefix ? <Text style={textStyle}>{prefix}</Text> : null}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={error}
          keyboardType={keyboardType}
          maxLength={maxLength}
          editable={editable}
          testID={testID}
          selectionColor={colors.ink}
          style={[textStyle, styles.input]}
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
      {error ? <Text style={[type.label, styles.error, { color: colors.dangerInk }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  pill: { height: HEIGHT, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, gap: 2, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, height: HEIGHT, paddingVertical: 0, outlineWidth: 0 },
  trailing: { width: TRAILING, height: TRAILING, borderRadius: TRAILING / 2, alignItems: 'center', justifyContent: 'center' },
  error: { paddingLeft: 20 },
});

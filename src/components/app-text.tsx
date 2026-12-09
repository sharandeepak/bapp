// The one text component: applies a type-scale style and its font-size cap
// (SPEC.md section 9, "Screen size and text size").
import { Text, type TextProps } from 'react-native';

import { fontScaleCap, type TypeVariant, useTheme } from '@/theme';

export type AppTextProps = TextProps & {
  variant: TypeVariant;
};

/** Renders a type-scale variant. `maxFontSizeMultiplier` may lower the variant's cap, never raise or remove it. */
export function AppText({ variant, style, maxFontSizeMultiplier, ...rest }: AppTextProps) {
  const { type } = useTheme();
  const { maxScale, ...textStyle } = type[variant];
  return <Text {...rest} style={[textStyle, style]} maxFontSizeMultiplier={fontScaleCap(maxScale, maxFontSizeMultiplier)} />;
}

// The wallet emoji in a 44 circle, as on wallet rows and onboarding tiles. The circle keeps its
// size at any font scale, so the emoji caps at 1x too.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { size } from '@/theme';

const DIAMETER = 44;

type Props = {
  emoji: string;
  /** Circle fill, a theme colour such as `colors.cardAlt`. */
  background: string;
};

export function EmojiCircle({ emoji, background }: Props) {
  return (
    <View style={[styles.circle, { backgroundColor: background }]}>
      <AppText variant="body" style={size.emoji.md} maxFontSizeMultiplier={1}>
        {emoji}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { width: DIAMETER, height: DIAMETER, borderRadius: DIAMETER / 2, alignItems: 'center', justifyContent: 'center' },
});

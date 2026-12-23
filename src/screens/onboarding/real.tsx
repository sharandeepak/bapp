// Step 3: the real number. It rolls up while a bubble drops in for every category, sized by its money.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BubbleField } from '@/components/bubble-field';
import { PrimaryPill, TextLink } from '@/components/button';
import { ErrorState, LoadingState } from '@/components/states';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { bubbleRadii } from '@/lib/bubble-physics';
import { useContentColumn, useTheme } from '@/theme';

import { fieldBubble, Rise, Stage, useFieldWidth, useNumberWidth } from './stage';
import { shared } from './styles';

const NUMBER_SIZE = 72;
const ROLL_MS = 1700;
const AREA = 0.42;

export function RealStep({ flow, onOpen }: { flow: Onboarding; onOpen: (bubble: string) => void }) {
  const { colors } = useTheme();
  const column = useContentColumn();
  const width = useNumberWidth();
  const field = useFieldWidth();
  const { real } = flow;
  const total = real.bubbles.reduce((sum, b) => sum + b.amount, 0);
  const guessLink = (
    <View style={shared.centred}>
      <TextLink label="Go with my guess" onPress={flow.useGuess} testID="real-guess" />
    </View>
  );

  if (real.status !== 'ready') {
    return (
      <Stage testID="onboarding-real-screen" footer={guessLink}>
        <View style={[shared.middle, column, styles.waiting]}>
          {real.status === 'error' ? (
            <ErrorState title="Couldn't add it up" line={real.error ?? undefined} onRetry={flow.readAgain} testID="real-error" />
          ) : (
            <>
              <AppText variant="display" accessibilityRole="header" accessibilityLiveRegion="polite" style={[shared.centredText, { color: colors.text }]}>
                Adding up your month
              </AppText>
              <LoadingState bare rows={2} testID="real-loading" />
            </>
          )}
        </View>
      </Stage>
    );
  }

  return (
    <Stage
      testID="onboarding-real-screen"
      words={
        <View style={styles.words}>
          <AppText variant="screenTitle" accessibilityRole="header" style={{ color: colors.text }}>
            The real number
          </AppText>
          <RollingNumber value={real.total} size={NUMBER_SIZE} maxWidth={width} color={colors.text} duration={ROLL_MS} testID="real-total" />
          <Rise delay={ROLL_MS}>
            <AppText variant="cardTitle" accessibilityLiveRegion="polite" style={[shared.centredText, { color: colors.text }]} testID="real-line">
              {real.line}
            </AppText>
          </Rise>
          <AppText variant="label" style={[shared.centredText, { color: colors.textDetail }]} testID="real-caption">
            {real.caption}
          </AppText>
        </View>
      }
      footer={
        <>
          <View style={styles.links}>
            {real.leftOut ? (
              <TextLink label={real.leftOut} onPress={flow.bringBack} testID="real-bring-back" />
            ) : (
              <AppText variant="label" style={[shared.centredText, { color: colors.textDetail }]}>
                {real.hint}
              </AppText>
            )}
          </View>
          <PrimaryPill large label={real.cta} onPress={flow.next} testID="onboarding-next" />
          {real.reading ? guessLink : null}
        </>
      }
    >
      <BubbleField
        bubbles={real.bubbles.map((b) => fieldBubble(b, colors, '. Opens its shops'))}
        radii={(w, h) => bubbleRadii(real.bubbles.map((b) => b.amount), total, w, h, AREA)}
        mode="toss"
        onTap={onOpen}
        style={[shared.fill, field]}
        testID="real-bubbles"
      />
    </Stage>
  );
}

const styles = StyleSheet.create({
  waiting: { gap: 20 },
  words: { alignItems: 'center', gap: 4 },
  links: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

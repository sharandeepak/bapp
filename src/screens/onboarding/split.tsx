// Step 3 without real sizes: "Where does most of it go?". Six equal bubbles; a tap makes one bigger.
import { View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BubbleField } from '@/components/bubble-field';
import { PrimaryPill } from '@/components/button';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { bubbleRadii } from '@/lib/bubble-physics';
import { useTheme } from '@/theme';

import { fieldBubble, Stage, StepTitle, useFieldWidth, useNumberWidth } from './stage';
import { shared } from './styles';

const NUMBER_SIZE = 44;
const AREA = 0.42;

export function SplitStep({ flow }: { flow: Onboarding }) {
  const { colors } = useTheme();
  const width = useNumberWidth();
  const field = useFieldWidth();
  const { split } = flow;
  const total = split.bubbles.reduce((sum, b) => sum + b.amount, 0);

  return (
    <Stage
      testID="onboarding-split-screen"
      words={
        <>
          <StepTitle centre>Where does most of it go?</StepTitle>
          <View style={shared.centred}>
            <RollingNumber value={split.total} size={NUMBER_SIZE} maxWidth={width} color={colors.text} testID="split-total" />
            <AppText variant="body" style={[shared.centredText, { color: colors.textDetail }]} testID="split-line">
              {split.note ?? (split.isGuess ? 'Your guess, split evenly for now.' : 'The real total, split evenly for now.')}
            </AppText>
            <AppText variant="body" style={[shared.centredText, { color: colors.textDetail }]}>
              Tap a bubble to make it bigger.
            </AppText>
          </View>
        </>
      }
      footer={<PrimaryPill large label="Give the biggest one a year" onPress={flow.next} testID="onboarding-next" />}
    >
      <BubbleField
        bubbles={split.bubbles.map((b) => fieldBubble(b, colors, '. Makes it bigger'))}
        radii={(w, h) => bubbleRadii(split.bubbles.map((b) => b.amount), total, w, h, AREA)}
        mode="toss"
        onTap={flow.weigh}
        style={[shared.fill, field]}
        testID="split-bubbles"
      />
    </Stage>
  );
}

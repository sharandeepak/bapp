// Step 1: guess last month's spending. One coin falls in for every ₹2,500.
import { View } from 'react-native';

import { AmountSlider } from '@/components/amount-slider';
import { AppText } from '@/components/app-text';
import { BubbleField, type FieldBubble } from '@/components/bubble-field';
import { PrimaryPill } from '@/components/button';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { coinRadius } from '@/lib/bubble-physics';
import { useTheme } from '@/theme';

import { Stage, StepTitle, useFieldWidth, useNumberWidth } from './stage';
import { shared } from './styles';

const NUMBER_SIZE = 68;

export function GuessStep({ flow }: { flow: Onboarding }) {
  const { colors } = useTheme();
  const { guess } = flow;
  const width = useNumberWidth();
  const field = useFieldWidth();
  const coins = Array.from({ length: guess.coins }, (_, i): FieldBubble => ({ id: String(i), fill: colors.coins[i % colors.coins.length], ink: colors.onWalletSmall, amount: '₹', accessibilityLabel: '' }));

  return (
    <Stage
      testID="onboarding-guess-screen"
      words={
        <>
          <StepTitle>Take a guess. What did last month cost you?</StepTitle>
          <View style={shared.centred}>
            <RollingNumber value={guess.label} size={NUMBER_SIZE} maxWidth={width} color={colors.text} live testID="guess-amount" />
            <AppText variant="body" style={{ color: colors.textDetail }}>
              One coin is ₹2,500
            </AppText>
          </View>
        </>
      }
      footer={
        <>
          <AmountSlider value={guess.value} min={guess.min} max={guess.max} step={guess.step} onChange={flow.setGuess} accessibilityLabel="Your guess for last month" testID="guess-slider" />
          <PrimaryPill large label="That's my guess" onPress={flow.next} testID="onboarding-next" />
        </>
      }
    >
      <BubbleField
        bubbles={coins}
        radii={(w, h) => coins.map(() => coinRadius(w, h))}
        mode="toss"
        coins={{ accessibilityLabel: `${guess.coins} coins` }}
        style={[shared.fill, field]}
        testID="guess-coins"
      />
    </Stage>
  );
}

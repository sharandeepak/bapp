// Step 8: the wallets it made, and what was set free. "Go to Home" saves it all.
import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { BubbleField, type FieldBubble } from '@/components/bubble-field';
import { PrimaryPill } from '@/components/button';
import { GoalPicture } from '@/components/goal-picture';
import type { Onboarding } from '@/hooks/use-onboarding';
import { bubbleRadii } from '@/lib/bubble-physics';
import { useTheme } from '@/theme';

import { fieldBubble, Rise, Stage, useFieldWidth } from './stage';
import { shared } from './styles';

const AREA = 0.42;
/** Two bubbles should not look like a full month. */
const FEW_AREA = 0.24;
const FEW = 3;

export function DoneStep({ flow }: { flow: Onboarding }) {
  const { colors, radii } = useTheme();
  const field = useFieldWidth();
  const { done, finishState } = flow;
  const goal: FieldBubble[] = done.goal ? [{ id: 'goal', fill: colors.card, ink: colors.text, amount: '', picture: <GoalPicture kind={done.goal.kind} />, accessibilityLabel: `${done.goal.name}, ${done.goal.amountLabel} a month` }] : [];
  const amounts = [...done.wallets.map((w) => w.amount), ...(done.goal ? [done.goal.amount] : [])];

  return (
    <Stage
      testID="onboarding-done-screen"
      words={
        <Rise>
          <AppText variant="finale" accessibilityRole="header" style={[shared.centredText, { color: colors.text }]}>
            {done.title}
          </AppText>
          <AppText variant="body" style={[shared.centredText, { color: colors.textDetail }]} testID="done-line">
            {done.line}
          </AppText>
        </Rise>
      }
      footer={
        <>
          {finishState.status === 'error' ? (
            <AppText variant="body" accessibilityRole="alert" style={[shared.centredText, styles.error, { color: colors.dangerInk, backgroundColor: colors.card, borderRadius: radii.tile }]} testID="done-error">
              {`Couldn't finish setup. ${finishState.error.message}`}
            </AppText>
          ) : null}
          <PrimaryPill large label={finishState.status === 'error' ? 'Try again' : 'Go to Home'} onPress={flow.finish} disabled={finishState.status === 'running'} testID="onboarding-next" />
        </>
      }
    >
      <BubbleField
        bubbles={[...done.wallets.map((w) => fieldBubble(w, colors)), ...goal]}
        radii={(w, h) => bubbleRadii(amounts, amounts.reduce((a, b) => a + b, 0), w, h, amounts.length < FEW ? FEW_AREA : AREA)}
        mode="toss"
        style={[shared.fill, field]}
        testID="done-bubbles"
      />
    </Stage>
  );
}

const styles = StyleSheet.create({
  // Danger ink is under 4.5:1 on this step's light ground, so it sits on a card.
  error: { paddingVertical: 10, paddingHorizontal: 14, overflow: 'hidden' },
});

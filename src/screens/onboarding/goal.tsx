// Step 5: what a year of the biggest bubble could be instead. Pick one, and say what it costs.
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill } from '@/components/button';
import { GoalPicture } from '@/components/goal-picture';
import { MinusIcon, PlusIcon } from '@/components/icons';
import { PressScale } from '@/components/press-scale';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { useContentColumn, useTheme } from '@/theme';

import { Rise, Stage, StepTitle, useNumberWidth } from './stage';
import { shared } from './styles';

const FIRST_DELAY = 120;
const NEXT_DELAY = 90;

export function GoalStep({ flow }: { flow: Onboarding }) {
  const { colors, radii, size } = useTheme();
  const column = useContentColumn();
  const width = useNumberWidth();
  const { goal } = flow;

  return (
    <Stage
      testID="onboarding-goal-screen"
      footer={
        <>
          <View style={[styles.price, { backgroundColor: colors.card, borderRadius: radii.pill }]}>
            <IconButton icon={MinusIcon} surface="card" accessibilityLabel="Lower the price" onPress={() => flow.movePrice(-1)} testID="goal-price-down" />
            <View style={styles.priceText}>
              <AppText variant="label" style={[shared.centredText, { color: colors.textDetail }]}>
                {`${goal.name} costs about`}
              </AppText>
              <RollingNumber value={goal.price} size={22} maxWidth={width - 2 * size.iconButton - 24} color={colors.text} live testID="goal-price" />
            </View>
            <IconButton icon={PlusIcon} surface="card" accessibilityLabel="Raise the price" onPress={() => flow.movePrice(1)} testID="goal-price-up" />
          </View>
          <PrimaryPill large label="I'd rather have that" onPress={flow.next} testID="onboarding-next" />
        </>
      }
    >
      <ScrollView contentContainerStyle={[column, styles.content]} showsVerticalScrollIndicator={false}>
        <StepTitle>{goal.title}</StepTitle>
        <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="What you would rather have">
          {goal.options.map((option, i) => (
            <Rise key={option.kind} delay={FIRST_DELAY + i * NEXT_DELAY} style={styles.cell}>
              <PressScale
                accessibilityRole="radio"
                aria-checked={option.selected}
                accessibilityLabel={`${option.count} ${option.unit}`}
                onPress={() => flow.pickGoal(option.kind)}
                testID={`goal-${option.kind}`}
                containerStyle={styles.fill}
                style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card, borderColor: option.selected ? colors.ink : colors.card }]}
              >
                <View style={[styles.picture, { borderRadius: radii.tile - 4 }]}>
                  <GoalPicture kind={option.kind} />
                </View>
                <View style={styles.words}>
                  <AppText variant="display" style={{ color: colors.text }}>
                    {option.count}
                  </AppText>
                  <AppText variant="subsDetail" style={{ color: colors.textDetail }}>
                    {option.unit}
                  </AppText>
                </View>
              </PressScale>
            </Rise>
          ))}
        </View>
      </ScrollView>
    </Stage>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: 16, paddingBottom: 8, gap: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  // Two to a row at any width: half the row is less than this basis plus the gap.
  cell: { flexGrow: 1, flexBasis: '40%' },
  fill: { flexGrow: 1 },
  card: { flexGrow: 1, padding: 6, paddingBottom: 12, borderWidth: 3, gap: 8 },
  picture: { height: 108, overflow: 'hidden' },
  words: { paddingHorizontal: 8 },
  price: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 6, minHeight: 60 },
  priceText: { flex: 1, alignItems: 'center' },
});

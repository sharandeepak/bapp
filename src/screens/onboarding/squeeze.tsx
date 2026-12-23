// Step 6: press and hold a bubble. ₹100 at a time comes out and flies to the goal, whose picture fills
// by how much of it a year pays for.
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { BubbleField } from '@/components/bubble-field';
import { PrimaryPill, TextLink } from '@/components/button';
import { RollingNumber } from '@/components/rolling-number';
import type { Onboarding } from '@/hooks/use-onboarding';
import { bubbleRadii } from '@/lib/bubble-physics';
import { useLayout, useTheme } from '@/theme';

import { FillingPicture } from './filling-picture';
import { fieldBubble, Rise, Stage, useFieldWidth, useIsShort, useNumberWidth } from './stage';
import { shared } from './styles';

const PICTURE = 136;
/** Smaller on a narrow phone, so the number beside it keeps its room. */
const PICTURE_SHARE = 0.34;
const GAP = 18;
const NUMBER_SIZE = 42;
const AREA = 0.46;
const FIELD_TOP = 12;

export function SqueezeStep({ flow }: { flow: Onboarding }) {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const width = useNumberWidth();
  const field = useFieldWidth();
  const isShort = useIsShort();
  const { squeeze } = flow;
  const picture = Math.min(PICTURE, Math.round(width * PICTURE_SHARE));

  return (
    <Stage
      testID="onboarding-squeeze-screen"
      words={
        <>
          <Rise>
            <AppText variant={isShort ? 'screenTitle' : 'prompt'} accessibilityRole="header" style={{ color: colors.text }}>
              Press and hold a bubble to squeeze some out.
            </AppText>
          </Rise>
          <View style={styles.goal}>
            <FillingPicture kind={flow.goal.kind} size={picture} share={squeeze.share} label={`${Math.round(squeeze.share * 100)}% of ${flow.goal.name} in a year`} />
            <View style={styles.numbers}>
              <RollingNumber value={squeeze.free} size={NUMBER_SIZE} maxWidth={width - picture - GAP} color={colors.text} live style={styles.left} testID="squeeze-free" />
              <AppText variant="body" style={{ color: colors.textDetail }}>
                set free a month
              </AppText>
              <AppText variant="cardTitle" style={{ color: colors.text }} testID="squeeze-when">
                {squeeze.when}
              </AppText>
            </View>
          </View>
        </>
      }
      footer={
        <>
          <PrimaryPill large label={squeeze.cta} onPress={flow.next} testID="onboarding-next" />
          <View style={[shared.centred, styles.putBack]}>{squeeze.canPutBack ? <TextLink label="Put it all back" onPress={flow.putBack} testID="squeeze-put-back" /> : null}</View>
        </>
      }
    >
      <BubbleField
        bubbles={squeeze.bubbles.map((b) => fieldBubble(b, colors, b.canSqueeze ? '. Squeezes out ₹100' : '. Cannot give more'))}
        radii={(w, h) => bubbleRadii(squeeze.bubbles.map((b) => b.amount), squeeze.spent, w, h, AREA)}
        mode="squeeze"
        onSqueeze={flow.squeezeSome}
        dropTo={{ x: gutter + picture / 2, y: -(FIELD_TOP + picture / 2) }}
        style={[shared.fill, field, styles.field]}
        testID="squeeze-bubbles"
      />
    </Stage>
  );
}

const styles = StyleSheet.create({
  goal: { flexDirection: 'row', alignItems: 'center', gap: GAP, paddingTop: 10 },
  numbers: { flex: 1, gap: 2 },
  left: { justifyContent: 'flex-start' },
  field: { marginTop: FIELD_TOP },
  putBack: { minHeight: 44 },
});

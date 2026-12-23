// Step 2: where the real number comes from. One button per source this phone has, and the guess.
import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, useWindowDimensions, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, SecondaryPill, TextLink } from '@/components/button';
import { ErrorState, LoadingState } from '@/components/states';
import type { Onboarding, SpendingSourceId } from '@/hooks/use-onboarding';
import { useContentColumn, useTheme } from '@/theme';

import { Rise, Stage, StepTitle } from './stage';
import { shared } from './styles';

/** Made-up messages, shown tilted like a dropped pile. */
const MESSAGES = [
  { text: 'Rs 412.00 debited to Swiggy', tilt: '-5deg', align: 'flex-start' },
  { text: 'Rs 186.00 debited to Rapido', tilt: '4deg', align: 'flex-end' },
  { text: 'Rs 1,240.00 debited to Fresh Mart', tilt: '-2deg', align: 'flex-start' },
  { text: 'Rs 40.00 to Sharma Tea Stall', tilt: '3deg', align: 'flex-end' },
] as const;
const MESSAGE_PADDING = 16;
const MESSAGE_GAP = 14;
const MESSAGE_LINE = 20;
const FIRST_DELAY = 200;
const NEXT_DELAY = 150;

export function SourceStep({ flow, onAsk }: { flow: Onboarding; onAsk: (source: SpendingSourceId) => void }) {
  const { colors, radii } = useTheme();
  const column = useContentColumn();
  const { fontScale } = useWindowDimensions();
  const [room, setRoom] = useState(0);
  // As many as fit between the words and the buttons, so none is cut.
  const messages = MESSAGES.slice(0, Math.floor(room / (2 * MESSAGE_PADDING + MESSAGE_GAP + MESSAGE_LINE * fontScale)));
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => setRoom(layout.height);
  const { source } = flow;
  const busy = source.state.status === 'running';

  return (
    <Stage
      testID="onboarding-source-screen"
      words={
        <>
          <StepTitle>Your bank texts already know the answer.</StepTitle>
          <Rise delay={80}>
            <AppText variant="body" style={{ color: colors.textDetail }}>
              Let bapp add up the last 30 days. It happens on this phone.
            </AppText>
          </Rise>
        </>
      }
      footer={
        <>
          {source.state.status === 'error' ? (
            <AppText variant="body" accessibilityRole="alert" style={[shared.centredText, { color: colors.dangerInk }]} testID="source-error">
              {source.state.error.message}
            </AppText>
          ) : null}
          {source.isBlocked ? (
            <AppText variant="body" accessibilityLiveRegion="polite" style={[shared.centredText, { color: colors.warningInk }]} testID="source-blocked">
              Turn on SMS in App info, Permissions. Then come back and tap Read my bank SMS.
            </AppText>
          ) : null}
          {source.status === 'loading' ? <LoadingState bare rows={1} /> : null}
          {source.options.map(({ id, label, isOn }, i) => {
            // Already allowed: nothing to ask, so it reads straight away.
            const press = () => (isOn ? flow.allow(id) : onAsk(id));
            return i === 0 ? (
              <PrimaryPill key={id} large label={label} onPress={press} disabled={busy} testID={`source-${id}`} />
            ) : (
              <SecondaryPill key={id} label={label} onPress={press} disabled={busy} style={styles.second} testID={`source-${id}`} />
            );
          })}
          <View style={shared.centred}>
            <TextLink label="Go with my guess" onPress={flow.useGuess} testID="source-guess" />
          </View>
        </>
      }
    >
      {source.status === 'error' ? (
        <View style={[shared.middle, column]}>
          <ErrorState title="Couldn't check this phone" line="You can go on with your guess." onRetry={source.retry} />
        </View>
      ) : (
        <View onLayout={measure} style={[shared.middle, column, styles.pile]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {messages.map(({ text, tilt, align }, i) => (
            <Rise key={text} delay={FIRST_DELAY + i * NEXT_DELAY} style={{ alignSelf: align }}>
              <View style={[styles.message, { backgroundColor: colors.card, borderRadius: radii.card, transform: [{ rotate: tilt }] }]}>
                <AppText variant="body" style={{ color: colors.text }}>
                  {text}
                </AppText>
              </View>
            </Rise>
          ))}
        </View>
      )}
    </Stage>
  );
}

const styles = StyleSheet.create({
  pile: { gap: MESSAGE_GAP, overflow: 'hidden' },
  message: { paddingVertical: MESSAGE_PADDING, paddingHorizontal: 18 },
  second: { alignSelf: 'center' },
});

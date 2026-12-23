// Onboarding, "Set free" (SPEC.md section 7, F1): one screen that walks eight steps, so the bar and the
// ground carry on from step to step. The answers live in `useOnboarding` until the last one.
import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, TextLink } from '@/components/button';
import { useCrossfadeIn, useCrossfadeOut } from '@/components/card-parts';
import { BackIcon } from '@/components/icons';
import { ProgressBar } from '@/components/progress-bar';
import { type AskedSource, SourceSheet } from '@/components/source-sheet';
import { type FlowStep, type Onboarding as OnboardingFlow, useOnboarding } from '@/hooks/use-onboarding';
import { motion, tint, type ThemeColors, useContentColumn, useTheme } from '@/theme';

import { DoneStep } from './done';
import { GoalStep } from './goal';
import { GuessStep } from './guess';
import { RealStep } from './real';
import { ShopSheet } from './shop-sheet';
import { SourceStep } from './source';
import { SplitStep } from './split';
import { SqueezeStep } from './squeeze';
import { TimeStep } from './time';
import { YearStep } from './year';

const TRACK = 0.12;
const STEPS = 8;

/** The goal step and the last one have their own ground. */
const groundOf = (step: FlowStep, colors: ThemeColors) => (step === 'goal' ? colors.groundGoal : step === 'done' ? colors.groundDone : colors.canvas);

export function Onboarding() {
  const { colors } = useTheme();
  const flow = useOnboarding();
  const { step, canGoBack, back } = flow;
  const [asking, setAsking] = useState<AskedSource | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openBubble = (step === 'real' && flow.real.bubbles.find((b) => b.key === openKey)) || null;

  // Android's back button walks the steps too.
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack) back();
      return canGoBack;
    });
    return () => listener.remove();
  });

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="onboarding-screen">
      <Ground color={groundOf(step, colors)} />
      <Header flow={flow} />
      <View key={step} style={styles.fill}>
        {step === 'guess' ? <GuessStep flow={flow} /> : null}
        {step === 'source' ? <SourceStep flow={flow} onAsk={setAsking} /> : null}
        {step === 'real' ? <RealStep flow={flow} onOpen={setOpenKey} /> : null}
        {step === 'split' ? <SplitStep flow={flow} /> : null}
        {step === 'year' ? <YearStep flow={flow} /> : null}
        {step === 'goal' ? <GoalStep flow={flow} /> : null}
        {step === 'squeeze' ? <SqueezeStep flow={flow} /> : null}
        {step === 'time' ? <TimeStep flow={flow} /> : null}
        {step === 'done' ? <DoneStep flow={flow} /> : null}
      </View>
      <SourceSheet
        source={asking}
        addsUp
        onAgree={(source) => {
          setAsking(null);
          flow.allow(source);
        }}
        onClose={() => setAsking(null)}
      />
      <ShopSheet bubble={openBubble} onMove={flow.moveShop} onClose={() => setOpenKey(null)} />
    </View>
  );
}

/** Fades to the next ground, so the colour washes in behind the words. */
function Ground({ color }: { color: string }) {
  const fadeIn = useCrossfadeIn();
  const fadeOut = useCrossfadeOut(motion.duration.emphasis);
  return (
    <Animated.View key={color} entering={fadeIn} exiting={fadeOut} pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />
  );
}

/** Back, the bar and Skip. The last step has nothing left to skip. */
function Header({ flow }: { flow: OnboardingFlow }) {
  const { colors, size } = useTheme();
  const column = useContentColumn();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, column, { paddingTop: insets.top + 10, minHeight: insets.top + 10 + size.iconButton }]}>
      {flow.step === 'done' ? null : (
        <>
          {flow.canGoBack ? <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={flow.back} testID="onboarding-back" /> : null}
          <ProgressBar progress={flow.progress} fillColor={colors.ink} trackColor={tint(colors.ink, TRACK)} accessibilityLabel={`Step ${Math.round(flow.progress * STEPS)} of ${STEPS}`} style={styles.progress} />
          <TextLink label="Skip" onPress={flow.skip} testID="onboarding-skip" />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, zIndex: 2 },
  progress: { flex: 1, height: 4 },
});

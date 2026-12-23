// Settings, top: "New account found" for each account whose debits wait for an answer (SPEC.md
// section 5, new account found; .scratch/bank-email/spec.md story 21). It stays until answered here,
// on the phone notification, or in Payment detection. Hidden when nothing waits.
import { StyleSheet, View } from 'react-native';
import Animated, { FadeOut, ReduceMotion } from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { PrimaryPill, SecondaryPill } from '@/components/button';
import { ErrorState } from '@/components/states';
import { useHaptics } from '@/hooks/use-haptics';
import { useAccountQuestions } from '@/hooks/use-tracked-accounts';
import { motion, useTheme } from '@/theme';
import type { AccountKey } from '@/types/accounts';

import { IconCircle, rowDivider, useCrossfadeIn } from '@/components/card-parts';
import { CardIcon } from './icons';
import { Section } from './rows';

const QUESTION = 'Track its debits? Until you answer, they are not counted.';
const ROW_GAP = 12;

export function AccountQuestionsSection() {
  const { colors, size, reduceMotion } = useTheme();
  const haptics = useHaptics();
  const questions = useAccountQuestions();
  // The section and each question fade in when found and fade out once answered (SPEC.md section 9).
  const fadeIn = useCrossfadeIn();
  const fadeOut = reduceMotion ? FadeOut.duration(motion.duration.reducedFade).reduceMotion(ReduceMotion.Never) : FadeOut.duration(motion.duration.standard);
  const { state } = questions;
  if (state.status === 'loading' || (state.status === 'ready' && state.data.length === 0)) return null;
  const busy = questions.answerState.status === 'running';

  // SPEC.md section 9 haptics: impact light per tap, error when the save fails. A tap while another
  // answer runs does nothing, so it fires no haptic and `undefined` below can only mean a failure.
  const answer = async (account: AccountKey, next: 'tracked' | 'ignored') => {
    if (questions.isAnswering()) return;
    void haptics.impact('light');
    if ((await questions.answer(account, next)) === undefined) void haptics.notify('error');
  };

  return (
    <Animated.View entering={fadeIn} exiting={fadeOut}>
      <Section title="New account found" testID="account-questions">
        {state.status === 'error' ? (
          <ErrorState bare title="Couldn't load new accounts" line={state.error.message} onRetry={questions.retry} testID="account-questions-error" />
        ) : (
          state.data.map((account, i) => {
            const id = `${account.bankId}-${account.last4}`;
            return (
              <Animated.View
                key={id}
                entering={fadeIn}
                exiting={fadeOut}
                style={[styles.question, rowDivider(i === state.data.length - 1, colors.hairline)]}
                testID={`account-question-${id}`}
              >
                <View style={styles.head} accessible accessibilityLabel={`New account found: ${account.label}. ${QUESTION}`}>
                  <IconCircle icon={CardIcon} />
                  <View style={styles.labels}>
                    <AppText variant="body" style={{ color: colors.text }}>{account.label}</AppText>
                    <AppText variant="label" style={{ color: colors.textMuted }}>{QUESTION}</AppText>
                  </View>
                </View>
                <View style={[styles.actions, { paddingLeft: size.iconButtonInRow + ROW_GAP }]}>
                  <PrimaryPill
                    label="Track"
                    compact
                    style={styles.grow}
                    disabled={busy}
                    onPress={() => void answer(account, 'tracked')}
                    accessibilityLabel={`Track ${account.label}`}
                    testID={`question-track-${id}`}
                  />
                  <SecondaryPill
                    label="Ignore"
                    surface="card"
                    style={styles.grow}
                    disabled={busy}
                    onPress={() => void answer(account, 'ignored')}
                    accessibilityLabel={`Ignore ${account.label}`}
                    testID={`question-ignore-${id}`}
                  />
                </View>
              </Animated.View>
            );
          })
        )}
        {questions.answerState.status === 'error' ? (
          <AppText variant="label" style={[styles.error, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {"Couldn't save your answer. Try again."}
          </AppText>
        ) : null}
      </Section>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  question: { gap: 10, paddingVertical: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: ROW_GAP },
  labels: { flex: 1, minWidth: 0 },
  // Track and Ignore share the row in equal halves at the same 44 height.
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  error: { paddingVertical: 12 },
});

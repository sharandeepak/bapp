// Onboarding You're set, design `onb-9` (SPEC.md F1): what is on and off, with Fix popping back
// to that step, the Quick add hint, and "Go to Home", which saves wallets and UPI apps, runs the
// first cycle and fires the success haptic.
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { PlusIcon } from '@/components/icons';
import { ErrorState, LoadingState } from '@/components/states';
import { UpiAppLogo } from '@/components/upi-app';
import { useHaptics } from '@/hooks/use-haptics';
import { useFinishOnboarding, useOnboardingNav, useSetupSummary } from '@/hooks/use-onboarding';
import type { SetupRow } from '@/hooks/use-payment-detection';
import { fontFamily, useTheme } from '@/theme';

import { BellIcon, LayersIcon, MailIcon, MessageIcon } from '../settings/icons';
import { OnboardingFrame } from './frame';
import { Card, IconCircle, Pill, rowDivider, stepHref } from './parts';

/** App rows show the app's logo; the bell is only a fallback for an app row with no app id. */
const ROW_ICONS: Record<SetupRow['kind'], typeof BellIcon> = { notifications: BellIcon, app: BellIcon, sms: MessageIcon, email: MailIcon, card: LayersIcon };

export function OnboardingDone() {
  const { colors, size } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('done');
  const summary = useSetupSummary();
  const done = useFinishOnboarding();

  const running = done.state.status === 'running';
  const failure = done.state.status === 'error' ? done.state.error.message : done.problem;

  const fix = (row: SetupRow) => {
    if (!row.fix) return;
    void haptics.selection();
    router.dismissTo(stepHref(row.fix));
  };

  return (
    <OnboardingFrame
      step="done"
      title="You're set"
      subtitle="bapp adds your UPI payments from now on. Change any of this in Settings."
      cta={running ? 'Setting up…' : done.state.status === 'error' ? 'Try again' : nav.cta}
      onNext={() => void done.finish()}
      ctaDisabled={running}
      footerNote={
        failure ? (
          <AppText variant="label" style={[styles.center, { color: colors.dangerInk }]} accessibilityLiveRegion="polite" testID="onboarding-error">
            {`Couldn't finish setup. ${failure}`}
          </AppText>
        ) : null
      }
      testID="onboarding-done-screen"
    >
      {summary.state.status === 'loading' ? (
        <LoadingState rows={4} />
      ) : summary.state.status === 'error' ? (
        <ErrorState title="Couldn't check your setup" line="You can still go to Home and check it in Settings." onRetry={summary.retry} testID="setup-summary-error" />
      ) : (
        <Card row testID="setup-summary">
          {summary.state.data.map((row, i, rows) => (
            <View key={row.id} style={[styles.row, { minHeight: size.minTouch }, rowDivider(i === rows.length - 1, colors.hairline)]} testID={`setup-${row.id}`}>
              {row.app ? <UpiAppLogo app={{ id: row.app, name: row.label, short: row.short ?? '' }} size={40} /> : <IconCircle icon={ROW_ICONS[row.kind]} />}
              <AppText variant="body" style={[styles.grow, { color: colors.text }]}>{row.label}</AppText>
              <Pill pill={row.pill} />
              {row.fix ? (
                <View style={{ minWidth: size.minTouch }}>
                  <TextLink label="Fix" onPress={() => fix(row)} testID={`setup-${row.id}-fix`} />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      )}
      <Card notch>
        <View style={styles.hint}>
          <View style={[styles.plus, { width: size.iconButton, height: size.iconButton, backgroundColor: colors.cardAlt }]}>
            <PlusIcon color={colors.text} size={22} />
          </View>
          <View style={styles.grow}>
            <AppText variant="cardTitle" style={{ fontFamily: fontFamily.medium, color: colors.text }}>Missed a payment?</AppText>
            <AppText variant="label" style={{ color: colors.textMuted }}>Add it in 3 taps from the Quick add tile, or long-press the bapp icon.</AppText>
          </View>
        </View>
      </Card>
    </OnboardingFrame>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  hint: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  plus: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
});

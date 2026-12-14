// Onboarding step 6, design `onb-6`: one row per UPI app picked in step 3 (SPEC.md F1 step 6).
// "Open settings" opens that app's Android notification page; on return the "Are <app>
// notifications on now?" sheet springs up and the answer saves at once.
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { InfoIcon } from '@/components/icons';
import { ErrorState, LoadingState } from '@/components/states';
import { UpiAppLogo } from '@/components/upi-app';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingNav, useUpiNotificationsStep } from '@/hooks/use-onboarding';
import type { AppRowView } from '@/hooks/use-payment-detection';
import { useTheme } from '@/theme';

import { AppNotifSheet } from '../payment-detection/app-notif-sheet';
import { BellIcon } from '../settings/icons';
import { OnboardingFrame } from './frame';
import { Card, goToStep, InkButton, MutedLine, Pill, rowDivider, useCrossfadeIn } from './parts';

export function OnboardingUpiNotifications() {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const nav = useOnboardingNav('upi-notifications');
  const { state, retry, check } = useUpiNotificationsStep();

  const next = () => {
    void haptics.impact('light');
    goToStep(nav.next);
  };
  const rows = state.status === 'ready' ? state.data : [];
  const asking = rows.find((r) => r.id === check.asking) ?? null;

  return (
    <OnboardingFrame
      step="upi-notifications"
      title="Check your UPI apps"
      subtitle="Step 2 of 5. If an app's notifications are off, bapp can't see its payments."
      cta={nav.cta}
      onNext={next}
      secondary={{
        label: 'Not now',
        onPress: () => {
          void haptics.selection();
          goToStep(nav.next);
        },
        testID: 'upi-notifications-not-now',
      }}
      testID="onboarding-upi-notifications-screen"
      overlay={
        <AppNotifSheet
          app={asking}
          onYes={() => void check.answer('on')}
          onNotYet={() => void check.answer('off')}
          onAgain={() => void check.again()}
          onDismiss={check.dismiss}
          error={check.saveState.status === 'error' ? check.saveState.error.message : null}
        />
      }
    >
      {state.status === 'loading' ? (
        <LoadingState rows={3} />
      ) : state.status === 'error' ? (
        <ErrorState title="Couldn't check your UPI apps" line={state.error.message} onRetry={retry} />
      ) : rows.length === 0 ? (
        <Card>
          <AppText variant="body" style={{ color: colors.textMuted }} testID="upi-notifications-empty">
            No UPI apps picked. Go back to pick the apps you pay with, or skip this step.
          </AppText>
        </Card>
      ) : (
        <Card row>
          {rows.map((row, i) => (
            <AppRow key={row.id} row={row} last={i === rows.length - 1} onOpen={() => void check.open(row.id)} />
          ))}
        </Card>
      )}
      <View style={styles.notes}>
        <MutedLine icon={InfoIcon} text="Android doesn't let one app check another's settings, so tell bapp after each. It marks an app Working once it sees a payment from it." />
        <MutedLine icon={BellIcon} text="Inside each app, keep payment notifications on too." />
      </View>
    </OnboardingFrame>
  );
}

function AppRow({ row, last, onOpen }: { row: AppRowView; last: boolean; onOpen: () => void }) {
  const { colors } = useTheme();
  const fadeIn = useCrossfadeIn();
  return (
    <View style={[styles.row, rowDivider(last, colors.hairline)]} testID={`upi-notif-${row.id}`}>
      <UpiAppLogo app={row} size={44} />
      <View style={styles.labels}>
        <AppText variant="body" style={{ color: colors.text }}>{row.name}</AppText>
        {/* The pill crossfades when the answer changes (design: row status crossfades). */}
        <Animated.View key={row.pill.text} entering={fadeIn}>
          <Pill pill={row.pill} testID={`upi-notif-${row.id}-pill`} />
        </Animated.View>
      </View>
      {row.action === 'Open settings' ? (
        <InkButton label="Open settings" compact onPress={onOpen} accessibilityLabel={`Open ${row.name} notification settings`} testID={`upi-notif-${row.id}-open`} />
      ) : row.action === 'Open' ? (
        <SecondaryPill label="Open" onPress={onOpen} surface="card" accessibilityLabel={`Open ${row.name} notification settings`} testID={`upi-notif-${row.id}-open`} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  labels: { flex: 1, minWidth: 0, gap: 2, alignItems: 'flex-start' },
  notes: { gap: 10 },
});

// Settings > Payment detection (SPEC.md section 8, design `detect`): each source's state, when it
// last saw a payment, each UPI app's notifications, and a warning when Android may have paused
// bapp's notification reader.
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { SecondaryPill, TextLink } from '@/components/button';
import { ErrorState, LoadingState } from '@/components/states';
import { Toggle } from '@/components/toggle';
import { UpiAppLogo } from '@/components/upi-app';
import { type AppRowView, usePaymentDetection } from '@/hooks/use-payment-detection';
import { useNotificationSamples } from '@/hooks/use-notification-samples';
import { useSmsSetting } from '@/hooks/use-settings';
import { useTheme } from '@/theme';

import { Pill, rowDivider, useCrossfadeIn, WarningNote } from '../onboarding/parts';
import { useContentColumn } from '../settings/column';
import { BellIcon, DownloadIcon, LayersIcon, MessageIcon } from '../settings/icons';
import { Row, Section, SubScreenHeader } from '../settings/rows';
import { AppNotifSheet } from './app-notif-sheet';

export function PaymentDetection() {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  const detection = usePaymentDetection();
  const sms = useSmsSetting();
  const { state, check } = detection;

  const apps = state.status === 'ready' ? state.data.apps : [];
  const asking = apps.find((a) => a.id === check.asking) ?? null;
  const muted = colors.textMuted;

  const smsStatus =
    sms.state.status === 'ready'
      ? { text: sms.state.view.status, color: sms.state.view.tone === 'success' ? colors.successInk : sms.state.view.tone === 'warning' ? colors.warningInk : muted }
      : sms.state.status === 'error'
        ? { text: "Couldn't check permission", color: colors.dangerInk }
        : { text: 'Checking…', color: muted };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="payment-detection-screen">
      <SubScreenHeader title="Payment detection" />
      <ScrollView contentContainerStyle={[column, { paddingTop: spacing.gutter, paddingBottom: spacing.gutter + insets.bottom, gap: spacing.sectionGap }]}>
        {state.status === 'loading' ? (
          <LoadingState rows={4} />
        ) : state.status === 'error' ? (
          <ErrorState title="Couldn't check payment detection" line={state.error.message} onRetry={detection.retry} testID="payment-detection-error" />
        ) : (
          <>
            {state.data.warning ? (
              <WarningNote text={state.data.warning.text} testID="detection-warning">
                <SecondaryPill label="Check battery settings" onPress={detection.openBattery} testID="battery-settings" />
              </WarningNote>
            ) : null}
            {detection.openerState.status === 'error' ? (
              <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
                {"Couldn't open Android settings. Open them yourself from the Settings app."}
              </AppText>
            ) : null}

            <Section title="Sources">
              <Row
                icon={BellIcon}
                label="UPI app notifications"
                status={{ text: state.data.notifications.line, color: muted }}
                accessory={state.data.notifications.pill ? <Pill pill={state.data.notifications.pill} /> : null}
                onPress={state.data.notifications.action ? detection.openAccess : undefined}
                accessibilityLabel={`UPI app notifications, ${state.data.notifications.pill?.text ?? ''}, ${state.data.notifications.line}`}
                testID="detection-notifications-row"
              />
              <Row
                icon={MessageIcon}
                label="Bank SMS"
                status={smsStatus}
                control={
                  sms.state.status === 'error' ? (
                    <TextLink label="Try again" onPress={sms.retry} testID="detection-sms-retry" />
                  ) : (
                    <Toggle
                      value={sms.state.status === 'ready' && sms.state.view.on}
                      onValueChange={(on) => void sms.setOn(on)}
                      disabled={sms.state.status !== 'ready' || sms.state.view.disabled}
                      accessibilityLabel="Read bank SMS"
                      testID="detection-sms-toggle"
                    />
                  )
                }
              />
              <Row
                icon={LayersIcon}
                label="Wallet card"
                status={{ text: state.data.card.line, color: muted }}
                accessory={state.data.card.pill ? <Pill pill={state.data.card.pill} /> : null}
                onPress={state.data.card.action ? detection.openOverlay : undefined}
                accessibilityLabel={`Wallet card, ${state.data.card.pill?.text ?? ''}, ${state.data.card.line}`}
                divider={false}
                testID="detection-card-row"
              />
            </Section>

            <Section title="UPI apps">
              {apps.length === 0 ? (
                <AppText variant="body" style={[styles.empty, { color: muted }]} testID="detection-apps-empty">
                  No UPI apps picked. Pick them in Settings, UPI apps.
                </AppText>
              ) : (
                apps.map((app, i) => <AppRow key={app.id} app={app} last={i === apps.length - 1} onOpen={() => void check.open(app.id)} />)
              )}
            </Section>

            {state.data.notifications.pill !== null ? <SamplesSection /> : null}
          </>
        )}
      </ScrollView>
      <AppNotifSheet
        app={asking}
        onYes={() => void check.answer('on')}
        onNotYet={() => void check.answer('off')}
        onAgain={() => void check.again()}
        onDismiss={check.dismiss}
        error={check.saveState.status === 'error' ? check.saveState.error.message : null}
      />
    </View>
  );
}

/**
 * "Save notification samples" (story 28): keeps the last 20 UPI notifications with digits masked,
 * so the parser can be tuned to real wording. Turning it off clears them. Share sends them as a file.
 */
function SamplesSection() {
  const { colors } = useTheme();
  const samples = useNotificationSamples();
  const muted = colors.textMuted;
  const count = samples.samples.status === 'ready' ? samples.samples.data.length : 0;
  const on = samples.enabled.status === 'ready' && samples.enabled.value;
  const failure =
    samples.toggleState.status === 'error' ? samples.toggleState.error.message : samples.shareState.status === 'error' ? "Couldn't share the samples. Try again." : null;

  return (
    <Section title="Parser samples">
      <Row
        icon={BellIcon}
        label="Save notification samples"
        status={{ text: on ? `${count} of 20 saved, digits hidden` : 'Off', color: muted }}
        control={
          <Toggle
            value={on}
            onValueChange={(next) => void samples.setEnabled(next)}
            disabled={samples.enabled.status !== 'ready' || samples.toggleState.status === 'running'}
            accessibilityLabel="Save notification samples"
            testID="samples-toggle"
          />
        }
        divider={on}
      />
      {on ? (
        <Row
          icon={DownloadIcon}
          label={samples.shareState.status === 'running' ? 'Sharing…' : 'Share samples'}
          value={count === 0 ? 'None yet' : undefined}
          onPress={count > 0 && samples.shareState.status !== 'running' ? () => void samples.share() : undefined}
          divider={false}
          testID="samples-share-row"
        />
      ) : null}
      {failure ? (
        <AppText variant="label" style={[styles.empty, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
          {failure}
        </AppText>
      ) : null}
    </Section>
  );
}

function AppRow({ app, last, onOpen }: { app: AppRowView; last: boolean; onOpen: () => void }) {
  const { colors } = useTheme();
  const fadeIn = useCrossfadeIn();
  return (
    <View style={[styles.row, rowDivider(last, colors.hairline)]} testID={`detection-app-${app.id}`}>
      <UpiAppLogo app={app} size={40} />
      <View style={styles.labels}>
        <AppText variant="body" style={{ color: colors.text }}>{app.name}</AppText>
        {/* The status crossfades after an answer in the "Is it on?" sheet (design `onb-6-sheet`). */}
        <Animated.View key={app.line} entering={fadeIn}>
          <AppText variant="label" style={{ color: app.lineTone === 'warning' ? colors.warningInk : colors.textMuted }}>{app.line}</AppText>
        </Animated.View>
      </View>
      {app.state === 'working' ? <Pill pill={app.pill} /> : null}
      {app.action ? <SecondaryPill label={app.action} surface="card" onPress={onOpen} accessibilityLabel={`Open ${app.name} notification settings`} testID={`detection-app-${app.id}-open`} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  labels: { flex: 1, minWidth: 0 },
  empty: { paddingVertical: 12 },
});

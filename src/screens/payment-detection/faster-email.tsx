// Ticket 17, the optional "Faster email detection" step (.scratch/bank-email/spec.md, onboarding and
// Settings; SPEC.md section 5, bank email). Shown while a mailbox is connected, on the Android build.
// A toggle, "Turn on Notification access" while it is needed, and how to let the Gmail app notify for
// bank emails, which land in the Updates tab. Settings > Payment detection shows it as a section;
// onboarding's Connect Gmail step shows the same rows in a row card once a mailbox is connected.
// While it loads it draws nothing (the screen above has its own loading state); an error shows a
// row with Try again.
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { SecondaryPill, TextLink } from '@/components/button';
import { Toggle } from '@/components/toggle';
import { type FasterEmailView, useFasterEmail } from '@/hooks/use-faster-email';
import { fontFamily, useTheme } from '@/theme';

import { Card, rowDivider, useCrossfadeIn } from '@/components/card-parts';
import { MailIcon } from '../settings/icons';
import { Row, Section } from '../settings/rows';

const TITLE = 'Let Gmail notify you for bank emails';
const STEPS = [
  '1. In the Gmail app, open Settings and tap your account.',
  '2. Set Notifications to All.',
  '3. Tap Manage labels, then Updates, and turn on Label notifications.',
] as const;
const NOTE = "Bank alerts land in Updates, which Gmail keeps quiet by default. bapp reads only the sender's name, never the email.";

type FasterEmail = ReturnType<typeof useFasterEmail>;

function FasterEmailRows({ faster, view }: { faster: FasterEmail; view: FasterEmailView }) {
  const { colors } = useTheme();
  const fadeIn = useCrossfadeIn();
  const muted = colors.textMuted;
  const busy = faster.toggleState.status === 'running';
  // The open failure goes with its pill: once access is on (granted by hand), it no longer applies.
  const failure =
    faster.toggleState.status === 'error'
      ? "Couldn't save. Try again."
      : faster.openState.status === 'error' && view.needsAccess
        ? "Couldn't open Android settings. Open Notification access yourself from the Settings app."
        : null;

  return (
    <>
      {/* The toggle row, its access pill and any failure share one group above the divider. */}
      <View style={[styles.group, rowDivider(false, colors.hairline)]}>
        <Row
          icon={MailIcon}
          label="Faster email detection"
          status={{ text: view.status, color: view.needsAccess ? colors.warningInk : muted }}
          control={<Toggle value={view.on} onValueChange={faster.setOn} disabled={busy} accessibilityLabel="Faster email detection" testID="faster-email-toggle" />}
          divider={false}
          testID="faster-email-row"
        />
        {view.needsAccess ? (
          <Animated.View entering={fadeIn}>
            <SecondaryPill label="Turn on Notification access" surface="card" onPress={faster.openAccess} testID="faster-email-access" />
          </Animated.View>
        ) : null}
        {failure ? (
          <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite" testID="faster-email-error">
            {failure}
          </AppText>
        ) : null}
      </View>
      {/* One screen-reader stop that reads the same words as the screen. */}
      <View style={styles.steps} accessible accessibilityLabel={[TITLE, ...STEPS, NOTE].join(' ')} testID="faster-email-steps">
        <AppText variant="label" style={{ fontFamily: fontFamily.medium, color: colors.text }}>
          {TITLE}
        </AppText>
        {STEPS.map((step) => (
          <AppText key={step} variant="label" style={{ color: muted }}>
            {step}
          </AppText>
        ))}
        <AppText variant="label" style={{ color: muted }}>
          {NOTE}
        </AppText>
      </View>
    </>
  );
}

/** The row shown when the step could not be read, with Try again. */
function FasterEmailError({ faster, message }: { faster: FasterEmail; message: string }) {
  const { colors } = useTheme();
  return (
    <Row
      icon={MailIcon}
      label="Couldn't check faster email detection"
      status={{ text: message, color: colors.dangerInk }}
      control={<TextLink label="Try again" onPress={faster.retry} accessibilityLabel="Check faster email detection again" testID="faster-email-retry" />}
      divider={false}
      testID="faster-email-load-error"
    />
  );
}

/** Settings > Payment detection. Renders nothing until a mailbox is connected. */
export function FasterEmailSection() {
  return <FasterEmailSlot render={(rows) => <Section title="Faster email detection" testID="faster-email-section">{rows}</Section>} />;
}

/** Onboarding's Connect Gmail step. Render it only once a mailbox is connected. */
export function FasterEmailCard() {
  return <FasterEmailSlot render={(rows) => <Card row testID="faster-email-card">{rows}</Card>} />;
}

/**
 * Wraps the rows only when they show, so an empty section or card never draws. It arrives after
 * the rest of the screen, so it crossfades in rather than popping.
 */
function FasterEmailSlot({ render }: { render: (rows: ReactNode) => ReactNode }) {
  const faster = useFasterEmail();
  const fadeIn = useCrossfadeIn();
  const { state } = faster;
  if (state.status === 'loading') return null;
  if (state.status === 'ready' && !state.data.show) return null;
  return (
    <Animated.View entering={fadeIn}>
      {render(state.status === 'error' ? <FasterEmailError faster={faster} message={state.error.message} /> : <FasterEmailRows faster={faster} view={state.data} />)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  group: { paddingBottom: 12, gap: 4 },
  steps: { paddingVertical: 12, gap: 4 },
});

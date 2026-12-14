// Settings > Payment detection, unreadable bank emails (SPEC.md section 8; stories 58 and 59):
// "3 bank emails couldn't be read" with Share sample, shown only when the count is above zero.
// Share sample sends the masked sample only when tapped. Kept in its own file so the Bank email
// source rows (ticket 08) can land on the same screen without touching it.
import { StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { useUnreadableEmails } from '@/hooks/use-unreadable-emails';
import { useTheme } from '@/theme';

import { useCrossfadeIn } from '../onboarding/parts';
import { DownloadIcon, MessageIcon } from '../settings/icons';
import { Row, Section } from '../settings/rows';

export function UnreadableEmailsSection() {
  const { colors } = useTheme();
  const unreadable = useUnreadableEmails();
  const { state } = unreadable;
  const fadeIn = useCrossfadeIn();
  const sharing = unreadable.shareState.status === 'running';
  const hint = 'The sample hides every digit';

  // Loading: the screen above already shows its own loading rows. Nothing unreadable: no section.
  if (state.status === 'loading' || (state.status === 'ready' && state.data === null)) return null;

  // The section arrives after the rest of the screen, so it crossfades in rather than popping.
  return (
    <Animated.View entering={fadeIn}>
      <Section title="Bank email">
        {state.status === 'error' ? (
          <Row
            icon={MessageIcon}
            label="Couldn't check unreadable bank emails"
            status={{ text: state.error.message, color: colors.dangerInk }}
            control={<TextLink label="Try again" onPress={unreadable.retry} testID="unreadable-emails-retry" />}
            divider={false}
          />
        ) : state.data ? (
          <>
            <Row
              icon={MessageIcon}
              label={state.data.line}
              status={{ text: hint, color: colors.textMuted }}
              // A row without a control reads only its label by default; include the second line.
              accessibilityLabel={`${state.data.line}. ${hint}`}
              testID="unreadable-emails-row"
            />
            <Row
              icon={DownloadIcon}
              label={sharing ? 'Sharing…' : 'Share sample'}
              onPress={sharing ? undefined : () => void unreadable.share()}
              // While sharing, the row reads its visible "Sharing…" label.
              accessibilityLabel={sharing ? undefined : 'Share sample, digits hidden'}
              divider={false}
              testID="unreadable-share-row"
            />
            {unreadable.shareState.status === 'error' ? (
              <AppText variant="label" style={[styles.failure, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
                {"Couldn't share the sample. Try again."}
              </AppText>
            ) : null}
          </>
        ) : null}
      </Section>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  failure: { paddingVertical: 12 },
});

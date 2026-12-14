// Settings > Payment detection, unreadable bank emails (SPEC.md section 8; stories 58 and 59):
// "3 bank emails couldn't be read" with Share sample, shown only when the count is above zero.
// Share sample sends the masked sample only when tapped.
import { StyleSheet } from 'react-native';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { useUnreadableEmails } from '@/hooks/use-unreadable-emails';
import { useTheme } from '@/theme';

import { DownloadIcon, MessageIcon } from '../settings/icons';
import { Row, Section } from '../settings/rows';

export function UnreadableEmailsSection() {
  const { colors } = useTheme();
  const unreadable = useUnreadableEmails();
  const { state } = unreadable;

  // Loading: the screen above already shows its own loading rows. Nothing unreadable: no section.
  if (state.status === 'loading' || (state.status === 'ready' && state.data === null)) return null;

  return (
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
            status={{ text: 'The sample hides every digit', color: colors.textMuted }}
            testID="unreadable-emails-row"
          />
          <Row
            icon={DownloadIcon}
            label={unreadable.shareState.status === 'running' ? 'Sharing…' : 'Share sample'}
            onPress={unreadable.shareState.status === 'running' ? undefined : () => void unreadable.share()}
            accessibilityLabel="Share sample, digits hidden"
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
  );
}

const styles = StyleSheet.create({
  failure: { paddingVertical: 12 },
});

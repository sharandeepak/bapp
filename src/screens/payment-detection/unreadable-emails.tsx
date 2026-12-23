// Settings > Payment detection, the "Bank email" section (SPEC.md section 8; stories 58 and 59;
// ticket 19): "3 bank emails couldn't be read" with Share sample, and one "Found alerts from UCO
// Bank. Not supported yet" row per bank bapp cannot read, or "Found alerts from Axis Bank at an
// address bapp doesn't read yet" for a beta bank, each with its own Share sample. Shown only when
// there is something to say. Share sample sends a masked sample only when tapped. Kept in its
// own file so the Bank email source rows (ticket 08) can land on the same screen without touching it.
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { TextLink } from '@/components/button';
import { useUnreadableEmails } from '@/hooks/use-unreadable-emails';
import { useUnsupportedBanks } from '@/hooks/use-unsupported-banks';
import { useTheme } from '@/theme';

import { rowDivider, useCrossfadeIn } from '@/components/card-parts';
import { DownloadIcon, MailIcon, MessageIcon } from '../settings/icons';
import { Row, Section } from '../settings/rows';

const HINT = 'The sample hides every digit';
/** The gap between a row's icon and its text. */
const ROW_GAP = 12;
/** A text link's own side padding: the link starts this far left so its text lines up with the label. */
const LINK_INSET = 8;

export function UnreadableEmailsSection() {
  const { colors, size } = useTheme();
  const unreadable = useUnreadableEmails();
  const unsupported = useUnsupportedBanks();
  const fadeIn = useCrossfadeIn();
  const sharing = unreadable.shareState.status === 'running';
  const unreadableShareFailed = unreadable.shareState.status === 'error';

  const unreadableShown = unreadable.state.status === 'error' || (unreadable.state.status === 'ready' && unreadable.state.data !== null);
  const banks = unsupported.state.status === 'ready' ? unsupported.state.data : [];
  const unsupportedShown = unsupported.state.status === 'error' || banks.length > 0;
  // Loading: the screen above already shows its own loading rows. Nothing to say: no section.
  if (!unreadableShown && !unsupportedShown) return null;

  // The section arrives after the rest of the screen, so it crossfades in rather than popping.
  return (
    <Animated.View entering={fadeIn}>
      <Section title="Bank email">
        {unreadable.state.status === 'error' ? (
          <Row
            icon={MessageIcon}
            label="Couldn't check unreadable bank emails"
            status={{ text: unreadable.state.error.message, color: colors.dangerInk }}
            control={<TextLink label="Try again" onPress={unreadable.retry} testID="unreadable-emails-retry" />}
            divider={unsupportedShown}
          />
        ) : unreadable.state.status === 'ready' && unreadable.state.data ? (
          <>
            <Row
              icon={MessageIcon}
              label={unreadable.state.data.line}
              status={{ text: HINT, color: colors.textMuted }}
              // A row without a control reads only its label by default; include the second line.
              accessibilityLabel={`${unreadable.state.data.line}. ${HINT}`}
              testID="unreadable-emails-row"
            />
            <Row
              icon={DownloadIcon}
              label={sharing ? 'Sharing…' : 'Share sample'}
              onPress={sharing ? undefined : () => void unreadable.share()}
              // While sharing, the row reads its visible "Sharing…" label.
              accessibilityLabel={sharing ? undefined : 'Share sample, digits hidden'}
              // The divider goes under the failure line when it shows, so the line stays with this row.
              divider={unsupportedShown && !unreadableShareFailed}
              testID="unreadable-share-row"
            />
            {unreadableShareFailed ? <ShareFailure text="Couldn't share the sample. Try again." divider={unsupportedShown} /> : null}
          </>
        ) : null}

        {unsupported.state.status === 'error' ? (
          <Row
            icon={MailIcon}
            label="Couldn't check unsupported banks"
            status={{ text: unsupported.state.error.message, color: colors.dangerInk }}
            control={<TextLink label="Try again" onPress={unsupported.retry} testID="unsupported-banks-retry" />}
            divider={false}
          />
        ) : null}
        {banks.map((bank, i) => {
          const mine = unsupported.sharingKey === bank.key;
          const busy = mine && unsupported.shareState.status === 'running';
          const failed = mine && unsupported.shareState.status === 'error';
          const last = i === banks.length - 1;
          const detail = `${bank.detail}. ${HINT}`;
          return (
            <Animated.View key={bank.key} entering={fadeIn}>
              <Row
                icon={MailIcon}
                label={bank.line}
                status={{ text: detail, color: colors.textMuted }}
                // A row without a control reads only its label by default; include the second line.
                accessibilityLabel={`${bank.line}. ${detail}`}
                divider={false}
                testID={`unsupported-bank-${bank.key}`}
              />
              {/* Under the text, so the link never squeezes the line on a narrow phone or at large text. */}
              <View style={[styles.links, rowDivider(last || failed, colors.hairline), { paddingLeft: size.iconButtonInRow + ROW_GAP - LINK_INSET }]}>
                <TextLink
                  label={busy ? 'Sharing…' : 'Share sample'}
                  onPress={() => void unsupported.share(bank.key)}
                  disabled={unsupported.shareState.status === 'running'}
                  accessibilityLabel={busy ? undefined : `Share a sample from ${bank.name}, digits hidden`}
                  testID={`unsupported-share-${bank.key}`}
                />
              </View>
              {failed && unsupported.shareState.status === 'error' ? (
                <ShareFailure text={`Couldn't share the sample. ${unsupported.shareState.error.message}`} divider={!last} />
              ) : null}
            </Animated.View>
          );
        })}
      </Section>
    </Animated.View>
  );
}

/** The red line under a Share sample that failed. Draws the row divider itself when rows follow. */
function ShareFailure({ text, divider }: { text: string; divider: boolean }) {
  const { colors } = useTheme();
  return (
    <AppText
      variant="label"
      style={[styles.failure, { color: colors.dangerInk, borderBottomColor: colors.hairline, borderBottomWidth: divider ? StyleSheet.hairlineWidth * 2 : 0 }]}
      accessibilityLiveRegion="polite"
    >
      {text}
    </AppText>
  );
}

const styles = StyleSheet.create({
  failure: { paddingVertical: 12 },
  links: { flexDirection: 'row', marginTop: -8 },
});

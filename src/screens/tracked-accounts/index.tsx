// "Pick the accounts to track" (SPEC.md section 5, tracked accounts; .scratch/bank-email/spec.md
// stories 14, 15 and 24): the accounts found this month in bank SMS and connected mailboxes, each
// with a switch. Ticked accounts count; the rest are ignored. Every account counts until you save.
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { Toggle } from '@/components/toggle';
import { useHaptics } from '@/hooks/use-haptics';
import { usePickAccounts } from '@/hooks/use-tracked-accounts';
import { space, useScrollColumn, useTheme } from '@/theme';

import { CardIcon } from '../settings/icons';
import { Row, Section, SubScreenHeader } from '../settings/rows';

export function PickAccounts() {
  const { colors, spacing } = useTheme();
  const column = useScrollColumn();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const pick = usePickAccounts();
  const { state } = pick;

  const showFooter = state.status === 'ready' && state.data.length > 0;

  // SPEC.md section 9 haptics: a primary button is impact light, a database error is error.
  const onSave = async () => {
    haptics.impact('light');
    if ((await pick.save()) === undefined) {
      haptics.notify('error');
      return;
    }
    router.back();
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="pick-accounts-screen">
      <SubScreenHeader title="Pick accounts" />
      {/* The footer carries the bottom inset while it shows, so the list ends at the screen edge. */}
      <ScrollView contentContainerStyle={[column, { gap: spacing.sectionGap }, showFooter ? { paddingBottom: spacing.screenEdge } : null]}>
        <AppText variant="cardTitle" accessibilityRole="header" style={{ color: colors.text }}>
          Pick the accounts to track
        </AppText>
        <AppText variant="body" style={{ color: colors.textMuted }}>
          Debits from ticked accounts count. Others, such as a parent&apos;s or a business account, are ignored. You can change this later in Payment detection.
        </AppText>
        {state.status === 'loading' ? (
          <LoadingState rows={3} />
        ) : state.status === 'error' ? (
          <ErrorState title="Couldn't find your accounts" line={state.error.message} onRetry={pick.retry} testID="pick-accounts-error" />
        ) : state.data.length === 0 ? (
          <EmptyState title="No accounts found yet" line="bapp lists an account once a bank SMS or email from it arrives this month." neutralIcon testID="pick-accounts-empty" />
        ) : (
          <Section title="Accounts found this month">
            {state.data.map((account, i) => (
              <Row
                key={`${account.bankId}:${account.last4}`}
                icon={CardIcon}
                label={account.label}
                control={
                  <Toggle
                    value={pick.isTicked(account)}
                    onValueChange={(on) => pick.setTicked(account, on)}
                    accessibilityLabel={`Track ${account.label}`}
                    testID={`pick-account-${account.bankId}-${account.last4}`}
                  />
                }
                divider={i < state.data.length - 1}
              />
            ))}
          </Section>
        )}
      </ScrollView>
      {showFooter ? (
        <View style={[column, styles.footer, { paddingTop: spacing.cardGap, paddingBottom: insets.bottom + space(4) }]}>
          {pick.noneTicked ? (
            <AppText variant="label" style={{ color: colors.textMuted }} accessibilityLiveRegion="polite">
              Tick at least one account.
            </AppText>
          ) : null}
          {pick.saveState.status === 'error' ? (
            <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
              {"Couldn't save. Try again."}
            </AppText>
          ) : null}
          <PrimaryPill
            label={pick.saveState.status === 'running' ? 'Saving…' : 'Track ticked accounts'}
            onPress={() => void onSave()}
            disabled={pick.noneTicked || pick.saveState.status === 'running'}
            testID="pick-accounts-save"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  footer: { gap: 8 },
});

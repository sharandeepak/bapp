// Settings > Reminder health (SPEC.md section 15): what Android must allow for a reminder to come
// on time, each with its state and a button that opens the right place.
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { SecondaryPill } from '@/components/button';
import { ClockIcon, type IconProps, ShieldIcon } from '@/components/icons';
import { ErrorState, LoadingState } from '@/components/states';
import { healthRows } from '@/hooks/subscription-view';
import { useHaptics } from '@/hooks/use-haptics';
import { useSubscriptionSettings } from '@/hooks/use-subscriptions';
import { useScrollColumn, useTheme } from '@/theme';

import { BellIcon } from './icons';
import { Row, Section, SubScreenHeader } from './rows';

const ICONS: Record<ReturnType<typeof healthRows>[number]['kind'], (props: IconProps) => ReactNode> = { notifications: BellIcon, alarms: ClockIcon, battery: ShieldIcon };

export function ReminderSettings() {
  const { colors, spacing } = useTheme();
  const column = useScrollColumn();
  const haptics = useHaptics();
  const { state, retry, fix, fixState } = useSubscriptionSettings();
  const rows = state.status === 'ready' ? healthRows(state.data.health) : [];

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="reminder-health-screen">
      <SubScreenHeader title="Reminder health" />
      <ScrollView contentContainerStyle={[column, { gap: spacing.sectionGap }]}>
        <AppText variant="body" style={{ color: colors.textDetail }}>
          Android can hold back a reminder when one of these is off.
        </AppText>
        {state.status === 'loading' ? <LoadingState rows={3} /> : null}
        {state.status === 'error' ? <ErrorState title="Couldn't check your reminders" line={state.error.message} onRetry={retry} /> : null}
        {state.status === 'ready' ? (
          <Section title="Needed for reminders">
            {rows.map((row, i) => (
              <Row
                key={row.kind}
                icon={ICONS[row.kind]}
                label={row.label}
                status={{ text: row.text, color: row.tone === 'ok' ? colors.successInk : row.tone === 'off' ? colors.warningInk : colors.textDetail }}
                control={
                  row.action ? (
                    <SecondaryPill
                      label={row.action}
                      surface="card"
                      accessibilityLabel={`${row.action} ${row.label}`}
                      disabled={fixState.status === 'running'}
                      onPress={() => {
                        haptics.impact('light');
                        void fix(row.kind);
                      }}
                      testID={`health-${row.kind}`}
                    />
                  ) : undefined
                }
                divider={i < rows.length - 1}
              />
            ))}
          </Section>
        ) : null}
        {fixState.status === 'error' ? (
          <AppText variant="body" accessibilityRole="alert" style={{ color: colors.dangerInk }}>
            {fixState.error.message}
          </AppText>
        ) : null}
        <AppText variant="body" style={{ color: colors.textDetail }}>
          After you force stop bapp, open it once. Android drops every reminder at a force stop, and bapp sets them again when it opens.
        </AppText>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });

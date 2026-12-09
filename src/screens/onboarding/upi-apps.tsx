// Onboarding step 3, design `onb-3`: pick UPI apps and drag to order them. The first picked app
// is the default (SPEC.md F1 step 3).
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { InfoIcon } from '@/components/icons';
import { UpiAppRow } from '@/components/upi-app';
import { useHaptics } from '@/hooks/use-haptics';
import { useOnboardingUpiApps } from '@/hooks/use-onboarding';
import { useTheme } from '@/theme';
import { ReorderList } from '@/screens/settings/reorder-list';
import { UPI_ROW_HEIGHT } from '@/screens/settings/upi-apps';

import { OnboardingFrame } from './frame';
import { goToStep } from './parts';

export function OnboardingUpiApps() {
  const { colors, radii } = useTheme();
  const haptics = useHaptics();
  const apps = useOnboardingUpiApps();

  const next = () => {
    void haptics.impact('light');
    goToStep('how-it-works');
  };

  return (
    <OnboardingFrame step="upi-apps" title="Your UPI apps" subtitle="Pick the apps you pay with. Hold one and drag to reorder." cta="Continue" onNext={next} testID="onboarding-upi-apps-screen">
      <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card }]}>
        <ReorderList
          items={apps.rows}
          keyOf={(row) => row.id}
          rowHeight={UPI_ROW_HEIGHT}
          onDragStart={apps.dragStart}
          onMove={(id, to) => apps.move(id as (typeof apps.rows)[number]['id'], to)}
          renderItem={(row, index, guard) => (
            <UpiAppRow
              app={row}
              checked={row.picked}
              isDefault={row.isDefault}
              onToggle={guard(() => apps.toggle(row.id))}
              onDragStart={noop}
              onMove={(direction) => apps.move(row.id, index + (direction === 'up' ? -1 : 1))}
              testID={`upi-app-${row.id}`}
            />
          )}
        />
      </View>
      <View style={styles.note}>
        <InfoIcon color={colors.textMuted} size={16} />
        <AppText variant="label" style={{ color: colors.textMuted }}>First is your default</AppText>
      </View>
    </OnboardingFrame>
  );
}

const noop = () => undefined;

const styles = StyleSheet.create({
  card: { paddingLeft: 8, paddingRight: 16, paddingVertical: 4 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 4 },
});

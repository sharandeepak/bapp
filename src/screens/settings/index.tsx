// Settings, design `settings` and SPEC.md section 8, opened from Home's header: Subscriptions,
// Savings, Payments and Data. Wallets open from Home's "All wallets". The theme button sits in the header and
// opens a sheet with System, Light and Dark. A footer says the data stays on the phone. Each row reads and writes through its hook.
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { IconButton } from '@/components/button';
import { BackIcon, CheckIcon } from '@/components/icons';
import { CirclePressable, PressScale } from '@/components/press-scale';
import { Sheet } from '@/components/sheet';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { Toast, type ToastMessage } from '@/components/toast';
import { Toggle } from '@/components/toggle';
import { UpiAppLogo } from '@/components/upi-app';
import { useSavingsGoal } from '@/hooks/use-savings-goal';
import { useSetting } from '@/hooks/use-setting';
import { useExport, useSettingWriter, useSmsSetting } from '@/hooks/use-settings';
import { useSubscriptionSettings } from '@/hooks/use-subscriptions';
import { useUpiAppSummary } from '@/hooks/use-upi-apps';
import { NOTIFICATION_READING } from '@/lib/features';
import { useContentColumn, useTheme } from '@/theme';
import type { ThemePreference } from '@/types/settings';

import { AccountQuestionsSection } from './account-questions';
import { BellIcon, ContrastIcon, DownloadIcon, MessageIcon, MoonIcon, PhoneIcon, SunIcon } from './icons';
import { Row, Section } from './rows';
import { SavingsGoalSection, SavingsGoalSheet } from './savings-goal';
import { type SubscriptionSheet, SubscriptionSheets, SubscriptionsSection } from './subscriptions';

export { ArchivedWallets } from './archived-wallets';
export { ManageWallets } from './manage-wallets';
export { ReminderSettings } from './reminder-health';
export { UpiAppSettings } from './upi-apps';

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: typeof SunIcon }[] = [
  { value: 'system', label: 'System', icon: ContrastIcon },
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
];

export function Settings() {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  const theme = useSetting('theme');
  const writer = useSettingWriter();
  const exporter = useExport();
  const subscriptions = useSubscriptionSettings();
  const goal = useSavingsGoal();
  const [goalOpen, setGoalOpen] = useState(false);
  const [sheet, setSheet] = useState<SubscriptionSheet | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const scroll = useScrolled();

  const runExport = async () => {
    // `state` lags a re-render; `isRunning` stops a double tap showing "Couldn't export".
    if (exporter.isRunning()) return;
    const result = await exporter.run();
    if (result) setToast({ id: ++toastId.current, kind: 'success', text: result.shared ? 'Export ready.' : `Saved ${result.fileName}.` });
    else setToast({ id: ++toastId.current, kind: 'error', text: "Couldn't export. Try again." });
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="settings-screen">
      <StickyHeader scrolled={scroll.scrolled} style={[column, styles.header, { paddingTop: 10, paddingBottom: spacing.cardGap }]}>
        <View style={styles.headerSide}>
          <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} testID="settings-back" />
        </View>
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Settings
        </AppText>
        <View style={[styles.headerSide, styles.headerEnd]}>
          <ThemeButton theme={theme} onPick={(v) => writer.run('theme', v)} />
        </View>
      </StickyHeader>
      <ScrollView
        {...scroll.scrollProps}
        contentContainerStyle={[styles.content, column, { paddingTop: spacing.sectionGap - spacing.cardGap, paddingBottom: spacing.sectionGap + insets.bottom, gap: spacing.sectionGap }]}
      >
        <AccountQuestionsSection />

        <SubscriptionsSection state={subscriptions.state} retry={subscriptions.retry} onOpen={setSheet} />

        <SavingsGoalSection goal={goal} onOpen={() => setGoalOpen(true)} />

        <PaymentsSection />

        <Section title="Data">
          <Row icon={DownloadIcon} label={exporter.state.status === 'running' ? 'Exporting…' : 'Export'} divider={false} onPress={runExport} testID="export-row" accessibilityLabel="Export all data as JSON" />
        </Section>

        <View style={styles.footer} testID="settings-footer">
          <CheckIcon color={colors.successInk} size={16} />
          <AppText variant="label" style={{ color: colors.successInk }}>
            Your transactions stay on this phone.
          </AppText>
        </View>
        {writer.state.status === 'error' ? (
          <AppText variant="label" style={[styles.inlineError, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
            {writer.state.error.message}
          </AppText>
        ) : null}
      </ScrollView>
      <SubscriptionSheets state={subscriptions.state} sheet={sheet} onClose={() => setSheet(null)} />
      <SavingsGoalSheet goal={goal} isPresented={goalOpen} onClose={() => setGoalOpen(false)} />
      <Toast toast={toast} onHide={() => setToast(null)} testID="settings-toast" />
    </View>
  );
}

type ThemeState = ReturnType<typeof useSetting<'theme'>>;

/** 44 round button at the header's right. Shows the current choice and opens the three options. */
function ThemeButton({ theme, onPick }: { theme: ThemeState; onPick: (value: ThemePreference) => void }) {
  const { colors, size } = useTheme();
  const [open, setOpen] = useState(false);
  const failed = theme.state.status === 'error';
  const current = theme.state.status === 'ready' ? theme.state.data : 'system';
  const Icon = THEME_OPTIONS.find((o) => o.value === current)?.icon ?? ContrastIcon;
  const label = THEME_OPTIONS.find((o) => o.value === current)?.label ?? 'System';

  return (
    <>
      <CirclePressable
        accessibilityRole="button"
        accessibilityLabel={`Theme, ${label}`}
        onPress={failed ? theme.retry : () => setOpen(true)}
        testID="theme-button"
        style={[styles.themeButton, { width: size.minTouch, height: size.minTouch, backgroundColor: colors.card }]}
      >
        <Icon color={colors.text} size={size.icon} />
      </CirclePressable>
      <Sheet isPresented={open} onDismiss={() => setOpen(false)} title="Theme" testID="theme-sheet">
        <View accessibilityRole="radiogroup">
          {THEME_OPTIONS.map((option) => {
            const selected = option.value === current;
            return (
              <PressScale
                key={option.value}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                aria-checked={selected}
                onPress={() => {
                  setOpen(false);
                  onPick(option.value);
                }}
                testID={`theme-${option.value}`}
                style={[styles.themeOption, { minHeight: size.minTouch + 8 }]}
              >
                <option.icon color={colors.text} size={size.icon} />
                <AppText variant="body" style={[styles.themeLabel, { color: colors.text }]}>
                  {option.label}
                </AppText>
                {selected ? <CheckIcon color={colors.text} size={size.icon} /> : null}
              </PressScale>
            );
          })}
        </View>
      </Sheet>
    </>
  );
}

function PaymentsSection() {
  const { colors } = useTheme();
  const apps = useUpiAppSummary();
  const sms = useSmsSetting();
  const toneColor = (tone: 'success' | 'warning' | 'muted') => (tone === 'success' ? colors.successInk : tone === 'warning' ? colors.warningInk : colors.textMuted);
  const smsStatus =
    sms.state.status === 'ready'
      ? { text: sms.state.view.status, color: toneColor(sms.state.view.tone) }
      : sms.state.status === 'error'
        ? { text: "Couldn't check permission", color: colors.dangerInk }
        : { text: 'Checking…', color: colors.textMuted };

  return (
    <Section title="Payments">
      <Row
        icon={PhoneIcon}
        label="UPI apps"
        value={apps.state.status === 'ready' && apps.state.rows.length === 0 ? 'None' : undefined}
        accessory={apps.state.status === 'ready' ? <LogoStack rows={apps.state.rows} /> : null}
        onPress={() => router.push('/settings/upi-apps')}
        accessibilityLabel={apps.state.status === 'ready' ? `UPI apps, ${apps.state.rows.map((r) => r.name).join(', ') || 'none'}` : 'UPI apps'}
        testID="upi-apps-row"
      />
      <Row
        icon={BellIcon}
        label="Payment detection"
        status={{ text: NOTIFICATION_READING ? 'Notifications, SMS and wallet card' : 'SMS, bank email and wallet card', color: colors.textMuted }}
        onPress={() => router.push('/settings/payment-detection')}
        testID="payment-detection-row"
      />
      <Row
        icon={MessageIcon}
        label="Read bank SMS"
        status={smsStatus}
        control={
          <Toggle
            value={sms.state.status === 'ready' && sms.state.view.on}
            onValueChange={(on) => void sms.setOn(on)}
            disabled={sms.state.status !== 'ready' || sms.state.view.disabled}
            accessibilityLabel="Read bank SMS"
            testID="sms-toggle"
          />
        }
        divider={false}
      />
    </Section>
  );
}

function LogoStack({ rows }: { rows: { id: string; name: string; short: string }[] }) {
  const { colors } = useTheme();
  return (
    <View style={styles.logos} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {rows.slice(0, 3).map((app, i) => (
        <View key={app.id} style={[styles.logoRing, { borderColor: colors.card, marginLeft: i === 0 ? 0 : -6 }]}>
          <UpiAppLogo app={app} size={26} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerSide: { width: 48 },
  headerEnd: { alignItems: 'flex-end' },
  title: { flex: 1, textAlign: 'center', minHeight: 48, textAlignVertical: 'center', paddingTop: 11 },
  themeButton: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  themeOption: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  themeLabel: { flex: 1 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  inlineError: { paddingBottom: 10 },
  logos: { flexDirection: 'row' },
  logoRing: { borderWidth: 2, borderRadius: 999 },
});

// Settings tab, design `settings` and SPEC.md section 8: Appearance, Wallets, Payments, Cycle,
// Data and About. Each row reads and writes through its hook; Reset asks twice in a sheet.
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { CalendarIcon, ClockIcon, InfoIcon, ResetIcon, ShieldIcon } from '@/components/icons';
import { SegmentedControl, type SegmentOption } from '@/components/segmented-control';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { Toast, type ToastMessage } from '@/components/toast';
import { Toggle } from '@/components/toggle';
import { UpiAppLogo } from '@/components/upi-app';
import { useSetting } from '@/hooks/use-setting';
import {
  APP_VERSION,
  AUTO_CONFIRM_LABEL,
  CREDIT_DAY_LABEL,
  HOLDS_NO_MONEY_LABEL,
  useExport,
  useResetApp,
  useSettingWriter,
  useCardSetting,
  useSmsSetting,
  useWalletCounts,
} from '@/hooks/use-settings';
import { useUpiAppSummary } from '@/hooks/use-upi-apps';
import { navClearance, useContentColumn, useTheme } from '@/theme';
import type { ThemePreference, TileStyle } from '@/types/settings';

import { AccountQuestionsSection } from './account-questions';
import { ArchiveIcon, BellIcon, CardIcon, ContrastIcon, DownloadIcon, MessageIcon, PhoneIcon, VibrateIcon, WalletIcon } from './icons';
import { Row, Section, StackedRow } from './rows';

export { ArchivedWallets } from './archived-wallets';
export { ManageWallets } from './manage-wallets';
export { UpiAppSettings } from './upi-apps';

const THEME_OPTIONS: SegmentOption<ThemePreference>[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const TILE_OPTIONS: SegmentOption<TileStyle>[] = [
  { value: 'soft', label: 'Soft' },
  { value: 'vivid', label: 'Vivid' },
  { value: 'plain', label: 'Plain' },
];

export function Settings() {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const column = useContentColumn();
  const theme = useSetting('theme');
  const tileStyle = useSetting('tileStyle');
  const haptics = useSetting('haptics');
  const writer = useSettingWriter();
  const exporter = useExport();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const scroll = useScrolled();

  const appearance = [theme, tileStyle, haptics];
  const failed = appearance.find((s) => s.state.status === 'error');

  const runExport = async () => {
    // `state` lags a re-render; `isRunning` stops a double tap showing "Couldn't export".
    if (exporter.isRunning()) return;
    const result = await exporter.run();
    if (result) setToast({ id: ++toastId.current, kind: 'success', text: result.shared ? 'Export ready.' : `Saved ${result.fileName}.` });
    else setToast({ id: ++toastId.current, kind: 'error', text: "Couldn't export. Try again." });
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="settings-screen">
      <StickyHeader scrolled={scroll.scrolled} style={[column, { paddingTop: 10, paddingBottom: spacing.cardGap }]}>
        <AppText variant="screenTitle" accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Settings
        </AppText>
      </StickyHeader>
      <ScrollView
        {...scroll.scrollProps}
        contentContainerStyle={[styles.content, column, { paddingTop: spacing.sectionGap - spacing.cardGap, paddingBottom: navClearance + insets.bottom, gap: spacing.sectionGap }]}
      >
        <AccountQuestionsSection />

        <Section title="Appearance">
          {failed ? (
            <ErrorState bare title="Couldn't load settings" line="Your settings are still saved." retryLabel="Try again" onRetry={() => appearance.forEach((s) => s.retry())} />
          ) : theme.state.status !== 'ready' || tileStyle.state.status !== 'ready' || haptics.state.status !== 'ready' ? (
            <LoadingState bare rows={3} />
          ) : (
            <>
              <StackedRow icon={ContrastIcon} label="Theme">
                <SegmentedControl options={THEME_OPTIONS} value={theme.state.data} onChange={(v) => writer.run('theme', v)} surface="card" accessibilityLabel="Theme" testID="theme-control" />
              </StackedRow>
              <StackedRow icon={WalletIcon} label="Wallet cards" note="Each wallet uses its own colour. Change it in Edit wallet.">
                <SegmentedControl options={TILE_OPTIONS} value={tileStyle.state.data} onChange={(v) => writer.run('tileStyle', v)} surface="card" accessibilityLabel="Wallet cards" testID="tile-style-control" />
              </StackedRow>
              <Row
                icon={VibrateIcon}
                label="Haptics"
                divider={false}
                control={<Toggle value={haptics.state.data} onValueChange={(v) => writer.run('haptics', v)} accessibilityLabel="Haptics" testID="haptics-toggle" />}
              />
            </>
          )}
          {writer.state.status === 'error' ? <AppText variant="label" style={[styles.inlineError, { color: colors.dangerInk }]}>{writer.state.error.message}</AppText> : null}
        </Section>

        <WalletsSection />
        <PaymentsSection />

        <Section title="Cycle">
          <Row icon={CalendarIcon} label="Credit day" value={CREDIT_DAY_LABEL} divider={false} />
        </Section>

        <Section title="Data">
          <Row icon={DownloadIcon} label={exporter.state.status === 'running' ? 'Exporting…' : 'Export'} onPress={runExport} testID="export-row" accessibilityLabel="Export all data as JSON" />
          <ResetRow />
        </Section>

        <Section title="About">
          <Row icon={InfoIcon} label="Version" value={APP_VERSION} />
          <Row icon={ShieldIcon} label={HOLDS_NO_MONEY_LABEL} divider={false} />
        </Section>
      </ScrollView>
      <Toast toast={toast} onHide={() => setToast(null)} testID="settings-toast" />
    </View>
  );
}

function WalletsSection() {
  const { state, retry } = useWalletCounts();
  const value = (pick: 'active' | 'archived') => (state.status === 'ready' ? state.data[pick] : state.status === 'error' ? '—' : '');
  return (
    <Section title="Wallets">
      <Row icon={WalletIcon} label="Manage wallets" value={value('active')} onPress={() => router.push('/settings/wallets')} testID="manage-wallets-row" />
      <Row icon={ArchiveIcon} label="Archived" value={value('archived')} onPress={() => router.push('/settings/archived')} divider={false} testID="archived-row" />
      {state.status === 'error' ? <ErrorState bare title="Couldn't load wallets" line={state.error.message} onRetry={retry} /> : null}
    </Section>
  );
}

function PaymentsSection() {
  const { colors } = useTheme();
  const apps = useUpiAppSummary();
  const sms = useSmsSetting();
  const card = useCardSetting();
  const askNew = useSetting('askNewMerchants');
  const writer = useSettingWriter();

  const toneColor = (tone: 'success' | 'warning' | 'muted') => (tone === 'success' ? colors.successInk : tone === 'warning' ? colors.warningInk : colors.textMuted);
  const cardStatus =
    card.state.status === 'ready'
      ? { text: card.state.view.status, color: toneColor(card.state.view.tone) }
      : card.state.status === 'error'
        ? { text: "Couldn't check permission. Tap to try again", color: colors.dangerInk }
        : { text: 'Checking…', color: colors.textMuted };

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
        status={{ text: 'Notifications, SMS and wallet card', color: colors.textMuted }}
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
      />
      <Row
        icon={CardIcon}
        label="Payment cards"
        status={cardStatus}
        onPress={card.state.status === 'error' ? card.retry : card.state.status === 'ready' && card.state.view.actionable ? () => void card.request() : undefined}
        accessibilityLabel={`Payment cards, ${cardStatus.text}`}
        testID="card-row"
      />
      <Row
        icon={WalletIcon}
        label="Ask about new merchants"
        status={{ text: 'A card asks which wallet for an unknown merchant', color: colors.textMuted }}
        control={
          <Toggle
            value={askNew.state.status === 'ready' && askNew.state.data}
            onValueChange={(on) => writer.run('askNewMerchants', on)}
            disabled={askNew.state.status !== 'ready'}
            accessibilityLabel="Ask about new merchants"
            testID="ask-new-merchants-toggle"
          />
        }
      />
      <Row icon={ClockIcon} label="Auto-confirm after" value={AUTO_CONFIRM_LABEL} divider={false} />
      {askNew.state.status === 'error' ? (
        <ErrorState bare title="Couldn't load this setting" line="Ask about new merchants is still saved." onRetry={askNew.retry} testID="ask-new-merchants-error" />
      ) : null}
      {writer.state.status === 'error' ? (
        <AppText variant="label" style={[styles.inlineError, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
          {writer.state.error.message}
        </AppText>
      ) : null}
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

function ResetRow() {
  const { colors } = useTheme();
  const reset = useResetApp();
  const { step, action } = reset.state;
  const running = action.status === 'running';
  // The last open step stays in the sheet while it slides away.
  const [lastStep, setLastStep] = useState(step);
  if (step !== 'idle' && step !== lastStep) setLastStep(step);
  const shownStep = step === 'idle' ? lastStep : step;

  return (
    <>
      <Row icon={ResetIcon} label="Reset app" destructive divider={false} onPress={reset.start} testID="reset-row" />
      <Sheet
        isPresented={step !== 'idle'}
        onDismiss={reset.cancel}
        title={shownStep === 'final' ? 'Delete everything?' : 'Reset app?'}
        subtitle={
          shownStep === 'final'
            ? "This can't be undone. Export first if you want a copy."
            : 'This deletes every wallet, entry and setting on this phone, then starts setup again.'
        }
        testID="reset-sheet"
      >
        <View style={styles.sheetActions}>
          {action.status === 'error' ? (
            <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
              {`Couldn't reset. ${action.error.message}`}
            </AppText>
          ) : null}
          <PrimaryPill
            label={shownStep === 'final' ? (running ? 'Deleting…' : action.status === 'error' ? 'Try again' : 'Delete everything') : 'Continue'}
            onPress={() => void reset.confirm()}
            disabled={running}
            testID="reset-confirm"
          />
          <View style={styles.center}>
            <TextLink label="Cancel" onPress={reset.cancel} disabled={running} testID="reset-cancel" />
          </View>
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1 },
  title: { textAlign: 'center', minHeight: 48, textAlignVertical: 'center', paddingTop: 11 },
  inlineError: { paddingBottom: 10 },
  logos: { flexDirection: 'row' },
  logoRing: { borderWidth: 2, borderRadius: 999 },
  sheetActions: { gap: 12 },
  center: { alignItems: 'center' },
});

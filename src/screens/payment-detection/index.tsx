// Settings > Payment detection (SPEC.md section 8, design `detect`): each source's state. Bank
// email: one Sources row per mailbox with when it was last fetched, or "Gmail disconnected" with
// Reconnect, and Remove; "Connect Gmail" or "Add Gmail account" while fewer than two are listed;
// and a note at the top when fetching is paused. A line on how bank email is checked with bapp
// closed, and that a force-stop stops it (ticket 15). Tracked accounts: each with Track or Ignore
// (SPEC.md section 5).
// Shown only with NOTIFICATION_READING on, which is off (SPEC.md D25): the UPI app notifications
// row, each app's row, parser samples, the paused-reader warning, and Faster email detection
// (ticket 17), a toggle and how to let the Gmail app notify for bank emails.
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/app-text';
import { SecondaryPill, TextLink } from '@/components/button';
import { ErrorState, LoadingState } from '@/components/states';
import { Toggle } from '@/components/toggle';
import { UpiAppLogo } from '@/components/upi-app';
import { useHaptics } from '@/hooks/use-haptics';
import { type AppRowView, usePaymentDetection } from '@/hooks/use-payment-detection';
import { type MailboxStatusRow, useMailboxActions, useMailStatus } from '@/hooks/use-mail-fetch';
import { useNotificationSamples } from '@/hooks/use-notification-samples';
import { useTrackedAccounts } from '@/hooks/use-tracked-accounts';
import { useSmsSetting } from '@/hooks/use-settings';
import { NOTIFICATION_READING } from '@/lib/features';
import { useScrollColumn, useTheme } from '@/theme';

import { IconCircle, Pill, rowDivider, useCrossfadeIn, WarningNote } from '@/components/card-parts';
import { BellIcon, CardIcon, DownloadIcon, LayersIcon, MailIcon, MessageIcon } from '../settings/icons';
import { Row, Section, SubScreenHeader } from '../settings/rows';
import { AppNotifSheet } from './app-notif-sheet';
import { FasterEmailSection } from './faster-email';
import { UnreadableEmailsSection } from './unreadable-emails';

export function PaymentDetection() {
  const { colors, spacing, size } = useTheme();
  const column = useScrollColumn();
  const detection = usePaymentDetection();
  const sms = useSmsSetting();
  const mail = useMailStatus();
  const { state, check } = detection;
  const notifications = state.status === 'ready' ? state.data.notifications : null;
  const mailboxes = mail.state.status === 'ready' ? mail.state.data.mailboxes : [];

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
      <ScrollView contentContainerStyle={[column, { gap: spacing.sectionGap }]}>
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
            {mail.state.status === 'ready' && mail.state.data.paused ? <WarningNote text={mail.state.data.paused} testID="detection-mail-paused" /> : null}
            {detection.openerState.status === 'error' ? (
              <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite">
                {"Couldn't open Android settings. Open them yourself from the Settings app."}
              </AppText>
            ) : null}

            <Section title="Sources">
              {notifications ? (
                <Row
                  icon={BellIcon}
                  label="UPI app notifications"
                  status={{ text: notifications.line, color: muted }}
                  accessory={notifications.pill ? <Pill pill={notifications.pill} /> : null}
                  onPress={notifications.action ? detection.openAccess : undefined}
                  accessibilityLabel={`UPI app notifications, ${notifications.pill?.text ?? ''}, ${notifications.line}`}
                  testID="detection-notifications-row"
                />
              ) : null}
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
              <BankEmailRows
                mailboxes={mailboxes}
                canConnect={mail.state.status === 'ready' && mail.state.data.canConnect}
                connectLabel={mail.state.status === 'ready' ? mail.state.data.connectLabel : 'Connect Gmail'}
                connectHint={mail.state.status === 'ready' ? mail.state.data.connectHint : 'Read-only'}
              />
              {mail.state.status === 'loading' ? <Row icon={MailIcon} label="Bank email" status={{ text: 'Checking…', color: muted }} testID="detection-mail-loading" /> : null}
              {mail.state.status === 'error' ? (
                <Row
                  icon={MailIcon}
                  label="Bank email"
                  status={{ text: "Couldn't check bank email", color: colors.dangerInk }}
                  control={<TextLink label="Try again" onPress={mail.retry} testID="detection-mail-retry" />}
                  testID="detection-mail-error"
                />
              ) : null}
              {/* Lined up with the row labels so it reads as part of Bank email; the hairline keeps it off the Wallet card row. */}
              {mail.state.status === 'ready' && mail.state.data.backgroundNote ? (
                <AppText
                  variant="label"
                  style={[styles.empty, rowDivider(false, colors.hairline), { color: muted, paddingLeft: size.iconButtonInRow + ROW_GAP }]}
                  testID="detection-mail-background"
                >
                  {mail.state.data.backgroundNote}
                </AppText>
              ) : null}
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

            {/* SPEC.md section 8 lists tracked accounts, then faster email detection, then unreadable bank emails. */}
            <TrackedAccountsSection />

            {NOTIFICATION_READING ? <FasterEmailSection /> : null}

            <Section title="Background checks">
              <Row
                icon={BellIcon}
                label="Background checks"
                status={{ text: 'What bapp did while closed', color: muted }}
                onPress={() => router.push('/settings/background-checks')}
                // A pressable row reads only its label by default; include the second line.
                accessibilityLabel="Background checks. What bapp did while closed"
                divider={false}
                testID="background-checks-row"
              />
            </Section>

            <UnreadableEmailsSection />

            {notifications ? (
              <Section title="UPI apps">
                {apps.length === 0 ? (
                  <AppText variant="body" style={[styles.empty, { color: muted }]} testID="detection-apps-empty">
                    No UPI apps picked. Pick them in Settings, UPI apps.
                  </AppText>
                ) : (
                  apps.map((app, i) => <AppRow key={app.id} app={app} last={i === apps.length - 1} onOpen={() => void check.open(app.id)} />)
                )}
              </Section>
            ) : null}

            {notifications?.pill ? <SamplesSection /> : null}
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
 * Bank email rows (SPEC.md section 5, connected mailboxes): each mailbox with its last fetch, or
 * "Gmail disconnected" with Reconnect; Remove asks once before revoking access; "Connect Gmail" with
 * none listed, "Add Gmail account" with one (up to two), with the supported banks. A failed action
 * shows its message under the rows.
 */
function BankEmailRows({ mailboxes, canConnect, connectLabel, connectHint }: { mailboxes: MailboxStatusRow[]; canConnect: boolean; connectLabel: string; connectHint: string }) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const actions = useMailboxActions();
  const [confirming, setConfirming] = useState<string | null>(null);
  const muted = colors.textMuted;
  const running = actions.state.status === 'running';
  const failure = actions.state.status === 'error' ? actions.state.error.message : null;
  // The label TalkBack reads matches the one on screen, including while connecting.
  const connectText = running ? 'Connecting…' : connectLabel;

  const act = (run: () => Promise<unknown>, haptic: () => unknown) => {
    if (actions.isRunning()) return;
    void haptic();
    void run();
  };
  const askRemove = (id: string) => {
    void haptics.impact('light');
    setConfirming(id);
  };
  // Removing revokes Google access, like archiving a wallet: the heavy impact (SPEC.md section 9).
  const remove = (id: string) => {
    setConfirming(null);
    act(() => actions.remove(id), () => haptics.impact('heavy'));
  };

  return (
    <>
      {mailboxes.map((m) => (
        <MailboxRow
          key={m.id}
          mailbox={m}
          confirming={confirming === m.id}
          busy={running}
          onReconnect={() => act(() => actions.reconnect(m.id), () => haptics.impact('light'))}
          onRemove={() => askRemove(m.id)}
          onCancel={() => setConfirming(null)}
          onConfirmRemove={() => remove(m.id)}
        />
      ))}
      {canConnect ? (
        <Row
          icon={MailIcon}
          label={connectText}
          status={{ text: connectHint, color: muted }}
          onPress={running ? undefined : () => act(() => actions.connect(), () => haptics.impact('light'))}
          accessibilityLabel={`${connectText}. ${connectHint}`}
          testID="detection-mail-connect"
        />
      ) : null}
      {failure ? (
        <AppText variant="label" style={[styles.empty, { color: colors.dangerInk }]} accessibilityLiveRegion="polite" testID="detection-mail-action-error">
          {failure}
        </AppText>
      ) : null}
    </>
  );
}

/**
 * One mailbox: mail icon, address and its last fetch, with Reconnect and Remove under the text so
 * two links never squeeze the address on a narrow phone. Remove swaps the text for "Remove <address>?"
 * with Cancel and a destructive Remove, crossfading in.
 */
function MailboxRow({ mailbox, confirming, busy, onReconnect, onRemove, onCancel, onConfirmRemove }: {
  mailbox: MailboxStatusRow;
  confirming: boolean;
  busy: boolean;
  onReconnect: () => void;
  onRemove: () => void;
  onCancel: () => void;
  onConfirmRemove: () => void;
}) {
  const { colors, size } = useTheme();
  const fadeIn = useCrossfadeIn();
  const id = `detection-mailbox-${mailbox.id}`;
  const label = confirming ? `Remove ${mailbox.address}?` : mailbox.address;
  const line = confirming ? 'bapp stops reading its bank emails. Entries already made stay.' : mailbox.line;
  const lineColor = !confirming && mailbox.disconnected ? colors.warningInk : colors.textMuted;

  return (
    <View style={[styles.account, rowDivider(false, colors.hairline)]} testID={id}>
      <View style={styles.accountHead}>
        <IconCircle icon={MailIcon} />
        <Animated.View
          key={confirming ? 'confirm' : 'status'}
          entering={fadeIn}
          style={styles.labels}
          accessible
          accessibilityLabel={confirming ? `${label} ${line}` : `Bank email ${label}, ${line}`}
          accessibilityLiveRegion={confirming ? 'polite' : 'none'}
        >
          <AppText variant="body" style={{ color: colors.text }}>{label}</AppText>
          <AppText variant="label" style={{ color: lineColor }}>{line}</AppText>
        </Animated.View>
      </View>
      <View style={[styles.links, { paddingLeft: size.iconButtonInRow + ROW_GAP - LINK_INSET }]}>
        {confirming ? (
          <>
            <TextLink label="Cancel" onPress={onCancel} accessibilityLabel={`Keep ${mailbox.address}`} testID={`${id}-cancel`} />
            <TextLink label="Remove" destructive disabled={busy} onPress={onConfirmRemove} accessibilityLabel={`Remove ${mailbox.address}`} testID={`${id}-confirm-remove`} />
          </>
        ) : (
          <>
            {mailbox.disconnected ? (
              <TextLink label="Reconnect" disabled={busy} onPress={onReconnect} accessibilityLabel={`Reconnect ${mailbox.address}`} testID={`${id}-reconnect`} />
            ) : null}
            <TextLink label="Remove" disabled={busy} onPress={onRemove} accessibilityLabel={`Remove ${mailbox.address}`} testID={`${id}-remove`} />
          </>
        )}
      </View>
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
  const on = samples.enabled.status === 'ready' && samples.enabled.data;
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

/**
 * Tracked accounts (story 22): each account bapp has seen with Track or Ignore. Before the first
 * pick, a row opens "Pick the accounts to track"; until then every account counts.
 */
function TrackedAccountsSection() {
  const { colors } = useTheme();
  const accounts = useTrackedAccounts();
  const { state } = accounts;
  const muted = colors.textMuted;
  const busy = accounts.saveState.status === 'running';

  return (
    <Section title="Tracked accounts" testID="tracked-accounts-section">
      {state.status === 'loading' ? (
        <LoadingState rows={1} bare />
      ) : state.status === 'error' ? (
        <ErrorState title="Couldn't load your accounts" line={state.error.message} onRetry={accounts.retry} bare testID="tracked-accounts-error" />
      ) : (
        <>
          {state.data.askPick ? (
            <Row
              icon={CardIcon}
              label="Pick the accounts to track"
              status={{ text: PICK_HINT, color: muted }}
              onPress={() => router.push('/settings/tracked-accounts')}
              // A pressable row reads only its label by default; include the second line.
              accessibilityLabel={`Pick the accounts to track. ${PICK_HINT}`}
              divider={state.data.accounts.length > 0}
              testID="tracked-accounts-pick-row"
            />
          ) : null}
          {state.data.empty ? (
            <AppText variant="body" style={[styles.empty, { color: muted }]} testID="tracked-accounts-empty">
              No accounts seen yet.
            </AppText>
          ) : null}
          {state.data.accounts.map((account, i) => (
            <TrackedAccountRow
              key={`${account.bankId}:${account.last4}`}
              label={account.label}
              line={account.line}
              actions={ACCOUNT_ACTIONS.filter((a) => account.actions.includes(a.state))}
              last={i === state.data.accounts.length - 1}
              busy={busy}
              onSet={(next) => void accounts.setState(account, next)}
              testID={`${account.bankId}-${account.last4}`}
            />
          ))}
          {accounts.saveState.status === 'error' ? (
            <AppText variant="label" style={[styles.empty, { color: colors.dangerInk }]} accessibilityLiveRegion="polite">
              {"Couldn't save. Try again."}
            </AppText>
          ) : null}
        </>
      )}
    </Section>
  );
}

const PICK_HINT = 'Until you pick, debits from every account count';

const ACCOUNT_ACTIONS = [
  { state: 'tracked', label: 'Track', id: 'track' },
  { state: 'ignored', label: 'Ignore', id: 'ignore' },
] as const;

type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

/**
 * One tracked account: card icon, name and state line, with its Track or Ignore pills under the
 * text so two pills never squeeze the name on a narrow phone. The line crossfades after a change.
 */
function TrackedAccountRow({ label, line, actions, last, busy, onSet, testID }: {
  label: string;
  line: string;
  actions: readonly AccountAction[];
  last: boolean;
  busy: boolean;
  onSet: (state: AccountAction['state']) => void;
  testID: string;
}) {
  const { colors, size } = useTheme();
  const fadeIn = useCrossfadeIn();
  return (
    <View style={[styles.account, rowDivider(last, colors.hairline)]} testID={`tracked-account-${testID}`}>
      <View style={styles.accountHead} accessible accessibilityLabel={`${label}, ${line}`}>
        <IconCircle icon={CardIcon} />
        <View style={styles.labels}>
          <AppText variant="body" style={{ color: colors.text }}>{label}</AppText>
          <Animated.View key={line} entering={fadeIn}>
            <AppText variant="label" style={{ color: colors.textMuted }}>{line}</AppText>
          </Animated.View>
        </View>
      </View>
      {actions.length > 0 ? (
        <View style={[styles.actions, { paddingLeft: size.iconButtonInRow + ROW_GAP }]}>
          {actions.map((action) => (
            <SecondaryPill
              key={action.state}
              label={action.label}
              surface="card"
              disabled={busy}
              style={actions.length > 1 ? styles.grow : undefined}
              onPress={() => onSet(action.state)}
              accessibilityLabel={`${action.label} ${label}`}
              testID={`${action.id}-${testID}`}
            />
          ))}
        </View>
      ) : null}
    </View>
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

const ROW_GAP = 12;
/** A text link's own side padding: the links row starts this far left so its text lines up with the label. */
const LINK_INSET = 8;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: ROW_GAP, paddingVertical: 12 },
  account: { gap: 10, paddingVertical: 12 },
  accountHead: { flexDirection: 'row', alignItems: 'center', gap: ROW_GAP },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grow: { flex: 1 },
  labels: { flex: 1, minWidth: 0 },
  empty: { paddingVertical: 12 },
  links: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: -6 },
});

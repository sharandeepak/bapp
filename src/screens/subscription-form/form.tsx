// The subscription form (design `subs-form`): name, price and cycle, free trial and date, how it is
// paid, its wallet and its reminders. The hook holds the fields and saves them.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AmountInput } from '@/components/amount-input';
import { AppText } from '@/components/app-text';
import { PrimaryPill } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { ChevronRightIcon } from '@/components/icons';
import { InitialsBadge } from '@/components/initials-badge';
import { PressScale } from '@/components/press-scale';
import { Sheet, SheetScroll } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { TextPillInput } from '@/components/text-pill-input';
import { Toggle } from '@/components/toggle';
import { UpiAppPicker } from '@/components/upi-app';
import { useHaptics } from '@/hooks/use-haptics';
import { CYCLE_OPTIONS, type EditorStart, PAY_OPTIONS, UPI_APP_OPTIONS, useSubscriptionEditor } from '@/hooks/use-subscription-editor';
import { radii, useTheme } from '@/theme';

import { DaySheet } from './day-sheet';
import { RemindersSheet } from './reminders-sheet';
import { SheetScreen, useLeaveOnce } from './sheet-screen';

type Picker = 'day' | 'app' | 'wallet' | 'reminders';
type Props = { testID: string; start: EditorStart; onSaved: (saved: { id: string; askCalendar: boolean }) => void };

export function SubscriptionForm({ testID, start, onSaved }: Props) {
  const { colors } = useTheme();
  const haptics = useHaptics();
  const editor = useSubscriptionEditor(start);
  const leave = useLeaveOnce();
  const [picker, setPicker] = useState<Picker | null>(null);
  // Saved, and the screen is closing: a late tap on Save must not add it twice.
  const [saved, setSaved] = useState(false);
  const close = () => setPicker(null);
  const open = (next: Picker) => () => {
    haptics.impact('light');
    setPicker(next);
  };
  /** A choice with a tick: no haptic when it is already picked. */
  const pick = <T,>(current: T, set: (value: T) => void) => (value: T) => {
    if (value === current) return;
    haptics.selection();
    set(value);
  };

  const save = async () => {
    if (saved || editor.isSaving()) return;
    haptics.impact('light');
    const result = await editor.submit();
    if (result === 'busy') return;
    if (result === null) return haptics.notify('error');
    setSaved(true);
    haptics.notify('success');
    leave(() => onSaved(result));
  };

  const dayTitle = editor.trial ? 'Trial ends' : 'Next charge';

  const pickers = (
    <>
      <DaySheet
        isPresented={picker === 'day'}
        title={dayTitle}
        trial={editor.trial}
        value={editor.day}
        onDismiss={close}
        onPick={(day) => {
          pick(editor.day, editor.setDay)(day);
          close();
        }}
      />
      <Sheet isPresented={picker === 'app'} onDismiss={close} title="AutoPay in" subtitle="The app where you can stop the AutoPay." testID="upi-app-sheet">
        <UpiAppPicker
          apps={UPI_APP_OPTIONS}
          selectedId={editor.upiApp ?? ''}
          onSelect={(id) => {
            const app = UPI_APP_OPTIONS.find((o) => o.id === id);
            if (app) pick(editor.upiApp, editor.setUpiApp)(app.id);
            close();
          }}
        />
      </Sheet>
      <Sheet isPresented={picker === 'wallet'} onDismiss={close} title="Wallet" subtitle="Each charge counts against this wallet." testID="wallet-sheet">
        {editor.wallets.status === 'error' ? <ErrorState bare title="Couldn't load your wallets" line="Your data is still on this phone." onRetry={editor.wallets.retry} /> : null}
        {editor.wallets.status === 'loading' ? <LoadingState bare rows={2} /> : null}
        <SheetScroll>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Wallet">
            {editor.wallets.items.map((w) => (
              <WalletChip
                large
                key={w.id}
                emoji={w.emoji}
                name={w.name}
                accent={w.accent}
                surface="card"
                selected={w.id === editor.walletId}
                onPress={() => {
                  pick(editor.walletId, editor.setWallet)(w.id);
                  close();
                }}
                testID={`wallet-${w.name}`}
              />
            ))}
          </View>
        </SheetScroll>
      </Sheet>
      <RemindersSheet isPresented={picker === 'reminders'} onDismiss={close} value={editor.reminders} onChange={editor.setReminders} />
    </>
  );

  return (
    <SheetScreen testID={testID} onClose={() => leave()} overlay={pickers}>
      <View style={styles.root}>
        <View style={styles.nameRow}>
          <InitialsBadge square size={48} fontSize={16} strength={0.4} initials={editor.badge.initials} accent={editor.badge.accent} />
          {editor.canRename ? (
            <View style={styles.grow}>
              <TextPillInput large value={editor.name} onChangeText={editor.setName} placeholder="Name" accessibilityLabel="Name" emphasis maxLength={editor.nameLimit} autoFocus={editor.isNew && editor.name === ''} testID="subscription-name" />
            </View>
          ) : (
            <View style={styles.grow}>
              <AppText variant="formTitle" accessibilityRole="header" style={{ color: colors.text }}>
                {editor.name}
              </AppText>
              <AppText variant="subsDetail" style={{ color: colors.textMuted }}>
                From the service list
              </AppText>
            </View>
          )}
        </View>

        <View style={[styles.pricePanel, { backgroundColor: colors.cardAlt }]}>
          <AppText variant="subsDetail" style={[styles.centre, { color: colors.textMuted }]}>
            {editor.trial ? 'Price after trial' : 'Price'}
          </AppText>
          <View style={styles.price}>
            <AmountInput centred text={editor.priceText} onChangeText={editor.setPriceText} accessibilityLabel={editor.trial ? 'Price after trial, in rupees' : 'Price, in rupees'} testID="subscription-price" />
          </View>
          <View accessibilityRole="radiogroup" accessibilityLabel="How often it charges" style={[styles.chips, styles.chipsCentred]}>
            {CYCLE_OPTIONS.map((o) => (
              <WalletChip large key={o.value} name={o.label} idleColor={colors.sheet} selected={editor.cycle === o.value} onPress={() => pick(editor.cycle, editor.setCycle)(o.value)} testID={`cycle-${o.value}`} />
            ))}
          </View>
        </View>

        <View style={[styles.group, { backgroundColor: colors.cardAlt }]}>
          <View style={styles.row}>
            <AppText variant="subsText" style={[styles.grow, { color: colors.text }]}>
              Free trial
            </AppText>
            {/* The switch pins itself to the top of a row, so it sits in a view that the row centres. */}
            <View>
              <Toggle value={editor.trial} onValueChange={pick(editor.trial, editor.setTrial)} accessibilityLabel="Free trial" testID="subscription-trial" />
            </View>
          </View>
          <PickRow strong label={dayTitle} value={editor.dayLabel} missing={editor.day === null} onPress={open('day')} testID="subscription-day" />
        </View>

        <View style={styles.pays}>
          <AppText variant="subsDetail" style={[styles.inset, { color: colors.textMuted }]}>
            Pays with
          </AppText>
          <View accessibilityRole="radiogroup" accessibilityLabel="Pays with" style={styles.chips}>
            {PAY_OPTIONS.map((o) => (
              <WalletChip large key={o.value} name={o.label} surface="card" selected={editor.payMethod === o.value} onPress={() => pick(editor.payMethod, editor.setPayMethod)(o.value)} testID={`pay-${o.value}`} />
            ))}
          </View>
        </View>

        <View style={[styles.group, { backgroundColor: colors.cardAlt }]}>
          {editor.payMethod === 'upi_autopay' ? <PickRow first label="AutoPay in" value={editor.upiAppLabel} onPress={open('app')} testID="subscription-app" /> : null}
          <PickRow first={editor.payMethod !== 'upi_autopay'} label="Wallet" value={editor.walletLabel} onPress={open('wallet')} testID="subscription-wallet" />
          <PickRow label="Reminders" value={editor.remindersLabel} onPress={open('reminders')} testID="subscription-reminders" />
        </View>

        {editor.error ? (
          <AppText variant="subsDetail" accessibilityRole="alert" style={[styles.centre, { color: colors.dangerInk }]} testID="subscription-error">
            {editor.error}
          </AppText>
        ) : null}
        <PrimaryPill large label={editor.isNew && editor.reminders.length > 0 ? 'Save and remind me' : 'Save'} onPress={() => void save()} disabled={editor.saving || saved} testID="subscription-save" />
      </View>
    </SheetScreen>
  );
}

type RowProps = { label: string; value: string; missing?: boolean; /** The value leads: the date the form is about. */ strong?: boolean; /** No line above the first row of a group. */ first?: boolean; onPress: () => void; testID?: string };

function PickRow({ label, value, missing, strong, first, onPress, testID }: RowProps) {
  const { colors } = useTheme();
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={`${label}, ${value}`} onPress={onPress} testID={testID} style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.hairline }]}>
      <AppText variant="subsText" style={{ color: colors.text }}>
        {label}
      </AppText>
      <AppText variant={strong ? 'subsTextStrong' : 'subsDetail'} style={[styles.value, { color: strong && !missing ? colors.text : colors.textMuted }]} numberOfLines={2}>
        {value}
      </AppText>
      <ChevronRightIcon color={colors.textMuted} size={18} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { gap: 16 },
  grow: { flex: 1, minWidth: 0 },
  centre: { textAlign: 'center' },
  inset: { paddingLeft: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pricePanel: { borderRadius: radii.hero, padding: 16, paddingTop: 18, gap: 12 },
  price: { marginTop: -6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chipsCentred: { justifyContent: 'center' },
  pays: { gap: 8 },
  group: { borderRadius: radii.card, paddingHorizontal: 16, paddingVertical: 4 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  value: { flex: 1, textAlign: 'right' },
});

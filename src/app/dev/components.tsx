// Dev-only gallery: every shared component in every state the design shows, with the sample
// data from design/README.md. Open /dev/components on web to check the look. A local theme
// override flips light and dark (and Reduce Motion) without touching the saved setting.
// Production builds redirect home.
import { Redirect } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AmountDisplay } from '@/components/amount-display';
import { AmountInput } from '@/components/amount-input';
import { AmountText } from '@/components/amount-text';
import { AppText } from '@/components/app-text';
import { IconButton, PrimaryPill, SecondaryPill, TextLink } from '@/components/button';
import { Checkbox } from '@/components/checkbox';
import { CountChip, FilterChip, WalletChip } from '@/components/chips';
import { DateRangePresets, type DateRangePreset, DateRangeSheet, RangeCalendar } from '@/components/date-range-sheet';
import { DaySection } from '@/components/day-section';
import { EntryRow } from '@/components/entry-row';
import { BackIcon, CalendarIcon, GearIcon, KebabIcon, PencilIcon, SmileIcon } from '@/components/icons';
import { Keypad } from '@/components/keypad';
import { PendingBanner } from '@/components/pending-banner';
import { ProgressBar } from '@/components/progress-bar';
import { SegmentedControl } from '@/components/segmented-control';
import { Notch } from '@/components/shapes';
import { Sheet } from '@/components/sheet';
import { StatusTag, type StatusTagKind } from '@/components/status-tag';
import { EmptyState, ErrorState, LoadingState } from '@/components/states';
import { SummaryCard, type SummarySegment } from '@/components/summary-card';
import { TextPillInput } from '@/components/text-pill-input';
import { Toast, type ToastMessage } from '@/components/toast';
import { Toggle } from '@/components/toggle';
import { type UpiAppDisplay, UpiAppLogo, UpiAppPicker, UpiAppRow } from '@/components/upi-app';
import { EmojiButton, SwatchRow } from '@/components/wallet-form-pickers';
import { WalletHeroCard } from '@/components/wallet-hero-card';
import { type PickerWallet, WalletPickerGrid } from '@/components/wallet-picker-grid';
import { WalletTile, type WalletTileStatus } from '@/components/wallet-tile';
import { nextAmountText } from '@/lib/keypad';
import type { TileStyle } from '@/types/settings';
import { useLayout, useTheme, type WalletAccent } from '@/theme';
import { darkColors, lightColors } from '@/theme/colors';
import { darkShadows, lightShadows } from '@/theme/layout';
import { type Theme, ThemeContext } from '@/theme/theme-context';

const rupees = (n: number) => n * 100;

type SampleWallet = {
  id: string;
  emoji: string;
  name: string;
  accent: WalletAccent;
  monthly: number;
  left: number;
  spends: number;
  status: WalletTileStatus;
};

// design/README.md and WalletsApp.dc.html sample data, in paise.
const WALLETS: SampleWallet[] = [
  { id: 'food', emoji: '🍜', name: 'Food', accent: 'lavender', monthly: rupees(1000), left: rupees(640), spends: 9, status: 'normal' },
  { id: 'ent', emoji: '🎬', name: 'Entertainment', accent: 'apricot', monthly: rupees(500), left: rupees(120), spends: 4, status: 'low' },
  { id: 'groc', emoji: '🛒', name: 'Groceries', accent: 'teal', monthly: rupees(3000), left: rupees(2150), spends: 12, status: 'normal' },
  { id: 'travel', emoji: '🚕', name: 'Travel', accent: 'sky', monthly: rupees(800), left: rupees(-60), spends: 15, status: 'overspent' },
  { id: 'other', emoji: '📦', name: 'Other', accent: 'sand', monthly: 0, left: rupees(340), spends: 3, status: 'noLimit' },
];

const APPS: UpiAppDisplay[] = [
  { id: 'gpay', name: 'GPay', short: 'G' },
  { id: 'phonepe', name: 'PhonePe', short: 'Pe' },
  { id: 'paytm', name: 'Paytm', short: 'P' },
  { id: 'cred', name: 'CRED', short: 'C' },
  { id: 'bhim', name: 'BHIM', short: 'B' },
];

const progressOf = (w: SampleWallet) => (w.monthly > 0 ? Math.max(0, Math.min(1, w.left / w.monthly)) : 0);

type SchemeChoice = 'system' | 'light' | 'dark';

export default function ComponentsGallery() {
  const base = useTheme();
  const [choice, setChoice] = useState<SchemeChoice>('system');
  const [reduceMotion, setReduceMotion] = useState(base.reduceMotion);

  if (!__DEV__) return <Redirect href="/" />;

  const scheme = choice === 'system' ? base.scheme : choice;
  const theme: Theme = {
    ...base,
    scheme,
    colors: scheme === 'dark' ? darkColors : lightColors,
    shadows: scheme === 'dark' ? darkShadows : lightShadows,
    reduceMotion,
  };

  return (
    <ThemeContext value={theme}>
      <Gallery choice={choice} onChoice={setChoice} reduceMotion={reduceMotion} onReduceMotion={setReduceMotion} />
    </ThemeContext>
  );
}

type GalleryProps = {
  choice: SchemeChoice;
  onChoice: (choice: SchemeChoice) => void;
  reduceMotion: boolean;
  onReduceMotion: (on: boolean) => void;
};

function Gallery({ choice, onChoice, reduceMotion, onReduceMotion }: GalleryProps) {
  const { colors, spacing } = useTheme();
  const { gutter } = useLayout();
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [sheet, setSheet] = useState<'none' | 'picker' | 'range'>('none');

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]} testID="dev-components-screen">
      <ScrollView contentContainerStyle={{ padding: gutter, paddingTop: insets.top + gutter, paddingBottom: 80, gap: spacing.sectionGap }}>
        <View style={{ gap: 12 }}>
          <AppText variant="greeting" accessibilityRole="header" style={{ color: colors.text }}>
            Components
          </AppText>
          <SegmentedControl
            accessibilityLabel="Theme"
            options={[
              { value: 'system', label: 'System' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            value={choice}
            onChange={onChoice}
          />
          <Row>
            <AppText variant="body" style={[styles.grow, { color: colors.text }]}>
              Reduce motion
            </AppText>
            <Toggle value={reduceMotion} onValueChange={onReduceMotion} accessibilityLabel="Reduce motion" />
          </Row>
        </View>

        <ButtonsSection />
        <SegmentedSection />
        <ChipsSection />
        <ControlsSection />
        <InputsSection />
        <SummarySection />
        <TilesSection />
        <HeroSection />
        <EntriesSection />
        <BannerSection />
        <KeypadSection />
        <MotionSection />
        <Section title="Toast · success, error">
          <Row>
            <SecondaryPill label="Success toast" onPress={() => setToast({ id: Date.now(), text: '₹200 paid from Food. ₹440 left.', kind: 'success' })} />
            <SecondaryPill label="Error toast" onPress={() => setToast({ id: Date.now(), text: "This isn't a UPI QR", kind: 'error' })} />
          </Row>
        </Section>
        <SheetsSection onOpenPicker={() => setSheet('picker')} onOpenRange={() => setSheet('range')} />
        <UpiSection />
        <FormPickersSection />
        <StatesSection />
      </ScrollView>

      <Sheet isPresented={sheet === 'picker'} onDismiss={() => setSheet('none')} title="Move to" subtitle="Sharma Tea Stall · ₹200">
        <WalletPickerGrid wallets={pickerWallets()} selectedId="food" onSelect={() => setSheet('none')} />
      </Sheet>
      <RangeSheetDemo isPresented={sheet === 'range'} onDismiss={() => setSheet('none')} />
      <Toast toast={toast} onHide={() => setToast(null)} />
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { colors, type } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <AppText variant="label" accessibilityRole="header" style={{ fontFamily: type.micro.fontFamily, color: colors.textMuted }}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Row({ children, wrap }: { children: ReactNode; wrap?: boolean }) {
  return <View style={[styles.row, wrap && styles.wrap]}>{children}</View>;
}

function Card({ children, surface = 'card', notch }: { children: ReactNode; surface?: 'card' | 'sheet'; notch?: boolean }) {
  const { colors, radii } = useTheme();
  return (
    <View style={[styles.card, { borderRadius: radii.card, backgroundColor: surface === 'sheet' ? colors.sheet : colors.card }]}>
      {notch ? <Notch /> : null}
      {children}
    </View>
  );
}

const noop = () => {};

function ButtonsSection() {
  return (
    <Section title="Buttons · default, disabled (press to see 98.5%)">
      <PrimaryPill label="Pay anyway" onPress={noop} />
      <PrimaryPill label="Pay anyway" onPress={noop} disabled />
      <PrimaryPill
        label="Pay ₹200 with GPay"
        onPress={noop}
        leading={{ node: <UpiAppLogo app={APPS[0]} size={40} /> }}
        trailing={{ accessibilityLabel: 'Switch UPI app', onPress: noop }}
      />
      <PrimaryPill
        label="Pay with GPay"
        dimmed
        onPress={noop}
        leading={{ node: <UpiAppLogo app={APPS[0]} size={40} /> }}
        trailing={{ accessibilityLabel: 'Switch UPI app', onPress: noop }}
      />
      <Row wrap>
        <SecondaryPill label="Change" onPress={noop} />
        <SecondaryPill label="Change" onPress={noop} disabled />
        <TextLink label="Pick another wallet" onPress={noop} />
        <TextLink label="Archive wallet" onPress={noop} destructive />
      </Row>
      <Row wrap>
        <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={noop} />
        <IconButton icon={KebabIcon} accessibilityLabel="More" onPress={noop} />
        <IconButton icon={GearIcon} accessibilityLabel="Settings" onPress={noop} />
        <IconButton icon={PencilIcon} accessibilityLabel="Edit wallet" onPress={noop} disabled />
      </Row>
      <Card>
        <Row wrap>
          <SecondaryPill label="Change wallet" surface="card" onPress={noop} />
          <IconButton icon={CalendarIcon} accessibilityLabel="Pick date" surface="card" compact onPress={noop} />
        </Row>
      </Card>
    </Section>
  );
}

function SegmentedSection() {
  const [two, setTwo] = useState<'expire' | 'carry'>('expire');
  const [three, setThree] = useState<'all' | 'in' | 'out'>('all');
  return (
    <Section title="Segmented · 2 and 3 options">
      <SegmentedControl
        accessibilityLabel="Unused money"
        options={[
          { value: 'expire', label: 'Expire' },
          { value: 'carry', label: 'Carry over' },
        ]}
        value={two}
        onChange={setTwo}
      />
      <SegmentedControl
        accessibilityLabel="Direction"
        options={[
          { value: 'all', label: 'All' },
          { value: 'in', label: 'Credit' },
          { value: 'out', label: 'Debit' },
        ]}
        value={three}
        onChange={setThree}
      />
      <Card>
        <SegmentedControl
          accessibilityLabel="Unused money"
          surface="card"
          options={[
            { value: 'expire', label: 'Expire' },
            { value: 'carry', label: 'Carry over' },
          ]}
          value={two}
          onChange={setTwo}
        />
        <SegmentedControl accessibilityLabel="Disabled" surface="card" disabled options={[{ value: 'a', label: 'Soft' }, { value: 'b', label: 'Vivid' }, { value: 'c', label: 'Plain' }]} value="a" onChange={noop} />
      </Card>
    </Section>
  );
}

const TAGS: StatusTagKind[] = ['pending', 'notVerified', 'verified', 'cancelled', 'overspend', 'low', 'overspent', 'default'];

function ChipsSection() {
  const [wallet, setWallet] = useState('food');
  return (
    <Section title="Chips, count chip, status tags">
      <Row wrap>
        <WalletChip name="All wallets" selected={wallet === 'all'} onPress={() => setWallet('all')} />
        {WALLETS.map((w) => (
          <WalletChip key={w.id} emoji={w.emoji} name={w.name} accent={w.accent} selected={wallet === w.id} onPress={() => setWallet(w.id)} />
        ))}
      </Row>
      <Row wrap>
        <FilterChip label="This month" accessibilityLabel="Date range, This month" onPress={noop} />
        <CountChip label="12 spends" />
      </Row>
      <Card>
        <Row wrap>
          {WALLETS.slice(0, 3).map((w) => (
            <WalletChip key={w.id} surface="card" emoji={w.emoji} name={w.name} accent={w.accent} selected={wallet === w.id} onPress={() => setWallet(w.id)} />
          ))}
        </Row>
      </Card>
      <Row wrap>
        {TAGS.map((kind) => (
          <StatusTag key={kind} kind={kind} />
        ))}
      </Row>
    </Section>
  );
}

function ControlsSection() {
  const { colors } = useTheme();
  const [on, setOn] = useState(true);
  const [off, setOff] = useState(false);
  const [checked, setChecked] = useState(true);
  const [unchecked, setUnchecked] = useState(false);
  return (
    <Section title="Toggle · on, off, disabled · checkbox">
      <Row wrap>
        <Toggle value={on} onValueChange={setOn} accessibilityLabel="Haptics" />
        <Toggle value={off} onValueChange={setOff} accessibilityLabel="Read bank SMS" />
        <Toggle value={false} onValueChange={noop} accessibilityLabel="Disabled toggle" disabled />
      </Row>
      <Row wrap>
        <Checkbox checked={checked} onChange={setChecked} label="Checked" />
        <Checkbox checked={unchecked} onChange={setUnchecked} label="Unchecked" />
        <Checkbox checked onChange={noop} label="Disabled" disabled />
      </Row>
      <Card>
        <Checkbox checked={checked} onChange={setChecked} label="Card surface checkbox" />
        <AppText variant="label" style={{ color: colors.textMuted }}>
          Card surface
        </AppText>
      </Card>
    </Section>
  );
}

function KeypadSection() {
  const [text, setText] = useState('200');
  return (
    <Section title="Pay amount and keypad · typing, empty, compact, locked">
      <AmountDisplay text={text} />
      <AmountDisplay text="" />
      <AmountDisplay text="200" compact />
      <AmountDisplay locked amount={rupees(350)} />
      <Keypad onKey={(key) => setText((t) => nextAmountText(t, key))} keyHeight={56} />
    </Section>
  );
}

function InputsSection() {
  const [amount, setAmount] = useState('200');
  const [note, setNote] = useState('');
  const [monthly, setMonthly] = useState('1000');
  return (
    <Section title="Inputs · amount (editing, empty with error), text pill">
      <Card>
        <AmountInput accessibilityLabel="Amount" text={amount} onChangeText={setAmount} />
        <AmountInput accessibilityLabel="Amount" text="" onChangeText={noop} error="Enter an amount" />
        <TextPillInput value={note} onChangeText={setNote} placeholder="Add a note" accessibilityLabel="Note" trailingIcon={SmileIcon} trailingAccessibilityLabel="Add emoji" onTrailingPress={noop} />
        <TextPillInput value={monthly} onChangeText={setMonthly} prefix="₹" keyboardType="number-pad" accessibilityLabel="Monthly amount" />
        <TextPillInput value="" onChangeText={noop} placeholder="e.g. Coffee" accessibilityLabel="Name" error="Give the wallet a name" />
      </Card>
    </Section>
  );
}

function summarySegments(): SummarySegment[] {
  return WALLETS.filter((w) => w.monthly > 0).map((w) => ({
    id: w.id,
    emoji: w.emoji,
    name: w.name,
    accent: w.accent,
    monthly: w.monthly,
    left: w.left,
    progress: progressOf(w),
    isOverspent: w.left < 0,
  }));
}

function SummarySection() {
  const segments = summarySegments();
  const totalLeft = segments.reduce((sum, s) => sum + Math.max(0, s.left), 0);
  const totalMonthly = segments.reduce((sum, s) => sum + s.monthly, 0);
  return (
    <Section title="Summary card · ring, legend, cut-out pill">
      <SummaryCard monthLabel="November" totalLeft={totalLeft} totalMonthly={totalMonthly} segments={segments} resetLabel="Resets 1 Dec" onActionPress={noop} />
    </Section>
  );
}

function TileGrid({ tileStyle }: { tileStyle: TileStyle }) {
  const rows = [WALLETS.slice(0, 2), WALLETS.slice(2, 4), WALLETS.slice(4)];
  return (
    <View style={{ gap: 12 }}>
      {rows.map((row, r) => (
        <View key={r} style={styles.tileRow}>
          {row.map((w) => (
            <WalletTile
              key={w.id}
              emoji={w.emoji}
              name={w.name}
              accent={w.accent}
              countLabel={`${w.spends} spends`}
              amount={w.left}
              progress={progressOf(w)}
              status={w.status}
              tileStyle={tileStyle}
              notch={r > 0}
              onPress={noop}
            />
          ))}
          {row.length === 1 ? <View style={styles.grow} /> : null}
        </View>
      ))}
    </View>
  );
}

function TilesSection() {
  return (
    <>
      <Section title="Wallet tiles · soft · normal, low, normal, overspent, no limit">
        <TileGrid tileStyle="soft" />
      </Section>
      <Section title="Wallet tiles · vivid">
        <TileGrid tileStyle="vivid" />
      </Section>
      <Section title="Wallet tiles · plain">
        <TileGrid tileStyle="plain" />
      </Section>
    </>
  );
}

function HeroSection() {
  return (
    <Section title="Wallet hero · plain peek, next-wallet peek, dark-text accent, no limit">
      <WalletHeroCard accent="lavender" amount={rupees(640)} spent={rupees(360)} monthly={rupees(1000)} progress={0.64} resetLabel="Resets 1 Dec" onActionPress={noop} />
      <WalletHeroCard
        accent="lavender"
        amount={rupees(640)}
        spent={rupees(360)}
        monthly={rupees(1000)}
        progress={0.64}
        resetLabel="Resets 1 Dec"
        onActionPress={noop}
        peek={{ emoji: '🎬', name: 'Entertainment', accent: 'apricot', amountLabel: '₹120 left', onPress: noop }}
      />
      <WalletHeroCard accent="apricot" amount={rupees(120)} spent={rupees(380)} monthly={rupees(500)} progress={0.24} resetLabel="Resets 1 Dec" onActionPress={noop} />
      <WalletHeroCard accent="sand" amount={rupees(340)} noLimit resetLabel="Resets 1 Dec" onActionPress={noop} />
    </Section>
  );
}

function EntriesSection() {
  return (
    <Section title="Entries card · day sections, every tag, money in">
      <Card notch>
        <DaySection label="Today" />
        <EntryRow leading={{ kind: 'initials', initials: 'ST' }} title="Sharma Tea Stall" meta="10:24 am, 26 Nov" amount={rupees(200)} direction="out" tag="pending" onPress={noop} />
        <EntryRow leading={{ kind: 'initials', initials: 'ST' }} title="Sharma Tea Stall" meta="9:10 am, 26 Nov" amount={rupees(40)} direction="out" tag="verified" onPress={noop} />
        <DaySection label="Yesterday" />
        <EntryRow leading={{ kind: 'emoji', emoji: '🎬' }} title="PVR Cinemas" meta="8:45 pm, 25 Nov" amount={rupees(380)} direction="out" tag="notVerified" onPress={noop} />
        <EntryRow leading={{ kind: 'initials', initials: 'ST' }} title="Sharma Tea Stall" meta="4:15 pm, 25 Nov" amount={rupees(60)} direction="out" tag="cancelled" onPress={noop} />
        <DaySection label="24 Nov" />
        <EntryRow leading={{ kind: 'initials', initials: 'FM' }} title="Fresh Mart" meta="8:05 pm, 24 Nov" amount={rupees(200)} direction="out" tag="overspend" onPress={noop} />
        <EntryRow leading={{ kind: 'emoji', emoji: '🛒' }} title="Fresh Mart" meta="6:12 pm, 24 Nov" amount={rupees(850)} direction="out" onPress={noop} />
        <DaySection label="1 Nov" />
        <EntryRow leading={{ kind: 'moneyIn' }} title="Monthly top-up" meta="12:00 am, 1 Nov" amount={rupees(1000)} direction="in" onPress={noop} />
      </Card>
    </Section>
  );
}

function BannerSection() {
  const [visible, setVisible] = useState(true);
  const [mounted, setMounted] = useState(true);
  return (
    <Section title="Pending banner · Paid or Cancel collapses it">
      {mounted ? (
        <PendingBanner text="Waiting for bank SMS. ₹200 to Sharma Tea Stall." visible={visible} onCancel={() => setVisible(false)} onCollapsed={() => setMounted(false)} />
      ) : null}
      {mounted ? (
        <PendingBanner
          text="Waiting for bank SMS. ₹200 to Sharma Tea Stall."
          visible={visible}
          onPaid={() => setVisible(false)}
          onCancel={() => setVisible(false)}
          topGap={12}
        />
      ) : null}
      <SecondaryPill
        label="Show banner again"
        onPress={() => {
          setMounted(true);
          setVisible(true);
        }}
      />
    </Section>
  );
}

function MotionSection() {
  const { colors } = useTheme();
  const [left, setLeft] = useState(rupees(640));
  const progress = Math.max(0, Math.min(1, left / rupees(1000)));
  return (
    <Section title="Amount text counts · progress bar fills">
      <Card>
        <AmountText amount={left} variant="display" style={{ color: colors.text }} />
        <ProgressBar progress={progress} fillColor={colors.wallet.lavender} trackColor={colors.hairline} accessibilityLabel="Food spent" />
        <ProgressBar progress={0} fillColor={colors.wallet.sky} trackColor={colors.hairline} />
        <Row wrap>
          <SecondaryPill label="Spend ₹200" surface="card" onPress={() => setLeft((v) => v - rupees(200))} />
          <SecondaryPill label="Refund ₹200" surface="card" onPress={() => setLeft((v) => v + rupees(200))} />
        </Row>
      </Card>
    </Section>
  );
}

function pickerWallets(): PickerWallet[] {
  return WALLETS.map((w) => ({ id: w.id, emoji: w.emoji, name: w.name, amount: w.left, noLimit: w.monthly === 0, isOverspent: w.left < 0 }));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (key?: string | null) => (key ? `${Number(key.slice(8))} ${MONTHS[Number(key.slice(5, 7)) - 1]}` : '');

function useRangeDemo() {
  const [start, setStart] = useState<string | null>('2026-11-10');
  const [end, setEnd] = useState<string | null>('2026-11-20');
  const onDayPress = (key: string) => {
    if (!start || end) {
      setStart(key);
      setEnd(null);
    } else if (key < start) {
      setEnd(start);
      setStart(key);
    } else {
      setEnd(key);
    }
  };
  return {
    monthKey: '2026-11',
    monthLabel: 'November 2026',
    start,
    end,
    todayKey: '2026-11-26',
    startLabel: dayLabel(start),
    endLabel: dayLabel(end),
    applyLabel: start && end ? `Show ${dayLabel(start)} – ${dayLabel(end)}` : 'Pick two days',
    canApply: !!start && !!end,
    canGoNext: false,
    onPrevMonth: noop,
    onNextMonth: noop,
    onDayPress,
    onApply: noop,
  };
}

function RangeSheetDemo({ isPresented, onDismiss }: { isPresented: boolean; onDismiss: () => void }) {
  const [preset, setPreset] = useState<DateRangePreset>('thisMonth');
  const calendar = useRangeDemo();
  return (
    <DateRangeSheet
      isPresented={isPresented}
      onDismiss={onDismiss}
      view={preset === 'custom' ? 'calendar' : 'presets'}
      preset={preset}
      onPresetPress={(p) => {
        setPreset(p);
        if (p !== 'custom') onDismiss();
      }}
      {...calendar}
      onApply={() => {
        setPreset('thisMonth');
        onDismiss();
      }}
    />
  );
}

function SheetsSection({ onOpenPicker, onOpenRange }: { onOpenPicker: () => void; onOpenRange: () => void }) {
  const { colors } = useTheme();
  const [preset, setPreset] = useState<DateRangePreset>('lastMonth');
  const [picked, setPicked] = useState('food');
  const [app, setApp] = useState('gpay');
  const calendar = useRangeDemo();
  return (
    <Section title="Sheets · open them, and their content inline">
      <Row wrap>
        <SecondaryPill label="Wallet picker sheet" onPress={onOpenPicker} />
        <SecondaryPill label="Date range sheet" onPress={onOpenRange} />
      </Row>
      <Card surface="sheet">
        <AppText variant="screenTitle" style={{ color: colors.text }}>
          Assign ₹420 to
        </AppText>
        <WalletPickerGrid wallets={pickerWallets()} selectedId={picked} onSelect={setPicked} />
      </Card>
      <Card surface="sheet">
        <AppText variant="screenTitle" style={{ color: colors.text }}>
          Show entries from
        </AppText>
        <DateRangePresets preset={preset} onPresetPress={setPreset} />
      </Card>
      <Card surface="sheet">
        <RangeCalendar {...calendar} />
      </Card>
      <Card surface="sheet">
        <AppText variant="screenTitle" style={{ color: colors.text }}>
          Pay with
        </AppText>
        <UpiAppPicker apps={APPS} selectedId={app} onSelect={setApp} />
      </Card>
    </Section>
  );
}

function UpiSection() {
  const [on, setOn] = useState<Record<string, boolean>>({ gpay: true, phonepe: true, paytm: false, cred: false, bhim: true });
  return (
    <Section title="UPI app rows · default, checked, unchecked">
      <Card>
        {APPS.map((app, i) => (
          <UpiAppRow key={app.id} app={app} checked={!!on[app.id]} isDefault={i === 0} onToggle={() => setOn((s) => ({ ...s, [app.id]: !s[app.id] }))} onDragStart={noop} />
        ))}
      </Card>
    </Section>
  );
}

function FormPickersSection() {
  const [accent, setAccent] = useState<WalletAccent>('lavender');
  return (
    <Section title="Wallet form · emoji circle, swatches">
      <Card>
        <Row>
          <EmojiButton emoji="🍜" onPress={noop} />
          <EmojiButton emoji="☕" variant="compact" onPress={noop} />
        </Row>
        <SwatchRow value={accent} onChange={setAccent} />
      </Card>
    </Section>
  );
}

function StatesSection() {
  return (
    <Section title="Empty, error, loading">
      <EmptyState title="Nothing to review" line="Unmatched bank debits show up here." />
      <EmptyState title="No entries in this range" line="Try a different month." icon={CalendarIcon} neutralIcon />
      <ErrorState onRetry={noop} />
      <LoadingState />
    </Section>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexWrap: 'wrap' },
  card: { padding: 20, gap: 14, position: 'relative' },
  tileRow: { flexDirection: 'row', gap: 12 },
});

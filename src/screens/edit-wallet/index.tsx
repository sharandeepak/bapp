// Edit wallet and New wallet (SPEC.md F7, design `edit`): emoji, name, colour, monthly amount,
// category, Expire or Carry over, "New amount applies from 1 Jan" when the amount changes, and
// Archive with a confirm (never for "Other").
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, PrimaryPill, TextLink } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { BackIcon, InfoIcon } from '@/components/icons';
import { CirclePressable } from '@/components/press-scale';
import { SegmentedControl } from '@/components/segmented-control';
import { Sheet } from '@/components/sheet';
import { ErrorState, LoadingState } from '@/components/states';
import { StickyHeader, useScrolled } from '@/components/sticky-header';
import { TextPillInput } from '@/components/text-pill-input';
import { EmojiCircle, SwatchRow } from '@/components/wallet-form-pickers';
import { useHaptics } from '@/hooks/use-haptics';
import { CATEGORY_OPTIONS, useWalletForm } from '@/hooks/use-wallet-form';
import { useTheme } from '@/theme';

const EMOJIS = ['🍜', '☕', '🛒', '🎬', '🚕', '✈️', '🛍️', '💊', '🏠', '📚', '🎮', '🎁', '🐶', '💡', '🏋️', '🍺', '⛽', '👕', '💇', '🧾', '✨', '🎵', '🍕', '🚌'];

const UNUSED_OPTIONS = [
  { value: 'expire', label: 'Expire' },
  { value: 'carry', label: 'Carry over' },
] as const;

type SubSheet = 'none' | 'emoji' | 'archive';

export function EditWallet({ walletId }: { walletId?: string }) {
  const { colors, type, spacing, size } = useTheme();
  const insets = useSafeAreaInsets();
  const haptics = useHaptics();
  const form = useWalletForm(walletId);
  const [sheet, setSheet] = useState<SubSheet>('none');
  const scroll = useScrolled();

  const back = () => {
    haptics.selection();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const save = async () => {
    haptics.impact('light');
    const outcome = await form.save();
    if (outcome.status === 'created') {
      haptics.notify('success');
      router.replace({ pathname: '/wallet/[id]', params: { id: outcome.id } });
    } else if (outcome.status === 'updated') {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } else if (outcome.status === 'failed') {
      haptics.notify('error');
    }
  };

  const archive = async () => {
    haptics.impact('heavy');
    if (await form.archive()) {
      setSheet('none');
      router.dismissTo('/');
    } else {
      haptics.notify('error');
    }
  };

  const title = form.isNew ? 'New wallet' : 'Edit wallet';

  return (
    <View testID="edit-wallet-screen" style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <StickyHeader scrolled={scroll.scrolled} style={{ paddingHorizontal: spacing.gutter, paddingTop: 8, paddingBottom: spacing.cardGap }}>
        <View style={styles.nav}>
          <IconButton icon={BackIcon} accessibilityLabel="Back" onPress={back} />
          <Text accessibilityRole="header" style={[type.screenTitle, styles.title, { color: colors.text }]}>
            {title}
          </Text>
          <View style={{ width: size.iconButton }} />
        </View>
      </StickyHeader>
      <ScrollView {...scroll.scrollProps} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: spacing.gutter, paddingBottom: insets.bottom + spacing.sectionGap, gap: spacing.cardGap }}>
        {form.state.status === 'loading' ? <LoadingState rows={3} /> : null}
        {form.state.status === 'error' ? <ErrorState title="Couldn't load this wallet" line={form.state.error.message} onRetry={form.retry} /> : null}
        {form.state.status === 'ready' ? (
          <>
            <FormCard>
              <View style={styles.centre}>
                <EmojiCircle
                  emoji={form.fields.icon}
                  onPress={() => {
                    haptics.impact('light');
                    setSheet('emoji');
                  }}
                />
              </View>
              <Field label="Name">
                <TextPillInput value={form.fields.name} onChangeText={form.setName} placeholder="e.g. Coffee" accessibilityLabel="Name" emphasis maxLength={24} testID="wallet-name" />
              </Field>
              <Field label="Colour">
                <SwatchRow
                  value={form.fields.colorKey}
                  onChange={(key) => {
                    haptics.selection();
                    form.setColor(key);
                  }}
                />
              </Field>
              {form.isSystem ? (
                <Field label="Monthly amount">
                  <Text style={[type.body, { color: colors.textMuted }]}>No monthly limit. Other catches anything unassigned.</Text>
                </Field>
              ) : (
                <Field label="Monthly amount">
                  <TextPillInput
                    value={form.fields.amountText}
                    onChangeText={form.setAmountText}
                    prefix="₹"
                    placeholder="0"
                    emphasis
                    keyboardType="number-pad"
                    accessibilityLabel="Monthly amount"
                    error={form.amountError ?? undefined}
                    testID="wallet-amount"
                  />
                </Field>
              )}
              <Field label="Categories">
                <View style={styles.chips}>
                  {CATEGORY_OPTIONS.map((option) => {
                    const selected = form.fields.categoryTag === option.value;
                    return (
                      <WalletChip
                        key={option.value}
                        name={option.label}
                        surface="card"
                        selected={selected}
                        onPress={() => {
                          haptics.selection();
                          form.setCategory(selected ? null : option.value);
                        }}
                      />
                    );
                  })}
                </View>
              </Field>
              <Field label="Unused money">
                <SegmentedControl
                  accessibilityLabel="Unused money"
                  surface="card"
                  options={UNUSED_OPTIONS}
                  value={form.fields.unusedMoney}
                  onChange={(value) => {
                    haptics.selection();
                    form.setUnusedMoney(value);
                  }}
                />
              </Field>
            </FormCard>

            {form.appliesFromLabel ? (
              <View style={styles.note} testID="applies-from">
                <InfoIcon color={colors.textMuted} size={16} />
                <Text style={[type.label, { color: colors.textMuted }]}>{form.appliesFromLabel}</Text>
              </View>
            ) : null}
            {form.saveError ? (
              <Text accessibilityRole="alert" style={[type.label, { color: colors.dangerInk }]}>
                {form.saveError}
              </Text>
            ) : null}
            <PrimaryPill label={form.isNew ? 'Create wallet' : 'Save wallet'} onPress={save} disabled={form.saving} testID="wallet-save" />
            {form.canArchive ? (
              <View style={styles.centre}>
                <TextLink
                  label="Archive wallet"
                  destructive
                  onPress={() => {
                    haptics.impact('light');
                    setSheet('archive');
                  }}
                  testID="wallet-archive"
                />
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <Sheet isPresented={sheet === 'emoji'} onDismiss={() => setSheet('none')} title="Pick an icon">
        <View style={styles.emojiGrid}>
          {EMOJIS.map((emoji) => (
            <EmojiChoice
              key={emoji}
              emoji={emoji}
              selected={form.fields.icon === emoji}
              onPress={() => {
                haptics.selection();
                form.setIcon(emoji);
                setSheet('none');
              }}
            />
          ))}
        </View>
      </Sheet>
      <Sheet
        isPresented={sheet === 'archive'}
        onDismiss={() => setSheet('none')}
        title={`Archive ${form.fields.name.trim() || 'this wallet'}?`}
        subtitle="It stops getting money each month and leaves Home. Its entries stay in Activity."
        testID="archive-sheet"
      >
        {form.archiveError ? (
          <Text accessibilityRole="alert" style={[type.label, { color: colors.dangerInk }]}>
            {form.archiveError}
          </Text>
        ) : null}
        <PrimaryPill label="Archive wallet" onPress={archive} disabled={form.archiving} testID="wallet-archive-confirm" />
        <View style={styles.centre}>
          <TextLink label="Keep it" onPress={() => setSheet('none')} />
        </View>
      </Sheet>
    </View>
  );
}

function FormCard({ children }: { children: ReactNode }) {
  const { colors, radii, spacing } = useTheme();
  return <View style={[styles.card, { backgroundColor: colors.card, borderRadius: radii.card, padding: spacing.cardPadding }]}>{children}</View>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  const { colors, type } = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[type.label, { color: colors.textMuted }]}>{label}</Text>
      {children}
    </View>
  );
}

function EmojiChoice({ emoji, selected, onPress }: { emoji: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <CirclePressable
      accessibilityRole="button"
      accessibilityLabel={emoji}
      aria-selected={selected}
      onPress={onPress}
      style={[styles.emojiChoice, { backgroundColor: selected ? colors.ink : colors.cardAlt }]}
    >
      <Text style={styles.emoji}>{emoji}</Text>
    </CirclePressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  nav: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  title: { flex: 1, textAlign: 'center' },
  centre: { alignItems: 'center' },
  card: { gap: 18 },
  field: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' },
  emojiChoice: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 24, lineHeight: 30 },
});

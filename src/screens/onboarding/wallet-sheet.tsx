// Onboarding wallet sheet, design `onb-2-sheet`: emoji circle and name, accent swatches, monthly
// amount, tag chips, and Expire / Carry over. The draft lives here until "Save wallet".
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { PrimaryPill, TextLink } from '@/components/button';
import { WalletChip } from '@/components/chips';
import { PressScale } from '@/components/press-scale';
import { SegmentedControl } from '@/components/segmented-control';
import { Sheet } from '@/components/sheet';
import { TextPillInput } from '@/components/text-pill-input';
import { EmojiCircle, SwatchRow } from '@/components/wallet-form-pickers';
import { CATEGORY_LABELS, WALLET_EMOJIS, type WalletDraft } from '@/hooks/use-onboarding';
import { size, useTheme } from '@/theme';
import { CATEGORY_TAGS, type UnusedMoney } from '@/types/ledger';

const UNUSED_OPTIONS = [
  { value: 'expire' as UnusedMoney, label: 'Expire' },
  { value: 'carry' as UnusedMoney, label: 'Carry over' },
];

type Props = {
  /** The wallet being edited, or null when the sheet is closed. */
  editing: { index: number | null; draft: WalletDraft } | null;
  /** Returns the message to show, or null when saved. */
  onSave: (index: number | null, draft: WalletDraft) => string | null;
  onRemove?: (index: number) => void;
  canRemove: boolean;
  onClose: () => void;
};

export function WalletSheet({ editing, onSave, onRemove, canRemove, onClose }: Props) {
  // Keep the last opened wallet on screen while the sheet slides away, so its title and form do
  // not blank out mid-dismiss. Each open is a new session, so the form starts from that wallet.
  const [shown, setShown] = useState<{ editing: NonNullable<Props['editing']>; session: number } | null>(null);
  if (editing !== null && editing !== shown?.editing) setShown({ editing, session: (shown?.session ?? 0) + 1 });
  const view = editing ?? shown?.editing ?? null;

  return (
    <Sheet isPresented={editing !== null} onDismiss={onClose} title={view?.index === null ? 'New wallet' : 'Edit wallet'} testID="wallet-sheet">
      {view && shown ? (
        <WalletForm
          key={shown.session}
          initial={view.draft}
          isNew={view.index === null}
          canRemove={canRemove && view.index !== null}
          onSave={(draft) => {
            const message = onSave(view.index, draft);
            if (message === null) onClose();
            return message;
          }}
          onRemove={() => {
            if (view.index !== null) onRemove?.(view.index);
            onClose();
          }}
        />
      ) : null}
    </Sheet>
  );
}

type FormProps = {
  initial: WalletDraft;
  isNew: boolean;
  canRemove: boolean;
  onSave: (draft: WalletDraft) => string | null;
  onRemove: () => void;
};

function WalletForm({ initial, isNew, canRemove, onSave, onRemove }: FormProps) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(initial);
  const [pickingEmoji, setPickingEmoji] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = (patch: Partial<WalletDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  };

  return (
    <View style={styles.form}>
      <View style={styles.nameRow}>
        <EmojiCircle emoji={draft.icon} variant="compact" onPress={() => setPickingEmoji((v) => !v)} />
        <View style={styles.grow}>
          <TextPillInput value={draft.name} onChangeText={(name) => edit({ name })} placeholder="Wallet name" accessibilityLabel="Wallet name" emphasis maxLength={24} testID="wallet-name-input" />
        </View>
      </View>
      {pickingEmoji ? (
        <View style={styles.emojiGrid} accessibilityRole="radiogroup" accessibilityLabel="Icon">
          {WALLET_EMOJIS.map((emoji) => (
            <PressScale
              key={emoji}
              accessibilityRole="radio"
              accessibilityLabel={emoji}
              aria-checked={emoji === draft.icon}
              onPress={() => {
                edit({ icon: emoji });
                setPickingEmoji(false);
              }}
              style={[styles.emojiCell, { backgroundColor: emoji === draft.icon ? colors.ink : colors.cardAlt }]}
            >
              <AppText variant="body" style={styles.emojiText} maxFontSizeMultiplier={1}>{emoji}</AppText>
            </PressScale>
          ))}
        </View>
      ) : null}
      <SwatchRow value={draft.colorKey} onChange={(colorKey) => edit({ colorKey })} />
      <View style={styles.field}>
        <AppText variant="label" style={[styles.fieldLabel, { color: colors.textMuted }]}>Monthly amount</AppText>
        <TextPillInput value={draft.amountText} onChangeText={(amountText) => edit({ amountText })} prefix="₹" keyboardType="decimal-pad" accessibilityLabel="Monthly amount in rupees" testID="wallet-amount-input" />
      </View>
      <View style={styles.chips} accessibilityLabel="Tag">
        {CATEGORY_TAGS.map((tag) => (
          <WalletChip
            key={tag}
            name={CATEGORY_LABELS[tag]}
            selected={draft.categoryTag === tag}
            surface="card"
            onPress={() => edit({ categoryTag: draft.categoryTag === tag ? null : tag })}
            testID={`tag-${tag}`}
          />
        ))}
      </View>
      <View style={styles.field}>
        <AppText variant="label" style={[styles.fieldLabel, { color: colors.textMuted }]}>Unused money</AppText>
        <SegmentedControl options={UNUSED_OPTIONS} value={draft.unusedMoney} onChange={(unusedMoney) => edit({ unusedMoney })} surface="card" accessibilityLabel="Unused money" />
      </View>
      {error ? (
        <AppText variant="label" style={{ color: colors.dangerInk }} accessibilityLiveRegion="polite" testID="wallet-sheet-error">
          {error}
        </AppText>
      ) : null}
      <PrimaryPill label={isNew ? 'Add wallet' : 'Save wallet'} onPress={() => setError(onSave(draft))} testID="wallet-save" />
      {canRemove ? (
        <View style={styles.center}>
          <TextLink label="Remove wallet" destructive onPress={onRemove} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 18 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  grow: { flex: 1 },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emojiCell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  // The emoji sits in a fixed 44 circle, so it keeps its size: callers pass maxFontSizeMultiplier 1.
  emojiText: size.emoji.lg,
  field: { gap: 8 },
  fieldLabel: { paddingLeft: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  center: { alignItems: 'center' },
});

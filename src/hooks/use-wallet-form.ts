import { useState } from 'react';

import { shortDateOf } from '@/lib/labels';
import { amountInputOf, parseAmountInput } from '@/lib/money';
import { nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import { CATEGORY_LABELS } from '@/services/wallet-setup';
import type { WalletView } from '@/services/wallet-service';
import { CATEGORY_TAGS, type CategoryTag, type UnusedMoney, type WalletColorKey, type WalletInput } from '@/types/ledger';

import { useAction } from './use-action';
import { onLedgerChange, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';
import { useWalletActions } from './use-wallets';

export type WalletFields = {
  icon: string;
  name: string;
  colorKey: WalletColorKey;
  /** Typed rupees. */
  amountText: string;
  categoryTag: CategoryTag | null;
  unusedMoney: UnusedMoney;
};

const NEW_WALLET: WalletFields = { icon: '✨', name: '', colorKey: 'coral', amountText: '', categoryTag: null, unusedMoney: 'expire' };

export const CATEGORY_OPTIONS: readonly { value: CategoryTag; label: string }[] = CATEGORY_TAGS.map((tag) => ({ value: tag, label: CATEGORY_LABELS[tag] }));

const fieldsOf = (w: WalletView): WalletFields => ({
  icon: w.icon,
  name: w.name,
  colorKey: w.colorKey,
  amountText: w.monthlyAmount > 0 ? amountInputOf(w.monthlyAmount) : '',
  categoryTag: w.categoryTag,
  unusedMoney: w.unusedMoney,
});

export type SaveOutcome = { status: 'created'; id: string } | { status: 'updated' } | { status: 'invalid' } | { status: 'failed' } | { status: 'busy' };

/**
 * Edit wallet and New wallet (SPEC.md F7, design `edit`). Edit mode loads the wallet and keeps the
 * typed fields; `appliesFromLabel` shows "New amount applies from 1 Jan" once the monthly amount
 * differs from the saved one (A12). "Other" keeps no monthly amount and cannot be archived.
 */
export function useWalletForm(walletId?: string) {
  // New wallet: nothing to load, so no read of a wallet that cannot exist.
  const wallet = useServiceQuery(`wallet-form:${walletId ?? 'new'}`, (s) => (walletId ? s.wallets.get(walletId) : Promise.resolve(null)), { events: onLedgerChange });
  const actions = useWalletActions();
  const { wallets } = useServices();
  // Resolves true on success: the archive write itself resolves void.
  const archiveAction = useAction(async (id: string) => (await wallets.archive(id), true as const));
  const [fields, setFields] = useState<WalletFields | null>(walletId ? null : NEW_WALLET);
  const [amountError, setAmountError] = useState<string | null>(null);

  const loaded = walletId ? (wallet.state.status === 'ready' ? wallet.state.data : null) : null;
  // Fill the form once, when the wallet first loads. Later re-reads keep what the person typed.
  if (walletId && loaded && fields === null) setFields(fieldsOf(loaded));

  const isSystem = loaded?.isSystem ?? false;
  const current = fields ?? NEW_WALLET;
  const typedAmount = parseAmountInput(current.amountText);
  const nextCredit = periodStart(nextPeriodKey(periodKeyOf(new Date().toISOString())));
  const amountChanged = loaded !== null && !isSystem && typedAmount !== null && typedAmount > 0 && typedAmount !== loaded.monthlyAmount;

  const update = <K extends keyof WalletFields>(key: K, value: WalletFields[K]) => {
    setFields((f) => ({ ...(f ?? NEW_WALLET), [key]: value }));
    if (key === 'amountText') setAmountError(null);
    actions.create.reset();
    actions.update.reset();
  };

  const save = async (): Promise<SaveOutcome> => {
    // A second tap while the first save runs writes nothing; the first tap's outcome drives the screen.
    if (actions.create.isRunning() || actions.update.isRunning()) return { status: 'busy' };
    const monthlyAmount = isSystem ? 0 : typedAmount;
    if (monthlyAmount === null || (!isSystem && monthlyAmount <= 0)) {
      setAmountError('Enter a monthly amount');
      return { status: 'invalid' };
    }
    const input: WalletInput = { name: current.name, icon: current.icon, colorKey: current.colorKey, categoryTag: current.categoryTag, monthlyAmount, unusedMoney: current.unusedMoney };
    if (walletId) {
      const result = await actions.update.run(walletId, input);
      return result ? { status: 'updated' } : { status: 'failed' };
    }
    const created = await actions.create.run(input);
    return created ? { status: 'created', id: created.id } : { status: 'failed' };
  };

  const archive = async () => {
    if (!walletId || isSystem) return false;
    return (await archiveAction.run(walletId)) === true;
  };

  const loadState: { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready' } = !walletId
    ? { status: 'ready' }
    : wallet.state.status === 'ready'
      ? { status: 'ready' }
      : wallet.state;

  const saveState = walletId ? actions.update.state : actions.create.state;

  return {
    isNew: !walletId,
    isSystem,
    canArchive: !!walletId && !isSystem && loaded?.archivedAt === null,
    state: loadState,
    retry: wallet.retry,
    fields: current,
    setIcon: (icon: string) => update('icon', icon),
    setName: (name: string) => update('name', name),
    setColor: (colorKey: WalletColorKey) => update('colorKey', colorKey),
    setAmountText: (text: string) => update('amountText', text),
    setCategory: (tag: CategoryTag | null) => update('categoryTag', tag),
    setUnusedMoney: (value: UnusedMoney) => update('unusedMoney', value),
    amountError,
    /** "New amount applies from 1 Jan", while the typed amount differs from the saved one. */
    appliesFromLabel: amountChanged ? `New amount applies from ${shortDateOf(nextCredit)}` : null,
    saving: saveState.status === 'running',
    /** True from a save tap until it settles, before the screen re-renders. Check it before a tap's haptic. */
    isSaving: () => actions.create.isRunning() || actions.update.isRunning(),
    saveError: saveState.status === 'error' ? saveState.error.message : null,
    archiving: archiveAction.state.status === 'running',
    archiveError: archiveAction.state.status === 'error' ? archiveAction.state.error.message : null,
    save,
    archive,
    /** True from the archive tap until it settles, before the screen re-renders. */
    isArchiving: archiveAction.isRunning,
  };
}

import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { AddExpenseInput, EntryFilter, EntryRow, FlowTotals } from '@/services/ledger-service';

import { useAction } from './use-action';
import { useAppEvents } from './use-app-events';
import { onLedgerChange, toError, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

export type { AddExpenseInput, AddExpenseResult, DateRange, EntryActions, EntryDetail, EntryFilter, EntryRow, EntryTag, FlowTotals } from '@/services/ledger-service';

export type EntriesState =
  | { status: 'loading' }
  | { status: 'ready'; items: EntryRow[]; totals: FlowTotals; hasMore: boolean; loadingMore: boolean; loadMoreError: Error | null }
  | { status: 'error'; error: Error };

/**
 * Wallet detail and Activity list (SPEC.md F4, section 3): rows newest first, 50 a page, with total in
 * and out for the range. Omit `walletId` for every wallet. `loadMore` fetches the next page on scroll.
 * Re-reads from the first page after any write.
 */
export function useEntries(filter: EntryFilter) {
  const { ledger } = useServices();
  const key = JSON.stringify(filter);
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<EntriesState>({ status: 'loading' });
  const [cursor, setCursor] = useState<string | null>(null);
  // Bumped on every first-page read, so a page that lands after a filter change or reload is dropped.
  const generation = useRef(0);

  const readFirst = useEffectEvent(() => Promise.all([ledger.listEntries(filter), ledger.flowTotals(filter)]));

  useEffect(() => {
    let active = true;
    generation.current += 1;
    readFirst().then(
      ([page, totals]) => {
        if (!active) return;
        setCursor(page.nextCursor);
        setState({ status: 'ready', items: page.items, totals, hasMore: page.nextCursor !== null, loadingMore: false, loadMoreError: null });
      },
      (error: unknown) => active && setState({ status: 'error', error: toError(error) }),
    );
    return () => {
      active = false;
    };
  }, [key, version]);

  useAppEvents((event) => {
    if (onLedgerChange(event)) setVersion((n) => n + 1);
  });

  const loadMore = async () => {
    if (state.status !== 'ready' || state.loadingMore || cursor === null) return;
    const startedIn = generation.current;
    setState({ ...state, loadingMore: true, loadMoreError: null });
    try {
      const page = await ledger.listEntries(filter, cursor);
      if (startedIn !== generation.current) return;
      setCursor(page.nextCursor);
      setState((s) => (s.status === 'ready' ? { ...s, items: [...s.items, ...page.items], hasMore: page.nextCursor !== null, loadingMore: false } : s));
    } catch (error) {
      if (startedIn !== generation.current) return;
      setState((s) => (s.status === 'ready' ? { ...s, loadingMore: false, loadMoreError: toError(error) } : s));
    }
  };

  const retry = () => {
    setState({ status: 'loading' });
    setVersion((n) => n + 1);
  };

  return { state, loadMore, retry };
}

/**
 * Entry detail (SPEC.md F5). `data`: `EntryDetail` with the row, its wallet and which actions apply.
 * Actions: `cancel` (pending), `refund` and `move` (confirmed debit), `remove` (manual entry, soft delete).
 */
export function useEntry(id: string) {
  const { ledger } = useServices();
  const query = useServiceQuery(`entry:${id}`, (s) => s.ledger.getEntry(id), { events: onLedgerChange });
  return {
    ...query,
    cancel: useAction(() => ledger.cancelPending(id)),
    refund: useAction(() => ledger.markRefunded(id)),
    move: useAction((walletId: string) => ledger.moveToWallet(id, walletId)),
    remove: useAction(() => ledger.deleteManual(id)),
  };
}

/**
 * Pending banner (SPEC.md section 5) on Home or one wallet. `data`: pending `EntryRow[]`, oldest first.
 * `cancel.run(id)` cancels one and returns the money.
 */
export function usePendingEntries(walletId?: string) {
  const { ledger } = useServices();
  const query = useServiceQuery(`pending:${walletId ?? '*'}`, (s) => s.ledger.listPending(walletId), { events: onLedgerChange });
  return { ...query, cancel: useAction((id: string) => ledger.cancelPending(id)) };
}

/**
 * Add expense (SPEC.md F6). `run` resolves `{ status: 'added', entry }` or
 * `{ status: 'not-enough', available, shortfall }` for the not-enough sheet; call again with
 * `payAnyway: true` to save it as an overspend.
 */
export function useAddExpense() {
  const { ledger } = useServices();
  return useAction((input: AddExpenseInput) => ledger.addExpense(input));
}

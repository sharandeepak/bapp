import { useEffect, useState } from 'react';

import { type KeypadKey, nextAmountText } from '@/lib/keypad';
import type { AppEvent } from '@/services/events';
import { canPrefill, type PaymentSetup, type PayWallet, prefillFillsAmount, type PrefillInput, QR_ERROR_MESSAGES, quoteWallet, UPI_APP_NAMES } from '@/services/payment-service';
import type { Paise } from '@/types/ledger';
import type { ParsedQr } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import { createHoldGate, missingField, type PayAmount, type PayField, readPayAmount, selectPayWallet, shownRead, visibleWallets, type WalletLine, walletLine } from './pay-wallet';
import { useHaptics } from './use-haptics';
import { toError, useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

/**
 * SPEC.md section 4 step 4: how long the opening overlay shows before an app that cannot take the
 * amount opens ("Scan the QR again in Paytm and pay ₹200"). An app that takes it opens at once.
 */
const OPENING_MS = 1000;

/** Balances on the tiles change after any entry or wallet write. */
const onBalanceChange = (event: AppEvent) => event.type === 'entries-changed' || event.type === 'wallets-changed';

export type PayPhase =
  | { name: 'editing' }
  /** Writing the hold. A second tap is ignored. */
  | { name: 'saving' }
  /** F2 not-enough sheet: "Not enough in Food. You're ₹160 short." Pick another wallet or Pay anyway. */
  | { name: 'not-enough'; walletName: string; shortfall: Paise }
  /**
   * The hold exists and the app is opening. `prefill` is what to fill in, or null for an app you scan
   * in again. `fillsAmount` is false when you still have to enter the amount there (a scan, or a
   * signed QR sent to GPay unchanged): the `pay-opening` overlay then says so for `OPENING_MS`.
   */
  | { name: 'opening'; app: UpiAppId | null; prefill: PrefillInput | null; fillsAmount: boolean }
  /** The UPI app opened. The SMS matcher takes it from here. */
  | { name: 'opened' }
  /** The hold exists but the app could not open: "Open GPay yourself and scan the QR". */
  | { name: 'open-failed'; message: string }
  /** The hold was not written (database error). Nothing was saved; Pay can be tapped again. */
  | { name: 'failed'; message: string };

export type AmountField = PayAmount & {
  /** Keypad text, such as "200.5". Empty when the shop set the amount. */
  text: string;
  /** Amount set by the shop (`am` in the QR). The keypad hides. */
  locked: boolean;
};

export type PayWalletTile = Pick<PayWallet, 'id' | 'name' | 'icon' | 'colorKey'> & { line: WalletLine };

/** From the QR, so unverified. `upiId` is null when it is already shown as the name. */
export type Payee = { name: string; upiId: string | null };

export type PayView = {
  amount: AmountField;
  /** Every active wallet in sort order, for the "Pay from" sheet. */
  wallets: PayWalletTile[];
  /** The tiles on the screen: all of `wallets`, or five of them with `moreWallets` behind "All wallets". */
  tiles: PayWalletTile[];
  moreWallets: number;
  selected: PayWalletTile | null;
  /** The selected wallet is the guess from the shop's brand or category: "Suggested for this shop". */
  isSuggested: boolean;
  /** Pay was tapped with this still missing: "Enter an amount first". Clears once it is filled in. */
  nudge: PayField | null;
  note: string;
  /** The app named on the Pay button, chosen for this payment or the preferred one. */
  app: UpiAppId | null;
  appName: string | null;
  apps: { id: UpiAppId; name: string }[];
  /** `app` takes neither a link nor an image (Paytm, PhonePe), so you scan the shop's QR again there. */
  scanAgain: boolean;
  /** Amount valid and a wallet selected. Not-enough still allows Pay: the sheet decides. */
  canPay: boolean;
  /** From the tap on Pay until the UPI app opens. Leaving the screen now would keep the hold but never open the app. */
  isLeaving: boolean;
  phase: PayPhase;
};

export type PayState = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: PayView };

const payeeOf = (qr: ParsedQr): Payee => (qr.payeeName ? { name: qr.payeeName, upiId: qr.payeeUpiId } : { name: qr.payeeUpiId, upiId: null });

/**
 * State and actions for the Pay screen, the not-enough sheet, the app picker sheet and the opening
 * overlay (SPEC.md section 4, F2). `raw` comes from the Scan route: the scanned string byte for byte, or the link built from a typed UPI ID.
 * Haptics (section 9): selection for keypad keys, wallets and the app picker, light impact when the
 * hold is made, warning for a tap on Pay with something missing, the not-enough sheet and "Pay
 * anyway", error when saving fails.
 */
export function usePay(raw: string) {
  const { payments } = useServices();
  const haptics = useHaptics();

  // Parse and load wallets. A write elsewhere re-reads balances without resetting the person's choices.
  const query = useServiceQuery(
    `pay:${raw}`,
    async (s): Promise<{ qr: ParsedQr; setup: PaymentSetup } | null> => {
      const parsed = s.payments.parseQr(raw);
      // An invalid QR is shown from `parsed` below; there is nothing to load.
      return parsed.ok ? { qr: parsed.qr, setup: await s.payments.prepare(parsed.qr) } : null;
    },
    { events: onBalanceChange },
  );
  const [amountText, setAmountText] = useState('');
  /** The wallet the person tapped. Until then, and when it is no longer active, the suggestion is selected. */
  const [pickedWalletId, setPickedWalletId] = useState<string | null>(null);
  /** The first read's suggestion (`undefined` until it lands), so a re-read never moves the selection. */
  const [preselectedId, setPreselectedId] = useState<string | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [chosenApp, setChosenApp] = useState<UpiAppId | null>(null);
  const [phase, setPhase] = useState<PayPhase>({ name: 'editing' });
  /** What was missing at the last tap on Pay. */
  const [nudged, setNudged] = useState<PayField | null>(null);
  /** The read the person paid from, from the tap on Pay on. Null again when nothing was saved. */
  const [paidFrom, setPaidFrom] = useState<{ qr: ParsedQr; setup: PaymentSetup } | null>(null);
  // One gate for the screen's life: it must hold before React re-renders with the `saving` phase.
  const [hold] = useState(createHoldGate);

  const load = shownRead(query.state, paidFrom);
  const ready = load.status === 'ready' ? load.data : null;
  if (ready && preselectedId === undefined) setPreselectedId(ready.setup.suggestion?.walletId ?? null);
  const app = chosenApp ?? ready?.setup.app ?? null;
  const parsed = payments.parseQr(raw);

  // An app that takes the amount opens at once. For the others the overlay says what to do there first.
  useEffect(() => {
    if (phase.name !== 'opening') return;
    let active = true;
    const timer = setTimeout(
      () => {
        payments
          .openUpiApp(phase.app ?? undefined, phase.prefill ?? undefined)
          .then((result) => active && setPhase(result.opened ? { name: 'opened' } : { name: 'open-failed', message: result.message }))
          .catch((error: Error) => active && setPhase({ name: 'open-failed', message: error.message }));
      },
      phase.fillsAmount ? 0 : OPENING_MS,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phase, payments]);

  const shopAmount = parsed.ok ? parsed.qr.amount : null;
  const amount: AmountField =
    shopAmount !== null ? { text: '', value: shopAmount, locked: true, error: null } : { text: amountText, locked: false, ...readPayAmount(amountText) };
  const wallets = ready?.setup.wallets ?? [];
  const walletIds = wallets.map((w) => w.id);
  const { walletId, suggested } = selectPayWallet({
    walletIds,
    pickedId: pickedWalletId,
    preselectedId: preselectedId ?? null,
    suggestedId: ready?.setup.suggestion?.walletId ?? null,
  });
  const missing = missingField(amount, walletId);

  let state: PayState;
  if (!parsed.ok) state = { status: 'error', error: new Error(QR_ERROR_MESSAGES[parsed.error]) };
  else if (load.status === 'error') state = { status: 'error', error: load.error };
  else if (!ready) state = { status: 'loading' };
  else {
    const { setup } = ready;
    const tiles = wallets.map((w): PayWalletTile => ({ id: w.id, name: w.name, icon: w.icon, colorKey: w.colorKey, line: walletLine(quoteWallet(w, amount.value)) }));
    const { shown, more } = visibleWallets(walletIds, walletId);
    state = {
      status: 'ready',
      view: {
        amount,
        wallets: tiles,
        tiles: shown.flatMap((id) => tiles.find((t) => t.id === id) ?? []),
        moreWallets: more,
        selected: tiles.find((t) => t.id === walletId) ?? null,
        isSuggested: suggested,
        nudge: nudged === missing ? missing : null,
        note,
        app,
        appName: app ? UPI_APP_NAMES[app] : null,
        apps: setup.apps.map((id) => ({ id, name: UPI_APP_NAMES[id] })),
        scanAgain: app !== null && !canPrefill(app),
        canPay: missing === null,
        isLeaving: phase.name === 'saving' || phase.name === 'opening',
        phase,
      },
    };
  }

  const start = async (payAnyway: boolean) => {
    if (!ready || hold.isLocked()) return;
    if (missing !== null || walletId === null || amount.value === null) {
      setNudged(missing);
      void haptics.notify('warning');
      return;
    }
    const { qr } = ready;
    const payment = { qr, amount: amount.value, note };
    if (payAnyway) void haptics.notify('warning');
    setPhase({ name: 'saving' });
    setPaidFrom(ready);
    try {
      // Worked out before the hold, so nothing after the hold can fail and offer Pay again.
      const prefill = canPrefill(app) ? payment : null;
      const fillsAmount = prefill !== null && prefillFillsAmount(app, prefill);
      const result = await hold.run(() => payments.startPayment({ ...payment, walletId, payAnyway }));
      if (result === null) return;
      if (result.status === 'not-enough') {
        setPaidFrom(null);
        setPhase({ name: 'not-enough', walletName: result.walletName, shortfall: result.shortfall });
        void haptics.notify('warning');
        return;
      }
      if (!payAnyway) void haptics.impact('light');
      setPhase({ name: 'opening', app, prefill, fillsAmount });
    } catch (error) {
      setPaidFrom(null);
      setPhase({ name: 'failed', message: toError(error).message });
      void haptics.notify('error');
    }
  };

  return {
    state,
    /** Known before the wallets load. Null for a QR that does not parse. */
    payee: parsed.ok ? payeeOf(parsed.qr) : null,
    retry: query.retry,
    // From the tap on Pay these four are ignored, so the hold, the overlay and the opened app agree.
    /** One keypad key. Ignored when the shop set the amount. */
    pressKey: (key: KeypadKey) => {
      if (amount.locked || hold.isLocked()) return;
      setAmountText((text) => nextAmountText(text, key));
      setNudged(null);
      void haptics.selection();
    },
    /** Selects the wallet to pay from. It never starts the payment. */
    selectWallet: (id: string) => {
      if (hold.isLocked()) return;
      setNudged(null);
      if (id === walletId) return;
      setPickedWalletId(id);
      void haptics.selection();
    },
    setNote: (text: string) => {
      if (!hold.isLocked()) setNote(text);
    },
    /** The chevron's "Pay with" sheet: switches app for this payment only. */
    chooseApp: (id: UpiAppId) => {
      if (hold.isLocked()) return;
      setChosenApp(id);
      void haptics.selection();
    },
    /**
     * "Pay ₹200 with GPay": makes the hold, then opens the app with the payee and amount filled in, or
     * to scan for an app that takes neither. With something missing it only sets `nudge`. Ignored once a hold exists for this screen.
     */
    pay: () => (phase.name === 'not-enough' ? Promise.resolve() : start(false)),
    /** Not-enough sheet "Pay anyway": records an overspend (SPEC.md A6) and opens the app. */
    payAnyway: () => (phase.name === 'not-enough' ? start(true) : Promise.resolve()),
    /** Not-enough sheet "Pick another wallet", or dismissing it. Does nothing once a hold exists. */
    backToEditing: () => {
      // The sheet can report its own closing after "Pay anyway": that must not cancel the hand-off.
      if (!hold.isLocked() && (phase.name === 'not-enough' || phase.name === 'failed')) setPhase({ name: 'editing' });
    },
  };
}

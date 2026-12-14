import { useEffect, useRef, useState } from 'react';

import { formatINR, parseAmountInput, UPI_LIMIT } from '@/lib/money';
import type { SuggestionReason } from '@/services/categories';
import type { AppEvent } from '@/services/events';
import { canPrefill, prefillFillsAmount, QR_ERROR_MESSAGES, UPI_APP_NAMES, type PaymentQuote, type PaymentSetup, type PrefillInput, type WalletChip } from '@/services/payment-service';
import type { Paise } from '@/types/ledger';
import type { ParsedQr } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import { selectPayWallet } from './pay-wallet';
import { useHaptics } from './use-haptics';
import { useServiceQuery } from './use-service-query';
import { useServices } from './use-services';

/** SPEC.md section 4 step 4.3: "Opening CRED with ₹200 filled in" (or "Scan the QR in GPay and pay ₹200") shows for about a second before the app opens. */
export const OPENING_MS = 1000;

/** Balances on the chips change after any entry or wallet write. */
const onBalanceChange = (event: AppEvent) => event.type === 'entries-changed' || event.type === 'wallets-changed';

/**
 * How the payment leaves the app once the hold exists (SPEC.md section 4). `prefill` opens the UPI
 * app with the payee and amount filled in, `scan` opens it to scan the shop's QR again, `share`
 * shares the QR image.
 */
type HandOff = 'prefill' | 'scan' | 'share';

export type PayPhase =
  | { name: 'editing' }
  /** Writing the hold. The Pay button shows progress and ignores taps. */
  | { name: 'saving' }
  /** F2 not-enough sheet: "Not enough in Food. You're ₹160 short." Cancel or Pay anyway. */
  | { name: 'not-enough'; walletName: string; shortfall: Paise }
  /**
   * The `pay-opening` overlay. The hold exists; the app opens after `OPENING_MS`. `prefill` is set for
   * "Prefilled". `fillsAmount` is false when the app will open without the amount (a signed QR sent
   * to GPay unchanged), so the overlay must not say "with ₹200 filled in".
   */
  | { name: 'opening'; app: UpiAppId | null; appName: string | null; prefill: PrefillInput | null; fillsAmount: boolean }
  /** The UPI app opened, with the amount filled in when `prefilled`. The SMS matcher takes it from here. */
  | { name: 'opened'; app: UpiAppId; prefilled: boolean }
  /** The hold exists but the app could not open: "Open GPay yourself and scan the QR". */
  | { name: 'open-failed'; message: string }
  /** The hold exists and the share sheet was shown, or the share failed (`shared: false`): open the app yourself. */
  | { name: 'shared'; shared: boolean }
  /** The hold was not written (database error). Nothing was saved; Pay can be tapped again. */
  | { name: 'failed'; message: string };

export type AmountField = {
  text: string;
  /** Paise, or null while empty or not a number. */
  value: Paise | null;
  /** Amount set by the shop (`am` in the QR). The input is read-only. */
  locked: boolean;
  /** "Amount above UPI limit", or "Enter a valid amount". Null while empty or valid. */
  error: string | null;
};

export type PayView = {
  qr: ParsedQr;
  merchant: { name: string; upiId: string; initials: string };
  amount: AmountField;
  wallets: WalletChip[];
  selectedWalletId: string | null;
  /** Why the selected wallet was preselected. Null once the person picks a chip. */
  suggestionReason: SuggestionReason | null;
  /** For the selected wallet and typed amount: "₹800 left after this", or the shortfall. */
  quote: PaymentQuote | null;
  note: string;
  /** design/README.md: "Remember ... for this merchant", checked by default. */
  remember: boolean;
  /** The app named on the Pay button, chosen for this payment or the preferred one. */
  app: UpiAppId | null;
  /**
   * Pay opens `app` with the amount filled in: by link for CRED and BHIM, by a QR image for GPay.
   * False for Paytm and PhonePe, which take neither: Pay opens them to scan, and "Scan instead" hides.
   */
  prefill: boolean;
  appName: string | null;
  apps: { id: UpiAppId; name: string }[];
  /** Show "Share QR instead". False on web, where no share sheet exists. */
  canShare: boolean;
  /** The hold was saved but "Remember for this merchant" could not be saved. The screen says so; the payment goes on. */
  rememberFailed: boolean;
  /** Amount valid and a wallet selected. Not-enough still allows Pay: the sheet decides. */
  canPay: boolean;
  phase: PayPhase;
};

export type PayState = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; view: PayView };

function initialsOf(name: string): string {
  const words = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

function readAmount(text: string, locked: boolean): AmountField {
  const value = parseAmountInput(text);
  const error = text.trim() === '' ? null : value === null ? 'Enter a valid amount' : value > UPI_LIMIT ? QR_ERROR_MESSAGES.over_limit : null;
  return { text, value, locked, error };
}

/**
 * State and actions for the Pay screen, the not-enough sheet, the app picker sheet and the opening
 * overlay (SPEC.md section 4, F2). `raw` comes from the Scan route: the scanned string byte for byte, or the link built from a typed UPI ID.
 * Haptics (section 9): light impact when the hold is made, warning for the not-enough sheet and for
 * "Pay anyway", selection for chips, the checkbox and the app picker, error when saving fails.
 */
export function usePay(raw: string) {
  const { payments } = useServices();
  const haptics = useHaptics();

  // Parse and load chips. A write elsewhere re-reads balances without resetting the person's choices.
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
  /** The chip the person tapped. Until then, and when it is no longer a chip, the suggestion is selected. */
  const [pickedWalletId, setPickedWalletId] = useState<string | null>(null);
  /** The first read's suggestion (`undefined` until it lands), so a re-read never moves the selection. */
  const [preselectedId, setPreselectedId] = useState<string | null | undefined>(undefined);
  const [note, setNote] = useState('');
  const [remember, setRemember] = useState(true);
  const [chosenApp, setChosenApp] = useState<UpiAppId | null>(null);
  const [phase, setPhase] = useState<PayPhase>({ name: 'editing' });
  const [handOff, setHandOff] = useState<HandOff>('prefill');
  const [rememberFailed, setRememberFailed] = useState(false);
  // One hold per tap: blocks a second tap before React re-renders with the `saving` phase.
  const inFlight = useRef(false);

  const load = query.state;
  const ready = load.status === 'ready' ? load.data : null;
  if (ready && preselectedId === undefined) setPreselectedId(ready.setup.suggestion?.walletId ?? null);
  const app = chosenApp ?? ready?.setup.app ?? null;
  const parsed = payments.parseQr(raw);

  // The opening overlay shows for about a second, then the hand-off runs.
  const openingPrefill = phase.name === 'opening' ? phase.prefill : null;
  useEffect(() => {
    if (phase.name !== 'opening') return;
    let active = true;
    const timer = setTimeout(() => {
      payments
        .openUpiApp(app ?? undefined, openingPrefill ?? undefined)
        .then((result) => {
          if (!active) return;
          setPhase(result.opened ? { name: 'opened', app: result.app, prefilled: result.prefilled } : { name: 'open-failed', message: result.message });
        })
        .catch((error: Error) => active && setPhase({ name: 'open-failed', message: error.message }));
    }, OPENING_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phase.name, payments, app, openingPrefill]);

  const shopAmount = parsed.ok ? parsed.qr.amount : null;
  // A shop-set amount fills the read-only field.
  const amount: AmountField =
    shopAmount !== null ? { text: formatINR(shopAmount).replace('₹', ''), value: shopAmount, locked: true, error: null } : readAmount(amountText, false);
  const wallets = ready?.setup.wallets ?? [];
  const { walletId, picked, suggested } = selectPayWallet({
    chipIds: wallets.map((w) => w.id),
    pickedId: pickedWalletId,
    preselectedId: preselectedId ?? null,
    suggestedId: ready?.setup.suggestion?.walletId ?? null,
  });
  const selected = wallets.find((w) => w.id === walletId) ?? null;
  const canPay = selected !== null && amount.value !== null && amount.value > 0 && amount.error === null;

  let state: PayState;
  if (!parsed.ok) state = { status: 'error', error: new Error(QR_ERROR_MESSAGES[parsed.error]) };
  else if (load.status === 'error') state = { status: 'error', error: load.error };
  else if (!ready) state = { status: 'loading' };
  else {
    const { qr, setup } = ready;
    const merchantName = qr.payeeName ?? qr.payeeUpiId;
    state = {
      status: 'ready',
      view: {
        qr,
        merchant: { name: merchantName, upiId: qr.payeeUpiId, initials: initialsOf(merchantName) },
        amount,
        wallets: setup.wallets,
        selectedWalletId: selected?.id ?? null,
        suggestionReason: !picked && suggested ? (setup.suggestion?.reason ?? null) : null,
        quote: selected ? payments.quote(selected.available, amount.value) : null,
        note,
        remember,
        app,
        appName: app ? UPI_APP_NAMES[app] : null,
        prefill: canPrefill(app),
        apps: setup.apps.map((id) => ({ id, name: UPI_APP_NAMES[id] })),
        canShare: setup.canShare,
        rememberFailed,
        canPay,
        phase,
      },
    };
  }

  // A hold exists from `opening` on, so Pay must not make a second one. `failed` wrote nothing and may retry.
  const canStart = phase.name === 'editing' || phase.name === 'failed' || phase.name === 'not-enough';

  const start = async (payAnyway: boolean, via: HandOff) => {
    if (!ready || !canPay || !selected || amount.value === null || !canStart || inFlight.current) return;
    if (via === 'share' && !ready.setup.canShare) return;
    const { qr } = ready;
    inFlight.current = true;
    setHandOff(via);
    setPhase({ name: 'saving' });
    try {
      const result = await payments.startPayment({ qr, walletId: selected.id, amount: amount.value, note, remember, payAnyway });
      if (result.status === 'not-enough') {
        setPhase({ name: 'not-enough', walletName: result.walletName, shortfall: result.shortfall });
        void haptics.notify('warning');
        return;
      }
      setRememberFailed(remember && !result.memorySaved);
      if (!payAnyway) void haptics.impact('light');
      if (via === 'share') {
        // The hold is saved either way. A share failure only means the person opens their app themselves.
        const { shared } = await payments.shareQr(qr).catch(() => ({ shared: false }));
        setPhase({ name: 'shared', shared });
        return;
      }
      const prefill = via === 'prefill' ? { qr, amount: amount.value, note } : null;
      setPhase({ name: 'opening', app, appName: app ? UPI_APP_NAMES[app] : null, prefill, fillsAmount: prefill !== null && prefillFillsAmount(app, prefill) });
    } catch (error) {
      setPhase({ name: 'failed', message: (error as Error).message });
      void haptics.notify('error');
    } finally {
      inFlight.current = false;
    }
  };

  return {
    state,
    retry: query.retry,
    /** Ignored when the shop set the amount. */
    setAmountText: (text: string) => {
      if (!amount.locked) setAmountText(text);
    },
    selectWallet: (id: string) => {
      if (id === walletId) return;
      setPickedWalletId(id);
      void haptics.selection();
    },
    setNote,
    setRemember: (value: boolean) => {
      setRemember(value);
      void haptics.selection();
    },
    /** The chevron's "Pay with" sheet: switches app for this payment only. */
    chooseApp: (id: UpiAppId) => {
      setChosenApp(id);
      void haptics.selection();
    },
    /** "Pay ₹200 with CRED": opens the app with the payee and amount filled in, or to scan for an app that refuses links. Ignored once a hold exists for this screen. */
    pay: () => (phase.name === 'not-enough' ? Promise.resolve() : start(false, canPrefill(app) ? 'prefill' : 'scan')),
    /** "Scan in GPay instead": makes the same hold, then opens the app to scan the shop's QR there. */
    scanInstead: () => (phase.name === 'not-enough' ? Promise.resolve() : start(false, 'scan')),
    /** "Share QR instead": makes the same hold, then shares the QR image instead of opening the app. Ignored when `canShare` is false. */
    shareInstead: () => (phase.name === 'not-enough' ? Promise.resolve() : start(false, 'share')),
    /** Not-enough sheet "Pay anyway": records an overspend (SPEC.md A6) and continues the same hand-off. */
    payAnyway: () => {
      if (phase.name !== 'not-enough') return Promise.resolve();
      void haptics.notify('warning');
      return start(true, handOff);
    },
    /** Not-enough sheet "Cancel", or dismissing a save error. Does nothing once a hold exists. */
    backToEditing: () => {
      if (phase.name === 'not-enough' || phase.name === 'failed') setPhase({ name: 'editing' });
    },
  };
}

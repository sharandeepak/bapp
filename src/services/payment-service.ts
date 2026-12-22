import { UPI_LIMIT } from '@/lib/money';
import { periodKeyOf } from '@/lib/period';
import type { PermissionState } from '@/types/device';
import type { Paise, Wallet } from '@/types/ledger';
import type { ParsedQr, QrParseError } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import { walletBalance } from './balance';
import { suggest, type Suggestion } from './payee';
import type { Repositories, ServiceDeps } from './index';
import { LedgerWrites, spendCheck } from './ledger-writes';
import { parseUpiQr, prefillQrText, prefillQuery, type QrParseResult } from './upi-qr';

/** Display names for the hand-off copy ("Pay ₹200 with GPay", "Open GPay yourself"). */
export const UPI_APP_NAMES: Record<UpiAppId, string> = {
  gpay: 'GPay',
  phonepe: 'PhonePe',
  paytm: 'Paytm',
  cred: 'CRED',
  bhim: 'BHIM',
};

/**
 * SPEC.md section 4: how "Pay" fills in the amount for each UPI app, tested on a phone.
 * - `link`: CRED and BHIM open their payment screen from a `upi://pay` link.
 * - `image`: GPay refuses a link from another app ("You have exceeded the bank limit", whatever the
 *   balance) but opens its payment screen from a QR image sent to it, so the amount goes in the QR.
 * - `scan`: Paytm refuses links ("UPI risk policy") and takes no image; PhonePe refuses links and
 *   treats an image as a chat message. They open on their home screen and you scan the QR there.
 */
export const PREFILL_MODE: Record<UpiAppId, 'link' | 'image' | 'scan'> = {
  cred: 'link',
  bhim: 'link',
  gpay: 'image',
  paytm: 'scan',
  phonepe: 'scan',
};

/** True when "Pay" can open `app` with the payee and amount filled in. */
export function canPrefill(app: UpiAppId | null): boolean {
  return app !== null && PREFILL_MODE[app] !== 'scan';
}

/**
 * SPEC.md section 4: whether the hand-off to `app` carries the amount. When it does, the app opens
 * at once; when not, the opening overlay first says what to enter there. A link always sets `am`. A
 * QR image for GPay does, except a signed QR with no shop-set amount, which goes out unchanged so you
 * type the amount there.
 */
export function prefillFillsAmount(app: UpiAppId | null, prefill: PrefillInput): boolean {
  if (app === null) return false;
  if (PREFILL_MODE[app] === 'link') return true;
  if (PREFILL_MODE[app] === 'image') return prefillQrText(prefill.qr.raw, prefill.amount, prefill.note)?.amountFilled ?? false;
  return false;
}

/** Screen copy for each QR parse error (SPEC.md section 6, design/README.md `scan-invalid`). */
export const QR_ERROR_MESSAGES: Record<QrParseError, string> = {
  not_upi: "This isn't a UPI QR",
  missing_payee: "This QR has no UPI ID",
  invalid_amount: "This QR's amount isn't valid",
  over_limit: 'Amount above UPI limit',
};

/**
 * A bare UPI ID: a name that starts with a letter or digit and goes on with letters, digits, `.`,
 * `_` or `-`, one `@`, then a handle that starts with a letter and goes on with letters and digits.
 * Same shape as the SMS parser's UPI ID. None of these characters need encoding in a query.
 */
const UPI_ID = /^[a-z0-9][a-z0-9._-]*@[a-z][a-z0-9]*$/i;

/** `not_upi` copy when the text came from the Scan screen's typed field, not the camera. */
export const TYPED_NOT_UPI_MESSAGE = 'Not a UPI ID or link';

/** A use-case failure with a message the Pay screen can show. */
export class PaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentError';
  }
}

export type PayWallet = Pick<Wallet, 'id' | 'name' | 'icon' | 'colorKey' | 'monthlyAmount'> & { available: Paise };

export type PaymentSetup = {
  /** Active wallets in sort order, each with its available balance. */
  wallets: PayWallet[];
  /** Its `walletId` is null when the payee's kind is unknown or has no wallet. The person picks one. */
  suggestion: Suggestion;
  /** The person's UPI apps, preferred first as saved in onboarding. */
  apps: UpiAppId[];
  /** The app named on the Pay button: the preferred app, else the first listed. */
  app: UpiAppId | null;
};

/** What a wallet tile says about this payment. `amount` is never negative. */
export type WalletQuote =
  /** No monthly amount ("Other"): never short. */
  | { kind: 'no-limit' }
  /** No amount typed yet: what is left, or how far the wallet is already overspent. */
  | { kind: 'left' | 'over'; amount: Paise }
  /** With an amount: what stays after paying, or how much is missing. */
  | { kind: 'left-after' | 'short'; amount: Paise };

/** SPEC.md section 4, step 3: each wallet's line. A missing or zero amount counts as none typed. */
export function quoteWallet(wallet: Pick<PayWallet, 'available' | 'monthlyAmount'>, amount: Paise | null): WalletQuote {
  const { available } = wallet;
  if (wallet.monthlyAmount <= 0) return { kind: 'no-limit' };
  if (!amount) return available < 0 ? { kind: 'over', amount: -available } : { kind: 'left', amount: available };
  // The same check startPayment makes, so a tile and the not-enough sheet always agree.
  const { overspend, shortfall } = spendCheck(wallet, available, amount);
  return overspend ? { kind: 'short', amount: shortfall } : { kind: 'left-after', amount: available - amount };
}

export type StartPaymentInput = {
  qr: ParsedQr;
  walletId: string;
  amount: Paise;
  note: string | null;
  /** SPEC.md A6: the person chose "Pay anyway" on the not-enough sheet. */
  payAnyway?: boolean;
};

export type StartPaymentResult =
  /** F2: nothing was written. The screen shows "Not enough in Food. You're ₹160 short." */
  | { status: 'not-enough'; walletName: string; available: Paise; shortfall: Paise }
  /** The pending debit exists. */
  | { status: 'held'; entryId: string };

/** `prefilled`: the app opened on its payment screen with the amount filled in, not on its home screen. */
export type HandOffResult = { opened: true; app: UpiAppId; prefilled: boolean } | { opened: false; app: UpiAppId | null; message: string };

/** What the hand-off fills in. `amount` is the held amount. */
export type PrefillInput = { qr: ParsedQr; amount: Paise; note: string };

export type ScanResult =
  | { status: 'parsed'; qr: ParsedQr }
  | { status: 'invalid'; error: QrParseError }
  /** The photo picker was closed without a pick. */
  | { status: 'cancelled' }
  /** The picked image has no readable QR. */
  | { status: 'no-qr' };

function toScan(result: QrParseResult): ScanResult {
  return result.ok ? { status: 'parsed', qr: result.qr } : { status: 'invalid', error: result.error };
}

/**
 * QR parse, wallet suggestion, start payment (pending hold), UPI hand-off.
 * SPEC.md sections 4 and 6, F2.
 */
export class PaymentService {
  private readonly writes: LedgerWrites;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {
    this.writes = new LedgerWrites(repos, deps);
  }

  parseQr(text: string): QrParseResult {
    return parseUpiQr(text);
  }

  /** A string read by the camera view. */
  scanText(text: string): ScanResult {
    return toScan(parseUpiQr(text));
  }

  /**
   * A UPI link or a bare UPI ID typed or pasted into the Scan screen's field. Surrounding
   * whitespace is dropped. A link is kept as is; a UPI ID ("tea@okaxis") becomes `upi://pay?pa=<id>`.
   */
  scanLink(text: string): ScanResult {
    const trimmed = text.trim();
    return this.scanText(UPI_ID.test(trimmed) ? `upi://pay?pa=${trimmed}` : trimmed);
  }

  /** "Pick from gallery": pick a photo and decode its first QR. */
  async scanImage(): Promise<ScanResult> {
    const uri = await this.repos.camera.pickImage();
    if (uri === null) return { status: 'cancelled' };
    const text = await this.repos.camera.decodeImage(uri);
    return text === null ? { status: 'no-qr' } : this.scanText(text);
  }

  cameraPermission(): Promise<PermissionState> {
    return this.repos.camera.permission();
  }

  requestCameraPermission(): Promise<PermissionState> {
    return this.repos.camera.requestPermission();
  }

  /** Everything the Pay screen needs before the person types an amount. */
  async prepare(qr: ParsedQr): Promise<PaymentSetup> {
    const [all, totals, apps, preferred] = await Promise.all([
      this.repos.wallets.list({ includeArchived: true }),
      this.repos.entries.totals(),
      this.deps.settings.get('upiApps'),
      this.deps.settings.get('preferredUpiApp'),
    ]);
    const periodKey = periodKeyOf(this.deps.clock.now());
    const wallets = all
      .filter((w) => w.archivedAt === null)
      .map((w) => ({ id: w.id, name: w.name, icon: w.icon, colorKey: w.colorKey, monthlyAmount: w.monthlyAmount, available: walletBalance(totals, w.id, periodKey).available }));
    return {
      wallets,
      suggestion: suggest({ name: qr.payeeName, upiId: qr.payeeUpiId, code: qr.mcc }, all),
      apps,
      app: preferred ?? apps[0] ?? null,
    };
  }

  /**
   * SPEC.md section 4 step 4 and F2. Checks the balance, then writes the pending debit. Nothing
   * is remembered for the merchant: the next payment there is suggested by its name or category code again.
   */
  async startPayment(input: StartPaymentInput): Promise<StartPaymentResult> {
    const { qr, amount } = input;
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new PaymentError('Enter an amount');
    if (amount > UPI_LIMIT) throw new PaymentError('Amount above UPI limit');
    if (qr.amount !== null && amount !== qr.amount) throw new PaymentError('The shop set this amount');

    const wallet = await this.repos.wallets.get(input.walletId);
    if (!wallet || wallet.archivedAt !== null) throw new PaymentError('Pick a wallet');

    const now = this.deps.clock.now();
    const periodKey = periodKeyOf(now);
    const { available, overspend, shortfall } = await this.writes.checkSpend(wallet, amount, periodKey);
    if (overspend && !input.payAnyway) return { status: 'not-enough', walletName: wallet.name, available, shortfall };

    const entry = await this.writes.addDebit({
      walletId: wallet.id,
      status: 'pending',
      amount,
      periodKey,
      occurredAt: now,
      resolvedAt: null,
      source: 'qr',
      verification: null,
      merchantUpiId: qr.payeeUpiId,
      merchantName: qr.payeeName,
      merchantMcc: qr.mcc,
      note: input.note?.trim() || null,
      overspend,
    });
    this.deps.events.emit({ type: 'entries-changed', walletIds: [wallet.id] });
    return { status: 'held', entryId: entry.id };
  }

  /** Opens a UPI app on its home screen, to revoke an AutoPay there. False when it could not open. */
  openApp(app: UpiAppId): Promise<boolean> {
    return this.repos.upiApps.open(app);
  }

  /**
   * SPEC.md section 4 step 4: open the app chosen for this payment, else the preferred app, else
   * the first listed. With `prefill` the app opens on its payment screen with the payee and amount
   * filled in, by link or QR image as `PREFILL_MODE` says. For a `scan` app, or when the app refuses,
   * it opens on its home screen to scan. When it cannot open at all, the screen shows `message` (section 10).
   */
  async openUpiApp(choice?: UpiAppId, prefill?: PrefillInput): Promise<HandOffResult> {
    const app = choice ?? (await this.deps.settings.get('preferredUpiApp')) ?? (await this.deps.settings.get('upiApps'))[0] ?? null;
    if (app === null) return { opened: false, app: null, message: 'Open your UPI app and scan the QR' };
    if (prefill && PREFILL_MODE[app] === 'link') {
      const query = prefillQuery(prefill.qr.raw, prefill.amount, prefill.note);
      if (query !== null && (await this.repos.upiApps.openPayment(app, query))) return { opened: true, app, prefilled: true };
    }
    if (prefill && PREFILL_MODE[app] === 'image') {
      const qr = prefillQrText(prefill.qr.raw, prefill.amount, prefill.note);
      // The hold already exists, so a QR that cannot be drawn or written must not strand it: the
      // app opens to scan, as when it refuses the image, and `prefilled: false` reports it.
      const uri = qr === null ? null : await this.repos.qrImage.renderToFile(qr.text).catch(() => null);
      if (qr !== null && uri !== null && (await this.repos.upiApps.sendQrImage(app, uri))) return { opened: true, app, prefilled: qr.amountFilled };
    }
    if (await this.repos.upiApps.open(app)) return { opened: true, app, prefilled: false };
    return { opened: false, app, message: `Open ${UPI_APP_NAMES[app]} yourself and scan the QR` };
  }
}

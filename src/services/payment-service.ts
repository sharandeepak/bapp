import { UPI_LIMIT } from '@/lib/money';
import { periodKeyOf } from '@/lib/period';
import type { PermissionState } from '@/types/device';
import type { Entry, Paise, Wallet } from '@/types/ledger';
import type { ParsedQr, QrParseError } from '@/types/payments';
import type { UpiAppId } from '@/types/settings';

import { isOverspend, walletBalance } from './balance';
import { suggestWallet, type WalletSuggestion } from './categories';
import type { Repositories, ServiceDeps } from './index';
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
 * SPEC.md section 4: whether the "Prefilled" hand-off to `app` carries the amount, for the opening
 * overlay ("Opening GPay with ₹200 filled in"). A link always sets `am`. A QR image for GPay does,
 * except a signed QR with no shop-set amount, which goes out unchanged so you type the amount there.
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

export type WalletChip = Pick<Wallet, 'id' | 'name' | 'icon' | 'colorKey' | 'isSystem'> & { available: Paise };

export type PaymentSetup = {
  /** Active wallets in sort order, each with its available balance. */
  wallets: WalletChip[];
  /** Null only when no wallet exists at all. */
  suggestion: WalletSuggestion | null;
  /** The person's UPI apps, preferred first as saved in onboarding. */
  apps: UpiAppId[];
  /** The app named on the Pay button: the preferred app, else the first listed. */
  app: UpiAppId | null;
  /** A share sheet exists (false on web). "Share QR instead" is hidden when false, so no hold is made for it. */
  canShare: boolean;
};

export type PaymentQuote = {
  /** Balance after this payment. Negative when short. */
  leftAfter: Paise;
  /** How much the wallet is short by. 0 when there is enough. */
  shortfall: Paise;
  isEnough: boolean;
};

/** SPEC.md section 4, step 3: "what's left". A missing amount counts as 0. */
export function quotePayment(available: Paise, amount: Paise | null): PaymentQuote {
  const leftAfter = available - (amount ?? 0);
  return { leftAfter, shortfall: Math.max(0, -leftAfter), isEnough: leftAfter >= 0 };
}

export type StartPaymentInput = {
  qr: ParsedQr;
  walletId: string;
  amount: Paise;
  note: string | null;
  /** design/README.md: "Remember ... for this merchant", checked by default. */
  remember: boolean;
  /** SPEC.md A6: the person chose "Pay anyway" on the not-enough sheet. */
  payAnyway?: boolean;
};

export type StartPaymentResult =
  /** F2: nothing was written. The screen shows "Not enough in Food. You're ₹160 short." */
  | { status: 'not-enough'; walletName: string; available: Paise; shortfall: Paise }
  /** The pending debit exists. `memorySaved` is false when remember was off or its write failed. */
  | { status: 'held'; entryId: string; memorySaved: boolean };

/** `prefilled`: the app opened on its payment screen with the amount filled in, not on its home screen. */
export type HandOffResult = { opened: true; app: UpiAppId; prefilled: boolean } | { opened: false; app: UpiAppId | null; message: string };

/** What the "Prefilled" hand-off fills in. `amount` is the held amount. */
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
 * QR parse, wallet suggestion, merchant memory, start payment (pending hold), UPI hand-off, share QR.
 * SPEC.md sections 4 and 6, F2.
 */
export class PaymentService {
  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {}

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

  /** SPEC.md section 2 balance rules, for each wallet's chip and "left after this". */
  quote(available: Paise, amount: Paise | null): PaymentQuote {
    return quotePayment(available, amount);
  }

  /** Everything the Pay screen needs before the person types an amount. */
  async prepare(qr: ParsedQr): Promise<PaymentSetup> {
    const [all, totals, memory, apps, preferred, canShare] = await Promise.all([
      this.repos.wallets.list({ includeArchived: true }),
      this.repos.entries.totals(),
      this.repos.merchants.get(qr.payeeUpiId),
      this.deps.settings.get('upiApps'),
      this.deps.settings.get('preferredUpiApp'),
      this.repos.sharer.isAvailable(),
    ]);
    const periodKey = periodKeyOf(this.deps.clock.now());
    const wallets = all
      .filter((w) => w.archivedAt === null)
      .map((w) => ({ id: w.id, name: w.name, icon: w.icon, colorKey: w.colorKey, isSystem: w.isSystem, available: walletBalance(totals, w.id, periodKey).available }));
    return {
      wallets,
      suggestion: suggestWallet({ wallets: all, memory, mcc: qr.mcc }),
      apps,
      app: preferred ?? apps[0] ?? null,
      canShare,
    };
  }

  /**
   * SPEC.md section 4 step 4.1 and F2. Checks the balance, then writes the pending debit, then
   * (when `remember` is on) the merchant memory. The hold is written first: a memory failure
   * returns `memorySaved: false` and never undoes the hold.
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
    const { available } = walletBalance(await this.repos.entries.totals({ walletId: wallet.id }), wallet.id, periodKey);
    const { shortfall } = quotePayment(available, amount);
    const overspend = isOverspend(wallet, available, amount);
    if (overspend && !input.payAnyway) return { status: 'not-enough', walletName: wallet.name, available, shortfall };

    const entry: Entry = {
      id: this.deps.ids.next(),
      walletId: wallet.id,
      kind: 'debit',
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
      upiRef: null,
      smsId: null,
      note: input.note?.trim() || null,
      overspend,
    };
    await this.repos.entries.insert(entry, now);
    this.deps.events.emit({ type: 'entries-changed', walletIds: [wallet.id] });

    let memorySaved = false;
    if (input.remember) {
      memorySaved = await this.repos.merchants
        .upsert({ upiId: qr.payeeUpiId.toLowerCase(), walletId: wallet.id, lastName: qr.payeeName ?? qr.payeeUpiId }, now)
        .then(() => true)
        // The hold is already saved. A lost suggestion is reported through `memorySaved`, never by failing the payment.
        .catch(() => false);
    }
    return { status: 'held', entryId: entry.id, memorySaved };
  }

  /**
   * SPEC.md section 4 step 4.4: open the app chosen for this payment, else the preferred app, else
   * the first listed. With `prefill` ("Prefilled") the app opens on its payment screen with the
   * payee and amount filled in, by link or QR image as `PREFILL_MODE` says; for a `scan` app, or when
   * the app refuses, it opens as for "Scan again". When
   * it cannot open at all, the screen shows `message` (section 10).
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

  /**
   * SPEC.md section 4, "Share QR instead": render `qr.raw` byte for byte and share the PNG. For a
   * typed UPI ID, `raw` is the `upi://pay?pa=<id>` link `scanLink` built.
   */
  async shareQr(qr: ParsedQr): Promise<{ shared: boolean }> {
    if (!(await this.repos.sharer.isAvailable())) return { shared: false };
    const uri = await this.repos.qrImage.renderToFile(qr.raw);
    await this.repos.sharer.shareFile(uri, 'image/png', 'Share QR');
    return { shared: true };
  }
}

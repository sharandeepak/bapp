// SPEC.md section 7 (F1, "Where it goes") and section 8 (Category check): the last 30 days of bank
// SMS, grouped by shop. It is read on the phone and shown. Nothing here is saved or added to a wallet.
import { CATEGORY_TAGS, type CategoryTag, type Paise, type WalletColorKey } from '@/types/ledger';
import type { ParsedDebitSms } from '@/types/payments';

import { tagForMcc } from './categories';
import type { Repositories, ServiceDeps } from './index';
import { shopKind, type ShopKind } from './payee';
import { smsSignals } from './signal-readers';
import { debitsBetween } from './sms-service';
import { CATEGORY_LABELS, type WalletDraft } from './wallet-setup';

export const SPENDING_DAYS = 30;
/** Bubbles show categories only when at least this share of the money has one, else shops. */
export const CATEGORY_SHARE = 0.6;
/** And only with at least this many categories: one or two bubbles say nothing. */
export const MIN_CATEGORIES = 3;
const MAX_SHOP_BUBBLES = 5;
/** The "Everything else" bubble. Shop keys are lower case, so no payee can share it. */
const REST_KEY = 'REST';
/** A wallet is offered for at most this many categories, each at least this share of the money. */
const MAX_OFFERS = 3;
const OFFER_SHARE = 0.05;
/** Offered amounts round up to a whole ₹100. */
const OFFER_STEP: Paise = 100_00;

export type Shop = ShopKind & { key: string; label: string; amount: Paise; payments: number };
/** `shops`: the most money first. */
export type SpendingPicture = { amount: Paise; payments: number; shops: Shop[] };
export const EMPTY_PICTURE: SpendingPicture = { amount: 0, payments: 0, shops: [] };

const byAmount = (a: { amount: Paise; label: string }, b: { amount: Paise; label: string }) => b.amount - a.amount || a.label.localeCompare(b.label);
const sum = (shops: readonly Shop[]) => shops.reduce((total, s) => total + s.amount, 0);
const count = (shops: readonly Shop[]) => shops.reduce((total, s) => total + s.payments, 0);

/** Debits grouped by payee: the name, else the UPI ID, in any letter case. A reference seen twice counts once. */
export function spendingPicture(debits: readonly ParsedDebitSms[]): SpendingPicture {
  const shops = new Map<string, Shop>();
  const seen = new Set<string>();
  for (const { amount, payeeName, payeeUpiId, upiRef } of debits) {
    if (upiRef !== null) {
      if (seen.has(upiRef)) continue;
      seen.add(upiRef);
    }
    const label = payeeName?.trim() || payeeUpiId?.trim() || 'No name in the SMS';
    const key = label.toLowerCase();
    const shop = shops.get(key);
    if (shop) shops.set(key, { ...shop, amount: shop.amount + amount, payments: shop.payments + 1 });
    else shops.set(key, { ...shopKind({ name: payeeName, upiId: payeeUpiId, code: null }), key, label, amount, payments: 1 });
  }
  const list = [...shops.values()].sort(byAmount);
  return { amount: sum(list), payments: count(list), shops: list };
}

export type SpendingBubble = { key: string; label: string; tag: CategoryTag | null; amount: Paise; payments: number; shops: Shop[] };
export type SpendingBubbles = { by: 'category' | 'shop'; bubbles: SpendingBubble[] };

const bubble = (key: string, label: string, tag: CategoryTag | null, shops: Shop[]): SpendingBubble => ({ key, label, tag, amount: sum(shops), payments: count(shops), shops });

/** Each category's shops, the most money first. */
function categories(picture: SpendingPicture): (SpendingBubble & { tag: CategoryTag })[] {
  return CATEGORY_TAGS.map((tag) => ({ ...bubble(tag, CATEGORY_LABELS[tag], tag, picture.shops.filter((s) => s.tag === tag)), tag }))
    .filter((b) => b.shops.length > 0)
    .sort(byAmount);
}

/**
 * One bubble per category when bapp recognises enough of this person's spending, else one per top
 * shop. "Everything else" holds the rest and comes last, so the bubbles always add up to the total.
 */
export function spendingBubbles(picture: SpendingPicture): SpendingBubbles {
  const known = categories(picture);
  const byCategory = known.length >= MIN_CATEGORIES && sum(known.flatMap((b) => b.shops)) >= picture.amount * CATEGORY_SHARE;
  const main: SpendingBubble[] = byCategory ? known : picture.shops.slice(0, MAX_SHOP_BUBBLES).map((s) => bubble(s.key, s.label, s.tag, [s]));
  const shown = new Set(main.flatMap((b) => b.shops.map((s) => s.key)));
  const rest = picture.shops.filter((s) => !shown.has(s.key));
  return { by: byCategory ? 'category' : 'shop', bubbles: rest.length > 0 ? [...main, bubble(REST_KEY, 'Everything else', null, rest)] : main };
}

/** Icon and accent for a category: its bubble, and the wallet offered for it. */
export const CATEGORY_LOOK: Record<CategoryTag, { icon: string; colorKey: WalletColorKey }> = {
  food: { icon: '🍜', colorKey: 'lavender' },
  groceries: { icon: '🛒', colorKey: 'teal' },
  entertainment: { icon: '🎬', colorKey: 'apricot' },
  travel: { icon: '🚕', colorKey: 'sky' },
  shopping: { icon: '🛍️', colorKey: 'rose' },
  bills: { icon: '💡', colorKey: 'lime' },
  health: { icon: '💊', colorKey: 'coral' },
};

export type WalletOffer = { tag: CategoryTag; draft: WalletDraft };

/** Wallets worth adding: the biggest categories with no wallet in `drafts`, each at what was spent, rounded up. */
export function walletOffers(picture: SpendingPicture, drafts: readonly WalletDraft[]): WalletOffer[] {
  const names = new Set(drafts.map((d) => d.name.trim().toLowerCase()));
  return categories(picture)
    .filter((b) => b.amount >= picture.amount * OFFER_SHARE && !drafts.some((d) => d.categoryTag === b.tag) && !names.has(b.label.toLowerCase()))
    .slice(0, MAX_OFFERS)
    .map(({ tag, label, amount }) => ({
      tag,
      draft: { name: label, ...CATEGORY_LOOK[tag], categoryTag: tag, amountText: String((Math.ceil(amount / OFFER_STEP) * OFFER_STEP) / 100), unusedMoney: 'expire' },
    }));
}

export type Share = { part: number; whole: number };
export type CheckScore = {
  /** Payments bapp was sure of, or guessed, that you did not mark wrong. */
  sure: Share;
  likely: Share;
  /** Payments, and paise, with any category. */
  payments: Share;
  money: Share;
};

/** The four Category check numbers, counted in payments. `wrong` holds the keys of the shops marked wrong. */
export function checkScore(picture: SpendingPicture, wrong: ReadonlySet<string>): CheckScore {
  const right = (confidence: ShopKind['confidence']): Share => {
    const shops = picture.shops.filter((s) => s.confidence === confidence);
    return { part: count(shops.filter((s) => !wrong.has(s.key))), whole: count(shops) };
  };
  const known = picture.shops.filter((s) => s.tag !== null);
  return { sure: right('sure'), likely: right('likely'), payments: { part: count(known), whole: picture.payments }, money: { part: sum(known), whole: picture.amount } };
}

/** "93%", or "None yet" with nothing to divide. Rounds down, so 100% means all of them. */
export function shareText({ part, whole }: Share): string {
  return whole === 0 ? 'None yet' : `${Math.floor((part * 100) / whole)}%`;
}

/** `off`: bapp may not read SMS, because the permission or "Read bank SMS" is off. */
export type SpendingRead = { status: 'off' } | { status: 'ready'; picture: SpendingPicture };
export type CategoryCheck = { status: 'off' } | { status: 'ready'; picture: SpendingPicture; /** Payments scanned in bapp whose QR code said what the shop is. */ codes: Share };

export class SpendingService {
  constructor(
    private readonly repos: Pick<Repositories, 'smsInbox' | 'entries'>,
    private readonly deps: Pick<ServiceDeps, 'clock' | 'settings'>,
  ) {}

  /** The last 30 days of bank SMS on this phone. Read again on every call; never stored. */
  async lastMonth(): Promise<SpendingRead> {
    if (!(await this.canRead())) return { status: 'off' };
    const { smsInbox } = this.repos;
    const messages = [...(await smsInbox.readSince(this.from())), ...(smsInbox.sampleMonth?.(this.deps.clock.now()) ?? [])];
    return { status: 'ready', picture: spendingPicture(smsSignals(messages)) };
  }

  /** Category check: the same picture, and how often a scanned QR carried a useful category code. */
  async check(): Promise<CategoryCheck> {
    const [read, debits] = await Promise.all([this.lastMonth(), debitsBetween(this.repos.entries, { from: this.from(), to: this.deps.clock.now() })]);
    if (read.status === 'off') return read;
    const scanned = debits.filter((e) => e.kind === 'debit' && e.source === 'qr' && e.status !== 'cancelled');
    return { ...read, codes: { part: scanned.filter((e) => tagForMcc(e.merchantMcc) !== null).length, whole: scanned.length } };
  }

  private from(): string {
    return new Date(Date.parse(this.deps.clock.now()) - SPENDING_DAYS * 24 * 60 * 60_000).toISOString();
  }

  /** The fake reader (web, Expo Go) has no permission to ask for, so the dev panels can fill it. */
  private async canRead(): Promise<boolean> {
    const { smsInbox } = this.repos;
    if (smsInbox.simulate) return true;
    return (await this.deps.settings.get('smsEnabled')) && (await smsInbox.permission()) === 'granted';
  }
}

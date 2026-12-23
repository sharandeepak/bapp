// SPEC.md section 7 (F1, "Where it goes") and section 8 (Category check): the last 30 days of
// payments, from every source that is on (spending-sources/), grouped by shop. It is read on the phone and shown. Nothing here is saved or added to a wallet.
import { CATEGORY_TAGS, type CategoryTag, type Paise, type WalletColorKey } from '@/types/ledger';
import type { ParsedDebitSms } from '@/types/payments';
import type { ReadSignal } from '@/types/signals';

import { tagForMcc } from './categories';
import type { Repositories, ServiceDeps } from './index';
import { shopKind, type ShopKind } from './payee';
import type { PastWindow } from './past-mail';
import { debitsBetween } from './sms-service';
import { mergePast, type SpendingSource, type SpendingSourceId } from './spending-sources';
import { CATEGORY_LABELS } from './wallet-setup';

export const SPENDING_DAYS = 30;
/** Bubbles show categories only when at least this share of the money has one, else shops. */
export const CATEGORY_SHARE = 0.6;
/** And only with at least this many categories: one or two bubbles say nothing. */
export const MIN_CATEGORIES = 3;
const MAX_SHOP_BUBBLES = 5;
/** The "Everything else" bubble. Shop keys are lower case, so no payee can share it. */
export const REST_KEY = 'REST';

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

/**
 * `off`: no source may be read. `complete` is false while more payments may come: a source is still
 * reading, stopped early, or failed. `failed`: sources that could not be read, while another was.
 */
export type SpendingRead = { status: 'off' } | { status: 'ready'; picture: SpendingPicture; complete: boolean; sources: SpendingSourceId[]; failed: SpendingSourceId[] };
export type CategoryCheck = { status: 'off' } | { status: 'ready'; picture: SpendingPicture; /** Every source was read to the end. */ complete: boolean; /** Payments scanned in bapp whose QR code said what the shop is. */ codes: Share };

export type LastMonthOptions = { onUpdate?: (read: SpendingRead) => void; stop?: AbortSignal };

export class SpendingService {
  constructor(
    private readonly repos: Pick<Repositories, 'entries'>,
    private readonly deps: Pick<ServiceDeps, 'clock'>,
    /** In the order the screen offers them. */
    readonly sources: readonly SpendingSource[],
  ) {}

  /**
   * The last 30 days from every source that is on, one payment each. Read again on every call; never
   * stored. `onUpdate` gets the picture so far each time a source finds more, so a slow one shows as
   * it grows. Throws when every source failed.
   */
  async lastMonth({ onUpdate, stop = new AbortController().signal }: LastMonthOptions = {}): Promise<SpendingRead> {
    const states = await Promise.all(this.sources.map((s) => s.state()));
    const ready = this.sources.filter((_, i) => states[i] === 'ready');
    if (ready.length === 0) return { status: 'off' };
    const window = this.window();
    const found: ReadSignal[][] = ready.map(() => []);
    const read = (complete: boolean, failed: SpendingSourceId[]): SpendingRead => ({ status: 'ready', picture: spendingPicture(mergePast(found)), complete, sources: ready.map((s) => s.id), failed });

    const results = await Promise.allSettled(
      ready.map((source, i) =>
        source.readPast(
          window,
          (debits) => {
            found[i].push(...debits);
            if (debits.length > 0 && !stop.aborted) onUpdate?.(read(false, []));
          },
          stop,
        ),
      ),
    );
    const failures = results.flatMap((r) => (r.status === 'rejected' ? [r] : []));
    if (failures.length === ready.length) throw failures[0].reason;
    return read(
      results.every((r) => r.status === 'fulfilled' && r.value.complete),
      ready.flatMap((s, i) => (results[i].status === 'rejected' ? [s.id] : [])),
    );
  }

  /** Category check: the same picture, and how often a scanned QR carried a useful category code. */
  async check({ onUpdate, stop }: { onUpdate?: (check: CategoryCheck) => void; stop?: AbortSignal } = {}): Promise<CategoryCheck> {
    const scanned = (await debitsBetween(this.repos.entries, this.window())).filter((e) => e.kind === 'debit' && e.source === 'qr' && e.status !== 'cancelled');
    const codes = { part: scanned.filter((e) => tagForMcc(e.merchantMcc) !== null).length, whole: scanned.length };
    const checkOf = (read: SpendingRead): CategoryCheck => (read.status === 'off' ? read : { status: 'ready', picture: read.picture, complete: read.complete, codes });
    return checkOf(await this.lastMonth({ stop, onUpdate: onUpdate && ((read) => onUpdate(checkOf(read))) }));
  }

  private window(): PastWindow {
    const to = this.deps.clock.now();
    return { from: new Date(Date.parse(to) - SPENDING_DAYS * 24 * 60 * 60_000).toISOString(), to };
  }
}

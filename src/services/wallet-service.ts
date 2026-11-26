// SPEC.md F1 (onboarding), F4 (wallet header), F7 (edit wallet), section 8 (Manage wallets),
// design/README.md (Low tag, Home summary).
import { nextPeriodKey, periodKeyOf, periodStart } from '@/lib/period';
import { CATEGORY_TAGS, WALLET_COLOR_KEYS, type Paise, type PeriodKey, type Wallet, type WalletInput } from '@/types/ledger';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';

import { balancesByWallet, spendCountsByWallet } from './balance';
import { CycleService } from './cycle-service';
import type { Repositories, ServiceDeps } from './index';

export type WalletErrorCode = 'invalid' | 'not-found' | 'system-wallet' | 'already-onboarded';

/** A wallet rule was broken. `message` is written for the screen. */
export class WalletError extends Error {
  constructor(
    readonly code: WalletErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'WalletError';
  }
}

const NOT_FOUND = "This wallet doesn't exist any more.";
const NAME_LIMIT = 24;
const OTHER_NAME = 'Other';

/** A wallet with its balance and the flags a tile or header shows. */
export type WalletView = Wallet & {
  /** credits - expires - debits (pending + confirmed) + adjusts. Negative when overspent. */
  available: Paise;
  /** Pending + confirmed debits in the current period ("₹360 of ₹1,000 spent this month"). */
  spentThisPeriod: Paise;
  /** How many pending and confirmed debits this period ("9 spends"). */
  spendsThisPeriod: number;
  /** Pending debits, any period. */
  pending: Paise;
  /** Spent this period over the monthly amount, 0 to 1, for the progress bar. Null with no monthly amount. */
  spentShare: number | null;
  /** False for "Other" and any wallet with no monthly amount. */
  hasLimit: boolean;
  /** Under 25% of the monthly amount left (design/README.md). Never true when overspent. */
  isLow: boolean;
  /** Available is below zero. */
  isOverspent: boolean;
};

export type WalletOverview = {
  periodKey: PeriodKey;
  /** ISO time of the next credit, local midnight on the 1st ("Resets 1 Jan"). */
  nextCreditAt: string;
  /** Active wallets in display order. */
  wallets: WalletView[];
  /** Sum of `available` over active wallets with a monthly amount. "Other" has no budget, so it is left out. */
  totalLeft: Paise;
  /** Sum of monthly amounts over active wallets. */
  totalMonthly: Paise;
};

export type WalletUpdateResult = {
  /** ISO time the new monthly amount starts (A12), or null when the amount did not change. */
  appliesFrom: string | null;
};

/** design/README.md: Low under 25% of the monthly amount left; Overspent below zero. */
export function walletFlags(monthlyAmount: Paise, available: Paise): { isLow: boolean; isOverspent: boolean } {
  const isOverspent = available < 0;
  return { isLow: monthlyAmount > 0 && !isOverspent && available * 4 < monthlyAmount, isOverspent };
}

/**
 * Checks and trims the fields a person edits (F1, F7). `takenNames` are names of other active
 * wallets; a match in any letter case is rejected. Throws `WalletError('invalid')`.
 */
export function validateWalletInput(input: WalletInput, takenNames: string[], options: { allowZeroAmount?: boolean } = {}): WalletInput {
  const name = input.name.trim();
  const fail = (message: string): never => {
    throw new WalletError('invalid', message);
  };
  if (name === '') fail('Give the wallet a name.');
  if (name.length > NAME_LIMIT) fail(`Keep the name to ${NAME_LIMIT} characters.`);
  const icon = input.icon.trim();
  if (icon === '') fail('Pick an icon.');
  if (!WALLET_COLOR_KEYS.includes(input.colorKey)) fail('Pick a colour.');
  if (input.categoryTag !== null && !CATEGORY_TAGS.includes(input.categoryTag)) fail('Pick a tag from the list.');
  const amountOk = Number.isSafeInteger(input.monthlyAmount) && (input.monthlyAmount > 0 || (options.allowZeroAmount && input.monthlyAmount === 0));
  if (!amountOk) fail('Enter a monthly amount.');
  if (input.unusedMoney !== 'expire' && input.unusedMoney !== 'carry') fail('Choose expire or carry over.');
  if (takenNames.some((taken) => taken.toLowerCase() === name.toLowerCase())) fail(`You already have a wallet called ${name}.`);
  return { name, icon, colorKey: input.colorKey, categoryTag: input.categoryTag, monthlyAmount: input.monthlyAmount, unusedMoney: input.unusedMoney };
}

/**
 * Wallet lists with balances, onboarding, create, edit, archive, restore and reorder.
 * Every write emits `wallets-changed`; credits from the cycle emit `entries-changed`.
 */
export class WalletService {
  private readonly cycle: CycleService;

  constructor(
    protected readonly repos: Repositories,
    protected readonly deps: ServiceDeps,
  ) {
    this.cycle = new CycleService(repos, deps);
  }

  /** Home: active wallets with balances and the summary totals. */
  async overview(): Promise<WalletOverview> {
    const periodKey = periodKeyOf(this.deps.clock.now());
    const wallets = await this.views(false, periodKey);
    const budgets = wallets.filter((w) => w.hasLimit);
    return {
      periodKey,
      nextCreditAt: periodStart(nextPeriodKey(periodKey)),
      wallets,
      totalLeft: budgets.reduce((sum, w) => sum + w.available, 0),
      totalMonthly: budgets.reduce((sum, w) => sum + w.monthlyAmount, 0),
    };
  }

  /** Manage wallets: active wallets, plus archived ones when asked. */
  async list(options: { includeArchived?: boolean } = {}): Promise<WalletView[]> {
    return this.views(options.includeArchived ?? false, periodKeyOf(this.deps.clock.now()));
  }

  /** One wallet, archived or not. Throws `WalletError('not-found')`. */
  async get(id: string): Promise<WalletView> {
    const wallet = await this.repos.wallets.get(id);
    if (!wallet) throw new WalletError('not-found', NOT_FOUND);
    const periodKey = periodKeyOf(this.deps.clock.now());
    const totals = await this.repos.entries.totals({ walletId: id });
    return this.view(wallet, balancesByWallet(totals, periodKey).get(id), spendCountsByWallet(totals, periodKey).get(id));
  }

  /**
   * SPEC.md F1: creates the wallets plus one "Other", saves the UPI apps (the first is preferred),
   * runs the first cycle so each wallet gets its full amount (A7), then marks onboarding done.
   * If an earlier attempt saved wallets but failed later, those wallets are kept and not added again.
   */
  async completeOnboarding(inputs: WalletInput[], upiApps: UpiAppId[]): Promise<Wallet[]> {
    if (await this.deps.settings.isOnboarded()) throw new WalletError('already-onboarded', 'Setup is already done.');
    if (inputs.length === 0) throw new WalletError('invalid', 'Add at least one wallet besides Other.');
    const taken = [OTHER_NAME];
    const valid = inputs.map((input) => {
      const checked = validateWalletInput(input, taken);
      taken.push(checked.name);
      return checked;
    });
    if (upiApps.some((app) => !UPI_APP_IDS.includes(app)) || new Set(upiApps).size !== upiApps.length) {
      throw new WalletError('invalid', 'Pick UPI apps from the list.');
    }

    let wallets = await this.repos.wallets.list({ includeArchived: true });
    if (wallets.length === 0) {
      wallets = [
        ...valid.map((input, sortOrder) => this.newWallet(input, sortOrder)),
        this.newWallet({ name: OTHER_NAME, icon: '🧾', colorKey: 'sand', categoryTag: null, monthlyAmount: 0, unusedMoney: 'carry' }, valid.length, true),
      ];
      await this.repos.wallets.insertMany(wallets, this.deps.clock.now());
    }
    await this.deps.settings.set('upiApps', upiApps);
    await this.deps.settings.set('preferredUpiApp', upiApps[0] ?? null);
    await this.cycle.runNow();
    await this.deps.settings.set('onboardedAt', this.deps.clock.now());
    this.deps.events.emit({ type: 'wallets-changed' });
    return wallets;
  }

  /** Adds a wallet before "Other" (or last) and credits this month's amount. */
  async create(input: WalletInput): Promise<Wallet> {
    const active = await this.repos.wallets.list();
    const all = await this.repos.wallets.list({ includeArchived: true });
    const valid = validateWalletInput(input, active.map((w) => w.name));
    const wallet = this.newWallet(valid, Math.max(-1, ...all.map((w) => w.sortOrder)) + 1);
    await this.repos.wallets.insert(wallet, this.deps.clock.now());
    await this.placeBeforeOther(active, wallet.id);
    this.deps.events.emit({ type: 'wallets-changed' });
    await this.cycle.run();
    return wallet;
  }

  /**
   * SPEC.md F7. A changed monthly amount applies from the next credit (A12); this month's credit stays.
   * "Other" keeps a zero monthly amount.
   */
  async update(id: string, input: WalletInput): Promise<WalletUpdateResult> {
    const wallet = await this.mustGet(id);
    if (wallet.isSystem && input.monthlyAmount !== 0) throw new WalletError('system-wallet', 'Other has no monthly amount.');
    const others = (await this.repos.wallets.list()).filter((w) => w.id !== id);
    const valid = validateWalletInput(input, others.map((w) => w.name), { allowZeroAmount: wallet.isSystem });
    await this.repos.wallets.update(id, valid, this.deps.clock.now());
    this.deps.events.emit({ type: 'wallets-changed' });
    const changed = valid.monthlyAmount !== wallet.monthlyAmount;
    return { appliesFrom: changed ? periodStart(nextPeriodKey(periodKeyOf(this.deps.clock.now()))) : null };
  }

  /** Hides the wallet and stops its credits. Entries stay. "Other" cannot be archived. */
  async archive(id: string): Promise<void> {
    const wallet = await this.mustGet(id);
    if (wallet.isSystem) throw new WalletError('system-wallet', "Other can't be archived.");
    if (wallet.archivedAt !== null) return;
    await this.repos.wallets.update(id, { archivedAt: this.deps.clock.now() }, this.deps.clock.now());
    this.deps.events.emit({ type: 'wallets-changed' });
  }

  /** Shows an archived wallet again. The cycle then gives it this month's step if it missed it. */
  async restore(id: string): Promise<void> {
    const wallet = await this.mustGet(id);
    if (wallet.archivedAt === null) return;
    const active = await this.repos.wallets.list();
    if (active.some((w) => w.name.toLowerCase() === wallet.name.toLowerCase())) {
      throw new WalletError('invalid', `You already have a wallet called ${wallet.name}. Rename it first.`);
    }
    await this.repos.wallets.update(id, { archivedAt: null }, this.deps.clock.now());
    await this.placeBeforeOther(active, id);
    this.deps.events.emit({ type: 'wallets-changed' });
    await this.cycle.run();
  }

  /** Saves the order of active wallets. `ids` must list every active wallet once. */
  async reorder(ids: string[]): Promise<void> {
    const active = (await this.repos.wallets.list()).map((w) => w.id);
    const same = ids.length === active.length && new Set(ids).size === ids.length && ids.every((id) => active.includes(id));
    if (!same) throw new WalletError('invalid', 'Your wallets changed. Try again.');
    await this.repos.wallets.setOrder(ids, this.deps.clock.now());
    this.deps.events.emit({ type: 'wallets-changed' });
  }

  /** Puts a wallet that just joined the active list before "Other" when "Other" is last. */
  private async placeBeforeOther(activeBefore: Wallet[], id: string): Promise<void> {
    const last = activeBefore[activeBefore.length - 1];
    if (!last?.isSystem) return;
    const order = [...activeBefore.filter((w) => w.id !== last.id).map((w) => w.id), id, last.id];
    await this.repos.wallets.setOrder(order, this.deps.clock.now());
  }

  private async mustGet(id: string): Promise<Wallet> {
    const wallet = await this.repos.wallets.get(id);
    if (!wallet) throw new WalletError('not-found', NOT_FOUND);
    return wallet;
  }

  private newWallet(input: WalletInput, sortOrder: number, isSystem = false): Wallet {
    return { ...input, id: this.deps.ids.next(), period: 'monthly', isSystem, sortOrder, archivedAt: null };
  }

  private async views(includeArchived: boolean, periodKey: PeriodKey): Promise<WalletView[]> {
    const [wallets, totals] = await Promise.all([this.repos.wallets.list({ includeArchived }), this.repos.entries.totals()]);
    const balances = balancesByWallet(totals, periodKey);
    const spends = spendCountsByWallet(totals, periodKey);
    return wallets.map((w) => this.view(w, balances.get(w.id), spends.get(w.id)));
  }

  private view(wallet: Wallet, balance: { available: Paise; spentInPeriod: Paise; pending: Paise } | undefined, spends = 0): WalletView {
    const available = balance?.available ?? 0;
    const spentThisPeriod = balance?.spentInPeriod ?? 0;
    const hasLimit = wallet.monthlyAmount > 0;
    return {
      ...wallet,
      available,
      spentThisPeriod,
      spendsThisPeriod: spends,
      pending: balance?.pending ?? 0,
      spentShare: hasLimit ? Math.min(1, spentThisPeriod / wallet.monthlyAmount) : null,
      hasLimit,
      ...walletFlags(wallet.monthlyAmount, available),
    };
  }
}

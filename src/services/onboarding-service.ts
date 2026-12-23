// SPEC.md section 7, F1 step 8: saves what onboarding found. Nothing is saved before it.
import { nextPeriodKey, periodKeyOf } from '@/lib/period';
import type { SavingsGoal } from '@/types/goal';
import type { WalletInput } from '@/types/ledger';
import { UPI_APP_IDS, type UpiAppId } from '@/types/settings';

import type { Repositories, ServiceDeps } from './index';
import { GOALS } from './set-free-plan';
import { ONBOARDING_UPI_APPS } from './upi-app-choice';
import { WalletError, type WalletService } from './wallet-service';

/** `goal` is null when nothing was squeezed, and after Skip. */
export type OnboardingPlan = { wallets: WalletInput[]; goal: Pick<SavingsGoal, 'kind' | 'price' | 'monthly' | 'usualSpend'> | null };

export class OnboardingService {
  constructor(
    private readonly repos: Pick<Repositories, 'upiApps'>,
    private readonly deps: Pick<ServiceDeps, 'settings' | 'clock'>,
    private readonly wallets: Pick<WalletService, 'completeOnboarding' | 'list' | 'create' | 'update' | 'archive' | 'restore'>,
  ) {}

  /**
   * Saves the goal, then the wallets and UPI apps, which also marks onboarding done. A failure leaves
   * it not done, so it can be tried again, with this plan or another.
   */
  async finish({ wallets, goal }: OnboardingPlan): Promise<void> {
    if (await this.deps.settings.isOnboarded()) throw new WalletError('already-onboarded', 'Setup is already done.');
    const firstMonth = nextPeriodKey(periodKeyOf(this.deps.clock.now()));
    await this.deps.settings.set('savingsGoal', goal && { ...goal, name: GOALS[goal.kind].name, firstMonth });
    await this.replan(wallets);
    await this.wallets.completeOnboarding(wallets, await this.upiAppsOnPhone());
  }

  /**
   * An earlier try may have saved its wallets before it failed, and `completeOnboarding` keeps those.
   * This makes them the ones of this plan, matched by name, so the goal and the wallets agree.
   */
  private async replan(plan: readonly WalletInput[]): Promise<void> {
    const saved = (await this.wallets.list({ includeArchived: true })).filter((w) => !w.isSystem);
    if (saved.length === 0) return;
    for (const wallet of saved.filter((w) => !plan.some((p) => p.name === w.name))) await this.wallets.archive(wallet.id);
    for (const input of plan) {
      const wallet = saved.find((w) => w.name === input.name);
      if (!wallet) {
        await this.wallets.create(input);
        continue;
      }
      // The amount first: restoring gives the wallet this month's money.
      await this.wallets.update(wallet.id, input);
      await this.wallets.restore(wallet.id);
    }
  }

  /** The installed ones in the default order. None found, or no way to check: GPay, PhonePe and Paytm. */
  private async upiAppsOnPhone(): Promise<UpiAppId[]> {
    const installed = await Promise.all(UPI_APP_IDS.map((app) => this.repos.upiApps.isInstalled(app)));
    const found = UPI_APP_IDS.filter((_, i) => installed[i]);
    return found.length > 0 ? found : [...ONBOARDING_UPI_APPS];
  }
}

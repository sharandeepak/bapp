import type { HapticsRepository } from '@/repositories/haptics';
import type { ImpactLevel, NotifyKind } from '@/types/device';

import type { SettingsService } from './settings-service';

/**
 * SPEC.md section 9: one haptic per action, off when the Haptics setting is off.
 * A haptic failure never breaks the action, so errors are dropped here on purpose.
 */
export class HapticsService {
  constructor(
    private readonly repo: HapticsRepository,
    private readonly settings: SettingsService,
  ) {}

  selection(): Promise<void> {
    return this.fire(() => this.repo.selection());
  }

  impact(level: ImpactLevel): Promise<void> {
    return this.fire(() => this.repo.impact(level));
  }

  notify(kind: NotifyKind): Promise<void> {
    return this.fire(() => this.repo.notify(kind));
  }

  private async fire(play: () => Promise<void>): Promise<void> {
    if (!(await this.settings.get('haptics'))) return;
    await play().catch(() => undefined);
  }
}

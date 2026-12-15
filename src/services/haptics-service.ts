import type { HapticsRepository } from '@/repositories/haptics';
import type { ImpactLevel, NotifyKind } from '@/types/device';

/**
 * SPEC.md section 9: one haptic per action, always on. The repository is a no-op on web.
 * A haptic failure never breaks the action, so errors are dropped here on purpose.
 */
export class HapticsService {
  constructor(private readonly repo: HapticsRepository) {}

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
    await play().catch(() => undefined);
  }
}

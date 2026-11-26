import type { ImpactLevel, NotifyKind } from '@/types/device';

import type { HapticsRepository } from './index';

/** Records haptics for tests. Also the web version: web has no haptics. */
export class MemoryHapticsRepository implements HapticsRepository {
  readonly fired: string[] = [];

  async selection(): Promise<void> {
    this.fired.push('selection');
  }

  async impact(level: ImpactLevel): Promise<void> {
    this.fired.push(`impact:${level}`);
  }

  async notify(kind: NotifyKind): Promise<void> {
    this.fired.push(`notify:${kind}`);
  }
}

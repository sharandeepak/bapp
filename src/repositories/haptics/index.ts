import type { ImpactLevel, NotifyKind } from '@/types/device';

/** Device haptics (SPEC.md section 9). No-op on web. */
export interface HapticsRepository {
  selection(): Promise<void>;
  impact(level: ImpactLevel): Promise<void>;
  notify(kind: NotifyKind): Promise<void>;
}

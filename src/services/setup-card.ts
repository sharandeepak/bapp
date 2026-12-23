// SPEC.md section 8, Home: the Finish setup card, for what onboarding does not ask.
import type { PermissionState } from '@/types/device';

import type { ServiceDeps } from './index';
import type { PaymentDetectionService } from './payment-detection-service';
import type { SourceState, SpendingSource } from './spending-sources';

export type SetupTask = 'sms' | 'email' | 'card';
export type SetupPhone = { onDevice: boolean; hidden: boolean; sms: SourceState; email: SourceState; overlay: PermissionState };

/** What is left to turn on, in order. Empty: no card. */
export function setupTasks({ onDevice, hidden, sms, email, overlay }: SetupPhone): SetupTask[] {
  if (!onDevice || hidden) return [];
  const left: Record<SetupTask, boolean> = { sms: sms === 'off', email: email === 'off', card: overlay === 'denied' || overlay === 'undetermined' };
  return (['sms', 'email', 'card'] as const).filter((task) => left[task]);
}

export class SetupCardService {
  constructor(
    private readonly deps: Pick<ServiceDeps, 'settings'>,
    private readonly sources: readonly SpendingSource[],
    private readonly detection: Pick<PaymentDetectionService, 'onDevice' | 'overlayAccess' | 'openOverlaySettings' | 'openAppInfo'>,
  ) {}

  private source(id: 'sms' | 'email'): SpendingSource {
    const source = this.sources.find((s) => s.id === id);
    if (!source) throw new Error(`No ${id} source.`);
    return source;
  }

  async tasks(): Promise<SetupTask[]> {
    const [onDevice, hidden, sms, email, overlay] = await Promise.all([
      this.detection.onDevice(),
      this.deps.settings.get('setupHidden'),
      this.source('sms').state(),
      this.source('email').state(),
      this.detection.overlayAccess(),
    ]);
    return setupTasks({ onDevice, hidden, sms, email, overlay });
  }

  /** Asks for one thing. `blocked`: Android stopped asking for SMS, so App info opened instead. */
  async run(task: SetupTask): Promise<'done' | 'blocked'> {
    if (task === 'card') {
      await this.detection.openOverlaySettings();
      return 'done';
    }
    if ((await this.source(task).turnOn()) !== 'blocked') return 'done';
    await this.detection.openAppInfo();
    return 'blocked';
  }

  /** The close button. Everything stays in Settings. */
  hide(): Promise<void> {
    return this.deps.settings.set('setupHidden', true);
  }
}

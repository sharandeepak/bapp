import * as Haptics from 'expo-haptics';

import type { ImpactLevel, NotifyKind } from '@/types/device';

import type { HapticsRepository } from './index';

const IMPACT: Record<ImpactLevel, Haptics.ImpactFeedbackStyle> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
};

const NOTIFY: Record<NotifyKind, Haptics.NotificationFeedbackType> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
};

export class NativeHapticsRepository implements HapticsRepository {
  selection(): Promise<void> {
    return Haptics.selectionAsync();
  }

  impact(level: ImpactLevel): Promise<void> {
    return Haptics.impactAsync(IMPACT[level]);
  }

  notify(kind: NotifyKind): Promise<void> {
    return Haptics.notificationAsync(NOTIFY[kind]);
  }
}

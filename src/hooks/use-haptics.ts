import type { HapticsService } from '@/services/haptics-service';

import { useServices } from './use-services';

/** SPEC.md section 9 haptics. Respects the Haptics setting. Fire it with the visual change. */
export function useHaptics(): HapticsService {
  return useServices().haptics;
}

import type { SettingKey, Settings } from '@/types/settings';

import { useServiceQuery } from './use-service-query';

/**
 * Reads one setting through SettingsService and follows later changes. Screens call this, never the service.
 * Re-reads when any screen saves this key, so theme and haptics changes apply at once.
 */
export function useSetting<K extends SettingKey>(key: K) {
  return useServiceQuery<Settings[K]>(`setting:${key}`, (s) => s.settings.get(key), { settingKeys: [key] });
}

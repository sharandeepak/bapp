import type { SettingsRepository } from '@/repositories/settings';

import type { Clock } from './clock';
import { SettingsService } from './settings-service';

export type Repositories = {
  settings: SettingsRepository;
};

export type Services = {
  settings: SettingsService;
};

/** Builds every service from repository interfaces. Pass memory repositories in tests. */
export function createServices(repos: Repositories, clock: Clock): Services {
  return {
    settings: new SettingsService(repos.settings, clock),
  };
}

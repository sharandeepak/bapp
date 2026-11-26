import { use } from 'react';

import { ServicesContext } from '@/providers/services-context';
import type { Services } from '@/services';

export function useServices(): Services {
  const services = use(ServicesContext);
  if (!services) throw new Error('useServices must be used inside <AppProvider>');
  return services;
}

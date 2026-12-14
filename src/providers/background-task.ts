// Ticket 15: the background fetch a wake runs with bapp closed. Imported by the root `index.ts`
// before the router, because a wake starts JS with no screen and only code that runs while the
// bundle loads is there.
import { createBackgroundJobsRepository } from '@/repositories/background-jobs/create';
import { systemClock } from '@/services/clock';
import { nextScheduleAt } from '@/services/fetch-policy';

import { appServices } from './app-services';

const jobs = createBackgroundJobsRepository();

jobs.onWake(async () => {
  let services;
  try {
    services = await appServices();
  } catch {
    // The database did not open or migrate: no service runs, so hold the next scheduled wake here,
    // or background fetching would stop until bapp opens.
    await jobs.wakeAt(nextScheduleAt(systemClock.now())).catch(() => undefined);
    return;
  }
  try {
    await services.mailSync.background();
  } catch {
    // Nothing on screen to show it. The wake already held the next one. The error is not logged:
    // it can name the mailbox. A fetch that keeps failing shows in the error banner once bapp opens
    // and fetches in the foreground.
  }
});

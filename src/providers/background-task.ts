// Ticket 15: the background fetch a wake runs with bapp closed. Imported by the root `index.ts`
// before the router, because a wake starts JS with no screen and only code that runs while the
// bundle loads is there. The repeating background job runs this whether or not the last wake's JS
// started, so nothing here books the next wake (ADR 0002).
import { createBackgroundJobsRepository } from '@/repositories/background-jobs/create';
import { systemClock } from '@/services/clock';
import { wakeAgainIn } from '@/services/fetch-policy';

import { appServices } from './app-services';

const jobs = createBackgroundJobsRepository();

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

jobs.onWake(async () => {
  // The database did not open or migrate: nothing runs. The repeating job tries again.
  const services = await appServices().catch(() => null);
  if (!services) return;
  const startedAt = systemClock.now();
  try {
    // A wait due soon (the Gmail retry, a gap end, a pace window) runs inside this wake, which keeps
    // its expedited priority, rather than in a wake Android may hold back.
    for (let again = await services.mailSync.background(); again !== null; again = await services.mailSync.background()) {
      const ms = wakeAgainIn(again, startedAt, systemClock.now());
      if (ms === null) break;
      await sleep(ms);
    }
  } catch {
    // Nothing on screen to show it. The error is not logged: it can name the mailbox. The background
    // log has a "fetch failed" line, and a fetch that keeps failing shows in the error banner once
    // bapp opens and fetches in the foreground.
  }
});

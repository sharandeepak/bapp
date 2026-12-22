# Run background bank email fetches from a periodic job, not a chain of one-shot wakes

Changed by ADR 0003: subscriptions with reminders on also hold the job.

Ticket 15 held one WorkManager one-time request at a time. Each wake's JS booked the next one, for the earliest of the next scheduled fetch, a pending-payment follow-up or a paced wait. On the phone, fetches with bapp closed stopped after the first wake: one wake whose JS never started (in that build, R8 had stripped the reflective constructor expo-task-manager uses to build the task consumer) booked nothing, so nothing ran until bapp was opened again.

The schedule is now one `PeriodicWorkRequest` (`bapp-background-repeat`) with a network constraint, running the same worker and JS task. It repeats every 30 minutes from 07:00 to 23:00 and every 2 hours from 23:00 to 07:00, device local time. Each run sets the interval for the next run (at night, the time left to 07:00 when that is under 2 hours, never under 30 minutes) and switches it with `ExistingPeriodicWorkPolicy.UPDATE` only when it changes. `UPDATE` keeps the job's timing. A failed switch keeps the old interval. The job is registered while a mailbox is connected and cancelled when none is, and by Reset app.

One-off wakes stay for a Gmail notification and for waits still due when bapp leaves the foreground. They run as expedited work (`RUN_AS_NON_EXPEDITED_WORK_REQUEST` when the quota is spent) and book nothing after them. A retry, pace or gap wait runs inside the wake that found it, up to 2 minutes a wait and 4 minutes a wake, because expedited work cannot have an initial delay.

The +2, +5 and +10 minute pending-payment follow-ups run only while bapp is open. With bapp closed they were up to three extra wakes per return, each a process start and a Gmail call.

## Consequences

- A wake that fails to start its JS costs one interval, not every fetch after it.
- The switch to night lags by up to one day run: the first run after 23:00 can be 30 minutes late. The day starts on time, at a cost of about one extra switch a night.
- While a one-off wake waits inside itself, a Gmail notification's wake is deferred until it ends. The waiting wake picks the request up within 2 minutes; the deferred wake then finds nothing due.
- Android runs periodic work no more often than every 15 minutes, with flex, and holds it under standby buckets. Fetch times stay best effort.
- A payment paid with bapp closed right after returning is found by the schedule or a Gmail notification, not by follow-ups. Without "Faster email detection" that can be up to 30 minutes by day.
- An on-device background log (Settings > Payment detection > Background checks) records each wake's start, task, fetch result and end, with counts only, so the phone shows whether the schedule runs without adb.

## Considered options

- Keep the chain and harden it (a safety one-shot booked before the JS runs): still one missed start away from silence, and two requests per wake.
- A flat 30-minute periodic job day and night (Option A): simpler, but about 16 extra process starts and Gmail calls a night for alerts that rarely need a card. Option B, 2 hours at night, was picked for battery.
- `AlarmManager` exact alarms: needs `SCHEDULE_EXACT_ALARM`, which Play restricts to alarm and calendar apps, and wakes the phone off network constraints.

# Set reminders for two charges ahead, and keep the background job for subscriptions too

A subscription reminder must come with bapp closed for weeks. bapp has no server, so the phone holds every reminder.

**Two charges ahead.** `planReminders` returns the reminders for the next two charges, each planned on its own. "Keep it" on one charge leaves the next one's reminders set. With one charge planned, a person who answered and did not open bapp for a month got nothing before the next charge.

**One owner for the background job.** ADR 0002 held the repeating job only while a mailbox was connected. `RepeatingJob` now works out the interval from both needs and is the only caller of `repeatEvery` and `cancel`: the mail interval while a mailbox is connected, else every 12 hours while a subscription that is not cancelled has reminders on, else none. A subscription wake replans and makes no Gmail call.

**Alarms.** bapp declares `SCHEDULE_EXACT_ALARM`, which the person grants on Android's "Alarms & reminders" page. The last reminder before a trial ends, or before a charge at or above the alarm threshold, uses `setAlarmClock` and its own channel with the alarm sound. expo-notifications sets every other reminder exact too once that page is allowed, and inexact until then. bapp does not declare `USE_EXACT_ALARM`, which Google Play allows only for alarm, timer and calendar apps. ADR 0002 named the wrong permission of the two for that limit.

**No full-screen alarm.** Since Android 14, `USE_FULL_SCREEN_INTENT` is granted at install only to calling and alarm apps. For bapp it would show as a heads-up notification, and expo-notifications has no support for it. The final reminder is a heads-up notification that stays until it is answered.

**Calendar backup.** Off until turned on. It writes one event for each planned charge to a calendar the person picks, through `expo-calendar` and Android's calendar permission. It needs no new Google scope. The event title has the name and amount, and syncs to Google when that calendar does.

## Consequences

- The alarm sound plays once. It does not ring until dismissed.
- Android 14 and later deny "Alarms & reminders" on a fresh install. Until it is granted, the final reminder comes as a normal notification that may be late, and bapp shows a warning with a button.
- Android drops exact alarms when the permission is taken back, and every alarm at a restart or a force stop. expo-notifications sets them again after a restart. After a force stop nothing runs until bapp is opened, so bapp sets every reminder again when it starts.
- The repeating job still asks for a network connection, so a phone that stays offline does not replan. The two charges already set still remind.
- Google Play can change its rules for `SCHEDULE_EXACT_ALARM`. If it does, the final reminder becomes a normal notification, with no other code change.

## Considered options

- One charge ahead: simpler, but silent for a person who does not open bapp for a cycle.
- Plan a whole year ahead: up to 60 alarms for one weekly plan, all stale after a price or date change.
- Push notifications from a server: bapp has none (ADR 0001).

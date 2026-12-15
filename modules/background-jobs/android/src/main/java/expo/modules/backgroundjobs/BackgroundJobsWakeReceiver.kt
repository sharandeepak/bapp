package expo.modules.backgroundjobs

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Ticket 17: the notification listener (modules/sms-inbox, GmailTrigger) sends this explicit
 * broadcast when a Gmail notification names a supported bank. It holds a wake now, replacing the
 * one held, or after the wake running now (BackgroundJobsScheduler.wakeNow); the JS at that wake
 * fetches, then holds the next wake (schedule, follow-ups) again. Not exported: only bapp itself can send it.
 */
class BackgroundJobsWakeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    BackgroundJobsScheduler.wakeNow(context.applicationContext)
  }
}

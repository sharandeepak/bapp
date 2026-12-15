package expo.modules.backgroundjobs

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Ticket 17: the notification listener (modules/sms-inbox, GmailTrigger) sends this explicit
 * broadcast when a Gmail notification names a supported bank. It asks for an expedited one-off wake
 * now, or after the wakes running now (BackgroundJobsScheduler.wakeNow), and writes wake-asked to
 * the background log. The JS at that wake fetches and books nothing after it. Not exported: only
 * bapp itself can send it.
 */
class BackgroundJobsWakeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    BackgroundJobsScheduler.wakeNow(context.applicationContext)
  }
}

package expo.modules.backgroundjobs

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * bapp's background wakes (ticket 15, ADR 0002). Both run BackgroundJobsWorker, with network:
 * - the repeating job, the safety net: one unique WorkManager periodic job. Its interval follows the
 *   day and night schedule; the app changes it in place (UPDATE), which keeps its timing, and a
 *   failed change leaves the old one. It runs whether or not the last wake's JS started.
 * - a one-off wake now (a bank's Gmail notification, or a wait left when bapp leaves): expedited
 *   where the quota allows, else a regular wake. It holds nothing after it. Android forbids a delay
 *   on expedited work, so a wait due soon (the Gmail retry) runs inside the wake, in JS.
 * Android may run either later (Doze, standby buckets), never earlier.
 */
object BackgroundJobsScheduler {
  /** The one-off wake. The name the old chain of one-off wakes used, so a wake left from it is replaced. */
  private const val WAKE_NAME = "bapp-background-fetch"
  private const val REPEAT_NAME = "bapp-background-repeat"

  /** Worker input: what launched it, for the background log. */
  const val LAUNCH = "launch"
  const val LAUNCH_SCHEDULE = "schedule"
  const val LAUNCH_ONE_OFF = "one-off"

  /** Wakes running in this process now, both kinds. */
  val running = AtomicInteger(0)

  /** Guards `wakeAgain` with `running`, so a wake now asked as a wake ends is never lost. */
  private val lock = Any()

  /** Ticket 17: a wake now was asked while a wake ran. The last running wake asks for it as it ends. */
  private var wakeAgain = false

  private fun network() = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

  /**
   * Holds the repeating job at `intervalMs`. New, it first runs one interval from now. Waits until
   * WorkManager saved it, so a failure reaches the app.
   */
  fun repeatEvery(context: Context, intervalMs: Long) {
    val request = PeriodicWorkRequestBuilder<BackgroundJobsWorker>(intervalMs, TimeUnit.MILLISECONDS)
      .setInitialDelay(intervalMs, TimeUnit.MILLISECONDS)
      .setConstraints(network())
      .setInputData(workDataOf(LAUNCH to LAUNCH_SCHEDULE))
      .build()
    WorkManager.getInstance(context).enqueueUniquePeriodicWork(REPEAT_NAME, ExistingPeriodicWorkPolicy.UPDATE, request).result.get()
  }

  /**
   * A wake now. While a wake runs in this process, the wake asked would only wait for it (the app's
   * JS runs wakes one at a time), and that wake's JS takes a Gmail request it finds; so the last
   * running wake asks for it as it ends (`wakeEnded`). `wait`: block until WorkManager saved it. A
   * broadcast receiver runs on the main thread and does not wait; WorkManager still saves it.
   */
  fun wakeNow(context: Context, wait: Boolean = false) {
    BackgroundLog.event(context, "wake-asked")
    synchronized(lock) {
      if (running.get() > 0) {
        wakeAgain = true
        return
      }
    }
    enqueueNow(context, wait)
  }

  /** A wake ends. When a wake now was asked while wakes ran, the last one to end asks for it. */
  fun wakeEnded(context: Context) {
    val again = synchronized(lock) {
      val asked = running.decrementAndGet() == 0 && wakeAgain
      if (asked) wakeAgain = false
      asked
    }
    if (again) enqueueNow(context, wait = false)
  }

  fun cancel(context: Context) {
    val manager = WorkManager.getInstance(context)
    manager.cancelUniqueWork(WAKE_NAME).result.get()
    manager.cancelUniqueWork(REPEAT_NAME).result.get()
  }

  private fun enqueueNow(context: Context, wait: Boolean) {
    val request = OneTimeWorkRequestBuilder<BackgroundJobsWorker>()
      .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
      .setConstraints(network())
      .setInputData(workDataOf(LAUNCH to LAUNCH_ONE_OFF))
      .build()
    // Replaces a one-off wake not yet run (waiting for network). None runs now: `running` is 0.
    val operation = WorkManager.getInstance(context).enqueueUniqueWork(WAKE_NAME, ExistingWorkPolicy.REPLACE, request)
    if (wait) operation.result.get()
  }
}

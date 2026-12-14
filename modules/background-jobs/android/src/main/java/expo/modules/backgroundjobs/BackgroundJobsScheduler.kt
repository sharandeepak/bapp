package expo.modules.backgroundjobs

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * The one background wake bapp holds: a unique WorkManager one-time request with an initial delay
 * and a network constraint. Android may run it later (Doze, standby buckets), never earlier.
 */
object BackgroundJobsScheduler {
  private const val WORK_NAME = "bapp-background-fetch"

  /** Wakes running in this process now. */
  val running = AtomicInteger(0)

  /** Guards `wakeAgain` with `running`, so a wake now asked as a wake ends is never lost. */
  private val lock = Any()

  /** Ticket 17: a wake now was asked while a wake ran. The running wake asks for it as it ends. */
  private var wakeAgain = false

  /**
   * `wait`: block until WorkManager saved the request. A broadcast receiver runs on the main thread
   * and does not wait; WorkManager still saves it.
   */
  fun wakeIn(context: Context, delayMs: Long, wait: Boolean = true) {
    val request = OneTimeWorkRequestBuilder<BackgroundJobsWorker>()
      .setInitialDelay(delayMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .build()
    // Asked from inside a running wake (its JS holds the next one): replacing would cancel that
    // wake, so the new one waits for it to end, and its delay counts from then.
    val policy = if (running.get() > 0) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE
    val operation = WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, policy, request)
    if (wait) operation.result.get()
  }

  /**
   * Ticket 17: a Gmail notification asks for a wake now. While a wake runs, appending one would
   * queue it behind the next wake that wake's JS holds (up to 2 hours at night), and leave two
   * wakes chained for good; so the running wake asks for it as it ends (`wakeEnded`).
   */
  fun wakeNow(context: Context) {
    synchronized(lock) {
      if (running.get() > 0) {
        wakeAgain = true
        return
      }
    }
    wakeIn(context, 0L, wait = false)
  }

  /**
   * A wake ends. When a wake now was asked while it ran, replaces the wake its JS held with one now:
   * that wake's JS takes the request and holds the next wake again from the saved state.
   */
  fun wakeEnded(context: Context) {
    val again = synchronized(lock) {
      val asked = running.decrementAndGet() == 0 && wakeAgain
      if (asked) wakeAgain = false
      asked
    }
    if (again) wakeIn(context, 0L, wait = false)
  }

  fun cancel(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME).result.get()
  }
}

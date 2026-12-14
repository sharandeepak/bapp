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

  fun wakeIn(context: Context, delayMs: Long) {
    val request = OneTimeWorkRequestBuilder<BackgroundJobsWorker>()
      .setInitialDelay(delayMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .build()
    // Asked from inside a running wake (its JS holds the next one): replacing would cancel that
    // wake, so the new one waits for it to end, and its delay counts from then.
    val policy = if (running.get() > 0) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.REPLACE
    WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, policy, request).result.get()
  }

  fun cancel(context: Context) {
    WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME).result.get()
  }
}

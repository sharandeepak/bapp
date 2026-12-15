package expo.modules.backgroundjobs

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.SystemClock
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import expo.modules.interfaces.taskManager.TaskExecutionCallback
import expo.modules.interfaces.taskManager.TaskServiceProviderHelper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withTimeoutOrNull

/**
 * A background wake, from the repeating job or a one-off wake. Asks expo-task-manager to run bapp's
 * JS task (starting JS with no screen when bapp is closed) and waits for it to finish. Always
 * succeeds: the repeating job runs again whatever happened, and a failed periodic run would only
 * be retried with back-off. Writes worker-started, task-ran or task-missing and worker-ended to the
 * background log.
 */
class BackgroundJobsWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    BackgroundJobsScheduler.running.incrementAndGet()
    val startedAt = SystemClock.elapsedRealtime()
    // A wake left from the old chain of one-off wakes has no launch.
    val launch = inputData.getString(BackgroundJobsScheduler.LAUNCH) ?: BackgroundJobsScheduler.LAUNCH_ONE_OFF
    BackgroundLog.event(applicationContext, "worker-started", "launch" to launch)
    try {
      val service = TaskServiceProviderHelper.getTaskServiceImpl(applicationContext)
      val finished = service?.getTaskConsumers(applicationContext.packageName)
        .orEmpty()
        .filterIsInstance<BackgroundJobsConsumer>()
        .mapNotNull { consumer ->
          val done = CompletableDeferred<Unit>()
          if (consumer.execute(TaskExecutionCallback { done.complete(Unit) })) done else null
        }
      BackgroundLog.event(applicationContext, if (finished.isEmpty()) "task-missing" else "task-ran")
      // WorkManager stops a worker after 10 minutes. The JS wake ends within 4 minutes plus its fetches.
      withTimeoutOrNull(TIMEOUT_MS) { finished.awaitAll() }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // The class only: a message could name the mailbox.
      Log.w(TAG, "Wake failed: ${e.javaClass.simpleName}")
    } finally {
      BackgroundLog.event(applicationContext, "worker-ended", "seconds" to (SystemClock.elapsedRealtime() - startedAt) / 1000)
      BackgroundJobsScheduler.wakeEnded(applicationContext)
    }
    return Result.success()
  }

  /**
   * Android 11 and below run an expedited wake as a foreground service, which needs a notification:
   * a silent one on a minimal channel. Android 12 and later run it as an expedited job and never
   * call this, so no foreground service type is needed on Android 14 and later.
   */
  override suspend fun getForegroundInfo(): ForegroundInfo {
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = applicationContext.getSystemService(NotificationManager::class.java)
      if (manager.getNotificationChannel(CHANNEL) == null) {
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Background checks", NotificationManager.IMPORTANCE_MIN))
      }
      Notification.Builder(applicationContext, CHANNEL)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(applicationContext).setPriority(Notification.PRIORITY_MIN)
    }
    val notification = builder
      .setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle("Checking bank email")
      .setOngoing(true)
      .build()
    return ForegroundInfo(NOTIFICATION_ID, notification)
  }

  companion object {
    private const val TAG = "BappBackgroundJobs"
    private const val TIMEOUT_MS = 9 * 60 * 1000L
    private const val CHANNEL = "bapp_background_checks"
    private const val NOTIFICATION_ID = 4107
  }
}

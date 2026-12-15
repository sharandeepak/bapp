package expo.modules.backgroundjobs

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import expo.modules.interfaces.taskManager.TaskExecutionCallback
import expo.modules.interfaces.taskManager.TaskServiceProviderHelper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.withTimeoutOrNull

/**
 * A background wake. Asks expo-task-manager to run bapp's JS task (starting JS with no screen when
 * bapp is closed) and waits for it to finish. Always succeeds: the JS holds the next wake itself,
 * and a failed request would fail a wake appended after it.
 */
class BackgroundJobsWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  override suspend fun doWork(): Result {
    BackgroundJobsScheduler.running.incrementAndGet()
    try {
      val service = TaskServiceProviderHelper.getTaskServiceImpl(applicationContext) ?: return Result.success()
      val finished = service.getTaskConsumers(applicationContext.packageName)
        .filterIsInstance<BackgroundJobsConsumer>()
        .map { consumer ->
          val done = CompletableDeferred<Unit>()
          if (!consumer.execute(TaskExecutionCallback { done.complete(Unit) })) done.complete(Unit)
          done
        }
      // WorkManager stops a worker after 10 minutes.
      withTimeoutOrNull(TIMEOUT_MS) { finished.awaitAll() }
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      // The class only: a message could name the mailbox.
      Log.w(TAG, "Wake failed: ${e.javaClass.simpleName}")
    } finally {
      BackgroundJobsScheduler.wakeEnded(applicationContext)
    }
    return Result.success()
  }

  companion object {
    private const val TAG = "BappBackgroundJobs"
    private const val TIMEOUT_MS = 9 * 60 * 1000L
  }
}

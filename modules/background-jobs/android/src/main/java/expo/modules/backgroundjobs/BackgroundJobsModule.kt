package expo.modules.backgroundjobs

import android.os.SystemClock
import expo.modules.interfaces.taskManager.TaskManagerInterface
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Background jobs for bank email (ticket 15, ADR 0002): a WorkManager periodic job and one-off
 * expedited wakes, which run bapp's JS task through expo-task-manager, and the background log.
 * expo-background-task was not used: it has one fixed repeat interval for the whole app and no
 * one-off wake, which the day and night schedule and the Gmail notification wake need.
 */
class BackgroundJobsModule : Module() {
  private val taskManager by lazy { appContext.legacyModule<TaskManagerInterface>() }

  override fun definition() = ModuleDefinition {
    Name("BappBackgroundJobs")

    AsyncFunction("registerAsync") { taskName: String ->
      val manager = taskManager ?: throw TaskManagerMissingException()
      manager.registerTask(taskName, BackgroundJobsConsumer::class.java, emptyMap<String, Any>())
    }

    AsyncFunction("repeatEveryAsync") { intervalMs: Double ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundJobsScheduler.repeatEvery(context.applicationContext, intervalMs.toLong())
    }

    AsyncFunction("wakeNowAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundJobsScheduler.wakeNow(context.applicationContext, wait = true)
    }

    AsyncFunction("cancelAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundJobsScheduler.cancel(context.applicationContext)
    }

    // When the phone last started, in epoch ms. A reminder due before it was lost: Android clears alarms at power off.
    AsyncFunction("bootedAtAsync") {
      (System.currentTimeMillis() - SystemClock.elapsedRealtime()).toDouble()
    }

    AsyncFunction("appendLogAsync") { json: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundLog.appendJson(context.applicationContext, json)
    }

    AsyncFunction("readLogAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundLog.read(context.applicationContext)
    }

    AsyncFunction("clearLogAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundLog.clear(context.applicationContext)
    }
  }
}

class TaskManagerMissingException : CodedException(message = "expo-task-manager is missing from this build")

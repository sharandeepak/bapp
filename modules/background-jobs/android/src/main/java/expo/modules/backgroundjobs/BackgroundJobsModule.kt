package expo.modules.backgroundjobs

import expo.modules.interfaces.taskManager.TaskManagerInterface
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Background jobs for bank email (ticket 15): one WorkManager wake at a time, which runs bapp's JS
 * task through expo-task-manager. expo-background-task was not used: it has one fixed repeat
 * interval for the whole app and no one-off wake at a time, which the +2, +5 and +10 minute
 * follow-ups and the day and night schedule need.
 */
class BackgroundJobsModule : Module() {
  private val taskManager by lazy { appContext.legacyModule<TaskManagerInterface>() }

  override fun definition() = ModuleDefinition {
    Name("BappBackgroundJobs")

    AsyncFunction("registerAsync") { taskName: String ->
      val manager = taskManager ?: throw TaskManagerMissingException()
      manager.registerTask(taskName, BackgroundJobsConsumer::class.java, emptyMap<String, Any>())
    }

    AsyncFunction("wakeInAsync") { delayMs: Double ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundJobsScheduler.wakeIn(context.applicationContext, delayMs.toLong())
    }

    AsyncFunction("cancelAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      BackgroundJobsScheduler.cancel(context.applicationContext)
    }
  }
}

class TaskManagerMissingException : CodedException(message = "expo-task-manager is missing from this build")

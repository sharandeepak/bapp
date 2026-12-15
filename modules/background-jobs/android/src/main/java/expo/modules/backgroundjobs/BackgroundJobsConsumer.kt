package expo.modules.backgroundjobs

import android.content.Context
import expo.modules.interfaces.taskManager.TaskConsumer
import expo.modules.interfaces.taskManager.TaskConsumerInterface
import expo.modules.interfaces.taskManager.TaskExecutionCallback
import expo.modules.interfaces.taskManager.TaskInterface
import expo.modules.interfaces.taskManager.TaskManagerUtilsInterface

/**
 * The expo-task-manager consumer for bapp's background fetch task. expo-task-manager saves the
 * registration and builds this again in a cold process, so the worker can find the task and run it.
 * Scheduling is the worker's own (BackgroundJobsScheduler), not the consumer's.
 */
class BackgroundJobsConsumer(context: Context?, taskManagerUtils: TaskManagerUtilsInterface?) :
  TaskConsumer(context, taskManagerUtils), TaskConsumerInterface {

  private var task: TaskInterface? = null

  override fun taskType(): String = TASK_TYPE

  override fun didRegister(task: TaskInterface) {
    this.task = task
  }

  override fun didUnregister() {
    task = null
  }

  /** Runs the JS task: in the running JS, or in a headless one expo-task-manager starts. False when none is registered. */
  fun execute(callback: TaskExecutionCallback): Boolean {
    val current = task ?: return false
    taskManagerUtils.executeTask(current, null, callback)
    return true
  }

  companion object {
    private const val TASK_TYPE = "bapp-background-jobs"
  }
}

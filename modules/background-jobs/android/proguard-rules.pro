# WorkManager creates its Room database by reflection through the no-arg constructor.
# R8 in the release build strips it, and the app crashes on launch in
# androidx.startup.InitializationProvider (NoSuchMethodException WorkDatabase_Impl.<init>).
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }

# expo-task-manager saves the task consumer's class name and builds it again by reflection, also in
# a cold process at a background wake: Class.forName, then the (Context, TaskManagerUtilsInterface)
# constructor. Nothing calls that constructor directly, so R8 strips it (and may rename the class),
# and the task never registers: a wake then finds no JS task to run.
-keep class expo.modules.backgroundjobs.BackgroundJobsConsumer {
  <init>(android.content.Context, expo.modules.interfaces.taskManager.TaskManagerUtilsInterface);
}
# WorkManager saves the worker's class name with each request and builds it by reflection. Kept by
# name, so a job saved by one build still runs after an update renames nothing.
-keep class expo.modules.backgroundjobs.BackgroundJobsWorker {
  public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# WorkManager creates its Room database by reflection through the no-arg constructor.
# R8 in the release build strips it, and the app crashes on launch in
# androidx.startup.InitializationProvider (NoSuchMethodException WorkDatabase_Impl.<init>).
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }

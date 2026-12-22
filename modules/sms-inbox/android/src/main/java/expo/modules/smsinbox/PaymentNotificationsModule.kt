package expo.modules.smsinbox

import android.content.ComponentName
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** SPEC.md D25: reading other apps' notifications is off. Turn it on with NOTIFICATION_READING in src/lib/features.ts. */
private const val NOTIFICATION_READING = false

/**
 * Payment notifications (.scratch/payment-signals/spec.md). The JS side is
 * src/repositories/payment-notifications/native.ts. Lists cross the bridge as JSON strings.
 */
class PaymentNotificationsModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun granted(): Boolean = NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

  override fun definition() = ModuleDefinition {
    Name("PaymentNotifications")

    // Opening bapp after a force stop asks Android to bind the listener again (story 34).
    OnCreate {
      if (!NOTIFICATION_READING) return@OnCreate
      val ctx = appContext.reactContext ?: return@OnCreate
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N &&
        !PaymentNotificationListener.connected &&
        NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.packageName)
      ) {
        NotificationListenerService.requestRebind(ComponentName(ctx, PaymentNotificationListener::class.java))
      }
    }

    // "granted" or "undetermined". Android has no "denied" for notification access.
    AsyncFunction("accessAsync") {
      if (granted()) "granted" else "undetermined"
    }

    AsyncFunction("openAccessSettingsAsync") {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    AsyncFunction("statusAsync") {
      NotificationSignalStore.statusJson(context, PaymentNotificationListener.connected)
    }

    AsyncFunction("readSinceAsync") { sinceMs: Double ->
      NotificationSignalStore.queueJson(context, sinceMs.toLong())
    }

    AsyncFunction("configureAsync") { json: String ->
      NotificationSignalStore.writeConfig(context, json)
    }

    AsyncFunction("listSamplesAsync") {
      NotificationSignalStore.samplesJson(context)
    }

    AsyncFunction("clearSamplesAsync") {
      NotificationSignalStore.clearSamples(context)
    }

    // Ticket 17: `{ enabled, senderNames }` for the Gmail watch.
    AsyncFunction("configureGmailAsync") { json: String ->
      NotificationSignalStore.writeGmailConfig(context, json)
    }

    // Ticket 17: epoch ms of the newest Gmail request not yet taken, 0 for none. Clears it.
    AsyncFunction("takeGmailRequestAsync") {
      NotificationSignalStore.takeGmailRequest(context).toDouble()
    }
  }
}

package expo.modules.smsinbox

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Reads payment notifications from the UPI apps selected in Settings (.scratch/payment-signals/spec.md).
 * Notifications from any other package are ignored. Each one is parsed here; only the parsed
 * amount, payee, reference and time are queued for the app's next scan, and the outside-payment
 * card opens under the same rules as for a bank SMS, including the duplicate rule.
 */
class PaymentNotificationListener : NotificationListenerService() {
  companion object {
    /** True while Android has the listener bound. False after a force stop until bapp opens again. */
    @Volatile var connected: Boolean = false
  }

  override fun onListenerConnected() {
    connected = true
    NotificationSignalStore.markConnected(this, System.currentTimeMillis())
  }

  override fun onListenerDisconnected() {
    connected = false
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val config = NotificationSignalStore.config(this)
    if (!config.enabled && !config.samples) return
    val app = config.packages[sbn.packageName] ?: return
    val notification = sbn.notification ?: return
    // A group summary repeats its children ("2 payments"); the children carry the payments.
    if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

    val extras = notification.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
    val body = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
    val debit = UpiNotificationParser.parse(title, body)
    if (config.samples) NotificationSignalStore.addSample(this, app, sbn.postTime, title, body, debit != null)
    if (!config.enabled || debit == null) return

    // Null: Android updated a notification already queued ("Processing" then "Paid" counts once).
    val id = NotificationSignalStore.append(this, sbn.key, app, sbn.postTime, debit) ?: return
    val signal = CardSignal(id, "notification", debit.amount, debit.upiRef, debit.payeeUpiId, System.currentTimeMillis())
    PaymentCard.handle(this, debit, signal, sourceEnabled = true, sourceLabel = APP_NAMES[app])
  }
}

/** Display names, as UPI_APP_NAMES in src/services/payment-service.ts. */
private val APP_NAMES = mapOf("gpay" to "GPay", "phonepe" to "PhonePe", "paytm" to "Paytm", "cred" to "CRED", "bhim" to "BHIM")

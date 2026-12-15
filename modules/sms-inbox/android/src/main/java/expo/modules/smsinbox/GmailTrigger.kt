package expo.modules.smsinbox

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.service.notification.StatusBarNotification

/**
 * Ticket 17, faster email detection (.scratch/bank-email/spec.md, fetch triggers). With "Faster
 * email detection" on and a mailbox connected, the listener also watches the Gmail app. It reads
 * only a notification's sender name (its title), matches it against the supported banks' names the
 * app published, and asks for a fetch: it saves the time it asked and asks Android for a background
 * wake now, and writes gmail-matched to the background log. The subject, the text and the sender
 * name itself are never parsed, stored or logged.
 */
object GmailTrigger {
  /** Gmail and Gmail Go. */
  val PACKAGES = setOf("com.google.android.gm", "com.google.android.gm.lite")

  /** The background-jobs module's receiver that holds a wake now (modules/background-jobs). */
  private const val WAKE_RECEIVER = "expo.modules.backgroundjobs.BackgroundJobsWakeReceiver"

  fun handle(context: Context, sbn: StatusBarNotification) {
    val config = NotificationSignalStore.gmailConfig(context)
    if (!config.enabled || config.senderNames.isEmpty()) return
    val notification = sbn.notification ?: return
    // A group summary ("2 new messages") repeats its children, which each carry their sender.
    if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
    val sender = notification.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
    if (!GmailSenderMatch.matches(sender, config.senderNames)) return
    // The event alone: never the sender name or the text.
    BackgroundLogWriter.event(context, "gmail-matched")
    NotificationSignalStore.markGmailRequest(context, System.currentTimeMillis())
    // An explicit broadcast inside bapp: the sms-inbox module has no WorkManager of its own.
    context.sendBroadcast(Intent().setClassName(context.packageName, WAKE_RECEIVER))
  }
}

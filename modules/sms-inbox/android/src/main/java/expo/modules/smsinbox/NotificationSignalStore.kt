package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** What the app asked the listener to read (`configureAsync`). `packages` maps package name to app id. */
data class ReaderConfig(val enabled: Boolean, val samples: Boolean, val packages: Map<String, String>)

/** Ticket 17 (`configureGmailAsync`): whether to watch the Gmail app, and the bank sender names to match. */
data class GmailConfig(val enabled: Boolean, val senderNames: List<String>)

/**
 * Device-only storage for the payment notification listener (.scratch/payment-signals/spec.md):
 * the app's config, the queue of parsed payments the app reads on each scan, opt-in masked samples,
 * and the listener's last-seen times. Full notification text is never stored, except masked samples.
 * The listener writes on the main thread and the module reads on a background thread, so every
 * method is synchronized and writes with commit.
 */
object NotificationSignalStore {
  private const val FILE = "bapp_payment_notifications"
  private const val CONFIG = "config"
  private const val QUEUE = "queue"
  private const val KEYS = "keys"
  private const val SAMPLES = "samples"
  private const val CONNECTED_AT = "connectedAtMs"
  private const val LAST_PAYMENT_AT = "lastPaymentAtMs"
  private const val LAST_BY_APP = "lastPaymentByApp"
  private const val GMAIL_CONFIG = "gmailConfig"
  /** Ticket 17: when a Gmail notification last asked for a fetch, until the app takes it. */
  private const val GMAIL_REQUEST_AT = "gmailRequestAtMs"

  /** The app reads the queue on every open; older rows are long read. */
  private const val MAX_QUEUE = 200
  /** Notification keys remembered to spot an update of a notification already queued. */
  private const val MAX_KEYS = 50
  /** Story 28: the last 20 samples. */
  private const val MAX_SAMPLES = 20

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

  @Synchronized
  fun writeConfig(context: Context, json: String) {
    val edit = prefs(context).edit().putString(CONFIG, json)
    val samples = try {
      JSONObject(json).optBoolean("samples", false)
    } catch (e: Exception) {
      false
    }
    if (!samples) edit.remove(SAMPLES)
    edit.commit()
  }

  /** Reads nothing until the app has sent a config. */
  @Synchronized
  fun config(context: Context): ReaderConfig {
    val raw = prefs(context).getString(CONFIG, null) ?: return ReaderConfig(false, false, emptyMap())
    return try {
      val o = JSONObject(raw)
      val packages = o.optJSONObject("packages") ?: JSONObject()
      ReaderConfig(
        enabled = o.optBoolean("enabled", false),
        samples = o.optBoolean("samples", false),
        packages = packages.keys().asSequence().associateWith { packages.optString(it) }.filterValues { it.isNotEmpty() },
      )
    } catch (e: Exception) {
      ReaderConfig(false, false, emptyMap())
    }
  }

  @Synchronized
  fun writeGmailConfig(context: Context, json: String) {
    prefs(context).edit().putString(GMAIL_CONFIG, json).commit()
  }

  /** Watches nothing until the app has sent a config. */
  @Synchronized
  fun gmailConfig(context: Context): GmailConfig {
    val raw = prefs(context).getString(GMAIL_CONFIG, null) ?: return GmailConfig(false, emptyList())
    return try {
      val o = JSONObject(raw)
      val names = o.optJSONArray("senderNames") ?: JSONArray()
      GmailConfig(o.optBoolean("enabled", false), (0 until names.length()).map { names.optString(it) }.filter { it.isNotBlank() })
    } catch (e: Exception) {
      GmailConfig(false, emptyList())
    }
  }

  /**
   * Keeps the newest request not yet taken: several before the app reads them are one fetch, and a
   * fetch that started after the newest served them all. The one asked last, even if the clock moved back.
   */
  @Synchronized
  fun markGmailRequest(context: Context, atMs: Long) {
    prefs(context).edit().putLong(GMAIL_REQUEST_AT, atMs).commit()
  }

  /** The request's time in epoch ms, 0 for none, and clears it. */
  @Synchronized
  fun takeGmailRequest(context: Context): Long {
    val p = prefs(context)
    val at = p.getLong(GMAIL_REQUEST_AT, 0L)
    if (at != 0L) p.edit().remove(GMAIL_REQUEST_AT).commit()
    return at
  }

  /**
   * Queues a parsed payment and returns its new signal id ("n-<app>-<uuid>"), or null when `key` is an
   * update of a notification already queued for the same payment (same amount, no reference
   * conflict, within `windowMs`): Android updated it in place, so it stays one signal. `windowMs` is
   * the duplicate window from the card's published state. Null (the app has not published since
   * install or update) keeps only the window-free part: the same key with the same amount and the
   * same reference is the same payment. Anything less is queued, because a payment counted twice
   * shows in the app and can be deleted, while one dropped here would be lost without a trace.
   */
  @Synchronized
  fun append(context: Context, key: String, app: String, postedAtMs: Long, debit: DebitSms, windowMs: Long?): String? {
    val p = prefs(context)
    val keys = jsonObject(p.getString(KEYS, null))
    val earlier = keys.optJSONObject(key)
    if (earlier != null && isUpdate(earlier, debit, postedAtMs, windowMs)) return null

    // Same shape as notificationSignalId in notification-parse.ts: Entry detail reads the app from it.
    val id = "n-$app-" + UUID.randomUUID().toString()
    val row = JSONObject().apply {
      put("id", id)
      put("app", app)
      put("postedAtMs", postedAtMs)
      put("amount", debit.amount)
      put("payeeUpiId", debit.payeeUpiId ?: JSONObject.NULL)
      put("payeeName", debit.payeeName ?: JSONObject.NULL)
      put("upiRef", debit.upiRef ?: JSONObject.NULL)
    }
    val queue = (jsonList(p.getString(QUEUE, null)) + row).takeLast(MAX_QUEUE)

    keys.put(key, JSONObject().apply {
      put("amount", debit.amount)
      put("upiRef", debit.upiRef ?: JSONObject.NULL)
      put("postedAtMs", postedAtMs)
    })
    val newestKeys = keys.keys().asSequence().toList()
      .sortedByDescending { keys.optJSONObject(it)?.optLong("postedAtMs", 0L) ?: 0L }
      .take(MAX_KEYS)
    val trimmed = JSONObject()
    for (k in newestKeys) trimmed.put(k, keys.optJSONObject(k))

    val byApp = jsonObject(p.getString(LAST_BY_APP, null))
    byApp.put(app, maxOf(byApp.optLong(app, 0L), postedAtMs))
    p.edit()
      .putString(QUEUE, toArray(queue).toString())
      .putString(KEYS, trimmed.toString())
      .putLong(LAST_PAYMENT_AT, maxOf(p.getLong(LAST_PAYMENT_AT, 0L), postedAtMs))
      .putString(LAST_BY_APP, byApp.toString())
      .commit()
    return id
  }

  /** Queue rows posted at or after `sinceMs`, oldest first, as a JSON array. */
  @Synchronized
  fun queueJson(context: Context, sinceMs: Long): String {
    val rows = jsonList(prefs(context).getString(QUEUE, null))
      .filter { it.optLong("postedAtMs", 0L) >= sinceMs }
      .sortedBy { it.optLong("postedAtMs", 0L) }
    return toArray(rows).toString()
  }

  /** Story 28: keeps the newest 20, digits masked. Kept for every notification from a selected app, parsed or not. */
  @Synchronized
  fun addSample(context: Context, app: String, postedAtMs: Long, title: String, body: String, parsed: Boolean) {
    val sample = JSONObject().apply {
      put("app", app)
      put("postedAtMs", postedAtMs)
      put("title", UpiNotificationParser.maskDigits(title))
      put("body", UpiNotificationParser.maskDigits(body))
      put("parsed", parsed)
    }
    val list = (listOf(sample) + jsonList(prefs(context).getString(SAMPLES, null))).take(MAX_SAMPLES)
    prefs(context).edit().putString(SAMPLES, toArray(list).toString()).commit()
  }

  @Synchronized
  fun samplesJson(context: Context): String = prefs(context).getString(SAMPLES, "[]") ?: "[]"

  @Synchronized
  fun clearSamples(context: Context) {
    prefs(context).edit().remove(SAMPLES).commit()
  }

  @Synchronized
  fun markConnected(context: Context, atMs: Long) {
    prefs(context).edit().putLong(CONNECTED_AT, atMs).commit()
  }

  /** `{ connected, connectedAtMs, lastPaymentAtMs, lastPaymentByApp }`; 0 means never. */
  @Synchronized
  fun statusJson(context: Context, connected: Boolean): String {
    val p = prefs(context)
    return JSONObject().apply {
      put("connected", connected)
      put("connectedAtMs", p.getLong(CONNECTED_AT, 0L))
      put("lastPaymentAtMs", p.getLong(LAST_PAYMENT_AT, 0L))
      put("lastPaymentByApp", jsonObject(p.getString(LAST_BY_APP, null)))
    }.toString()
  }

  private fun isUpdate(earlier: JSONObject, debit: DebitSms, postedAtMs: Long, windowMs: Long?): Boolean {
    if (earlier.optLong("amount", -1L) != debit.amount) return false
    val ref = if (earlier.isNull("upiRef")) null else earlier.optString("upiRef")
    if (ref != null && debit.upiRef != null) return ref == debit.upiRef
    if (windowMs == null) return false
    return Math.abs(postedAtMs - earlier.optLong("postedAtMs", 0L)) <= windowMs
  }

  private fun jsonObject(raw: String?): JSONObject =
    try {
      if (raw == null) JSONObject() else JSONObject(raw)
    } catch (e: Exception) {
      JSONObject()
    }

  private fun jsonList(raw: String?): List<JSONObject> =
    try {
      val array = JSONArray(raw ?: "[]")
      (0 until array.length()).mapNotNull { array.optJSONObject(it) }
    } catch (e: Exception) {
      emptyList()
    }

  private fun toArray(rows: List<JSONObject>): JSONArray = JSONArray().also { array -> rows.forEach { array.put(it) } }
}

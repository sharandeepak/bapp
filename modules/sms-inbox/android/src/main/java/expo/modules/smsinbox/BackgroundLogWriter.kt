package expo.modules.smsinbox

import android.content.Context
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * Writes this module's lines to the background log (ticket 15 follow-up): a bank's Gmail notification
 * matched, and the wallet card asked to open for a bank email debit. The log is owned by
 * modules/background-jobs (BackgroundLog.kt), which this module cannot depend on, so this writer uses
 * the same file, key, limit, line shape and lock. Counts and fixed words only: never the notification's
 * text, the sender name, an address or a mailbox.
 */
object BackgroundLogWriter {
  private const val FILE = "bapp_background_log"
  private const val KEY = "lines"
  const val LIMIT = 200

  /** Writes one event now. Never throws: the log must never stop the listener or the card. */
  fun event(context: Context, name: String, vararg fields: Pair<String, Any>) {
    try {
      val line = JSONObject().put("at", System.currentTimeMillis()).put("event", name)
      for ((key, value) in fields) line.put(key, value)
      val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
      // The same SharedPreferences object in every module of this process, so both writers lock it.
      synchronized(prefs) {
        prefs.edit().putString(KEY, appended(prefs.getString(KEY, null), line).toString()).commit()
      }
    } catch (e: Exception) {
      // Dropped: the log is a record, never a reason to fail.
    }
  }

  /** `raw` with `line` added at the end, keeping the newest `limit` lines. Unreadable `raw` starts empty. */
  fun appended(raw: String?, line: JSONObject, limit: Int = LIMIT): JSONArray {
    val old = try {
      JSONArray(raw ?: "[]")
    } catch (e: JSONException) {
      JSONArray()
    }
    val kept = JSONArray()
    val from = maxOf(0, old.length() + 1 - limit)
    for (i in from until old.length()) kept.put(old.get(i))
    kept.put(line)
    return kept
  }
}

package expo.modules.backgroundjobs

import android.content.Context
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/**
 * The background log (ticket 15 follow-up): the last 200 background events, on the device only, so
 * you can see on the phone whether checks run with bapp closed (Settings > Payment detection >
 * Background checks). One JSON array of line objects in one SharedPreferences file, which
 * modules/sms-inbox writes too (BackgroundLogWriter.kt, same file, key, limit and lock). A line is
 * `{"at": epoch ms, "event": name, ...}` with counts and fixed words only: never email text, sender
 * names, addresses or a mailbox. The app reads it through src/repositories/background-log/native.ts.
 */
object BackgroundLog {
  const val FILE = "bapp_background_log"
  const val KEY = "lines"
  const val LIMIT = 200

  /** Writes one event now. Never throws: the log must never stop a wake. */
  fun event(context: Context, name: String, vararg fields: Pair<String, Any>) {
    val line = JSONObject().put("at", System.currentTimeMillis()).put("event", name)
    for ((key, value) in fields) line.put(key, value)
    append(context, line)
  }

  /** Adds a line the app wrote (JSON). Throws when it is not a JSON object. */
  fun appendJson(context: Context, json: String) {
    append(context, JSONObject(json))
  }

  fun read(context: Context): String {
    val prefs = prefs(context)
    synchronized(prefs) { return prefs.getString(KEY, "[]") ?: "[]" }
  }

  fun clear(context: Context) {
    val prefs = prefs(context)
    synchronized(prefs) { prefs.edit().remove(KEY).commit() }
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

  private fun append(context: Context, line: JSONObject) {
    try {
      val prefs = prefs(context)
      // The same SharedPreferences object in every module of this process, so both writers lock it.
      synchronized(prefs) {
        prefs.edit().putString(KEY, appended(prefs.getString(KEY, null), line).toString()).commit()
      }
    } catch (e: Exception) {
      // Dropped: the log is a record, never a reason for a wake to fail.
    }
  }

  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)
}

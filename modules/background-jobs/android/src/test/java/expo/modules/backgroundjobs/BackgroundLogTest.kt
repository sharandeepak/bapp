package expo.modules.backgroundjobs

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** Ticket 15 follow-up: the background log keeps the newest 200 lines, oldest first. */
class BackgroundLogTest {
  private fun line(n: Int) = JSONObject().put("at", n.toLong()).put("event", "task-ran")

  private fun stored(count: Int): String {
    val lines = JSONArray()
    for (i in 1..count) lines.put(line(i))
    return lines.toString()
  }

  private fun times(lines: JSONArray) = (0 until lines.length()).map { lines.getJSONObject(it).getLong("at") }

  private data class Row(val case: String, val raw: String?, val limit: Int, val expected: List<Long>)

  @Test
  fun appended() {
    val rows = listOf(
      Row("nothing stored: one line", null, 3, listOf(9L)),
      Row("empty store: one line", "[]", 3, listOf(9L)),
      Row("unreadable store: starts again", "{oops", 3, listOf(9L)),
      Row("under the limit: added at the end", stored(2), 3, listOf(1L, 2L, 9L)),
      Row("at the limit: the oldest goes", stored(3), 3, listOf(2L, 3L, 9L)),
      Row("over the limit (an older build): trimmed to it", stored(5), 3, listOf(4L, 5L, 9L)),
    )
    for (row in rows) {
      assertEquals(row.case, row.expected, times(BackgroundLog.appended(row.raw, line(9), row.limit)))
    }
  }

  @Test
  fun limitMatchesTheApp() {
    // src/repositories/background-log/index.ts BACKGROUND_LOG_LIMIT.
    assertEquals(200, BackgroundLog.LIMIT)
  }
}

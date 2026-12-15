package expo.modules.smsinbox

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Runs modules/sms-inbox/contract/gmail-senders.json, the rows src/services/gmail-trigger.test.ts
 * runs against `senderMatches`, against GmailSenderMatch. Each failure names the row.
 */
class GmailSenderMatchTest {
  private val contract: JSONObject = JSONObject(
    javaClass.classLoader!!.getResourceAsStream("gmail-senders.json")!!.bufferedReader(Charsets.UTF_8).use { it.readText() },
  )

  @Test
  fun rows() {
    val names = contract.getJSONArray("names").let { a -> (0 until a.length()).map { a.getString(it) } }
    val rows = contract.getJSONArray("rows")
    for (i in 0 until rows.length()) {
      val row = rows.getJSONObject(i)
      assertEquals(row.getString("case"), row.getBoolean("expected"), GmailSenderMatch.matches(row.getString("title"), names))
    }
  }
}

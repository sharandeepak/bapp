package expo.modules.smsinbox

import java.util.Locale

/**
 * Kotlin copy of `senderMatches` and `senderKey` in src/lib/sender-match.ts (ticket 17). The
 * listener matches a Gmail notification's sender name on the phone. Keep the two in step: change
 * both, and add the row to modules/sms-inbox/contract/gmail-senders.json, which both run.
 */
object GmailSenderMatch {
  /** Lower case, every run of characters that are not letters or digits as one space, trimmed. */
  fun key(text: String): String {
    val out = StringBuilder()
    var gap = false
    for (c in text.lowercase(Locale.ROOT)) {
      if (c.isLetter() || c.isDigit()) {
        if (gap && out.isNotEmpty()) out.append(' ')
        out.append(c)
        gap = false
      } else {
        gap = true
      }
    }
    return out.toString()
  }

  /** Whether `title` holds one of `names` as whole words, case and punctuation aside. */
  fun matches(title: String?, names: List<String>): Boolean {
    if (title == null) return false
    val sender = " ${key(title)} "
    return names.any { name ->
      val k = key(name)
      k.isNotEmpty() && sender.contains(" $k ")
    }
  }
}

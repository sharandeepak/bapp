package expo.modules.smsinbox

import java.math.BigDecimal

/**
 * Kotlin copy of `parseUpiNotification` in src/services/notification-parse.ts
 * (.scratch/payment-signals/spec.md, parsing notifications). The listener parses on the phone and
 * keeps only the parsed fields, so it cannot call the TypeScript parser. Keep the two in step:
 * change a pattern in both, and add the sample to notification-parse.test.ts.
 * notification-parse-kotlin.test.ts fails when the pattern lists drift.
 */
object UpiNotificationParser {
  private val I = RegexOption.IGNORE_CASE

  private val SUCCESS_WORD = Regex("\\b(?:paid|sent|debited|successful(?:ly)?)\\b", I)
  private val REJECT_WORD =
    Regex("\\b(?:received|requests?|requested|failed|declined|pending|processing|cashback|rewards?|offers?|reminder|due|refund(?:ed)?|credited|reversed|won)\\b", I)
  private val AMOUNT = Regex("(?:₹|\\bRs\\.?|\\bINR)\\s*(\\d[\\d,]*(?:\\.\\d+)?)", I)
  private val UPI_ID = Regex("([a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{1,63})(?![a-z0-9@]|\\.[a-z0-9])", I)
  private val REF = Regex("\\b(?:UPI\\s*)?(?:Ref(?:erence)?|RRN|UTR|Txn(?:\\s*ID)?|Transaction\\s*ID)(?:\\s*No\\.?|no)?\\s*[:.]?\\s*(\\d{12})(?!\\d)", I)
  private val NAME_TO = Regex("\\bto\\s+(.+?)\\s*(?:\\b(?:using|via|from|on|with|through|for|successfully|successful)\\b|[.!,](?:\\s|$)|\\n|$)", I)
  private val NOT_A_NAME = Regex("\\b(?:paid|sent|payments?|successful(?:ly)?|debited|transaction|upi|money|bank|google pay|gpay|phonepe|paytm|cred|bhim)\\b", I)
  private val HAS_LETTER = Regex("[a-z]", I)
  private val HAS_DIGIT = Regex("\\d")

  /** A successful outgoing UPI payment, or null. Amount in paise. */
  fun parse(title: String, body: String): DebitSms? {
    val text = listOf(title, body).filter { it.isNotBlank() }.joinToString("\n")
    if (!SUCCESS_WORD.containsMatchIn(text) || REJECT_WORD.containsMatchIn(text)) return null
    val amount = AMOUNT.find(text)?.groupValues?.get(1)?.let(::toPaise) ?: return null
    if (amount <= 0) return null
    return DebitSms(
      amount = amount,
      payeeUpiId = UPI_ID.find(text)?.groupValues?.get(1),
      payeeName = payeeName(text, title),
      upiRef = REF.find(text)?.groupValues?.get(1),
    )
  }

  /** Story 28: every ASCII digit becomes "#", as `maskDigits` does. */
  fun maskDigits(text: String): String = text.map { if (it in '0'..'9') '#' else it }.joinToString("")

  private fun payeeName(text: String, title: String): String? {
    val named = NAME_TO.find(text)?.groupValues?.get(1)?.trim()
    if (!named.isNullOrEmpty()) return if (!named.contains('@') && HAS_LETTER.containsMatchIn(named)) named else null
    val t = title.trim()
    if (t.isNotEmpty() && HAS_LETTER.containsMatchIn(t) && !HAS_DIGIT.containsMatchIn(t) && !t.contains('@') && !NOT_A_NAME.containsMatchIn(t)) return t
    return null
  }

  /**
   * "1,234.50" to 123450. Null for anything that is not whole paise, such as "1.234", and for more
   * than 2 decimals even when they are zeros ("1.000"), as `parseAmountInput` does.
   */
  private fun toPaise(text: String): Long? =
    if (text.substringAfter('.', "").length > 2) null
    else try {
      BigDecimal(text.replace(",", "")).movePointRight(2).longValueExact()
    } catch (e: ArithmeticException) {
      null
    } catch (e: NumberFormatException) {
      null
    }
}

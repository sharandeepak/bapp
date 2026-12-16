package expo.modules.smsinbox

/**
 * SPEC.md section 5, payments made outside bapp: when the card shows and which wallet it names.
 * Mirrors `knownWallet` and `brandWallet` in src/services/categories.ts; the app resolves brand
 * words to wallets before it publishes, so this only matches words. The rule numbers come from the
 * published state (`CardRules`), and modules/sms-inbox/contract/card-rules.json checks both sides.
 */
object OutsideCard {
  private const val MAX_TILES = 4
  private val SPLIT = Regex("[^a-z0-9]+")
  private val SPLIT_KEEP_CASE = Regex("[^A-Za-z0-9]+")

  /**
   * Rule 4, `nearHold` in src/services/outside-card.ts: `signal` may be a payment made in bapp. A
   * pending payment of any amount started between `holdBeforeMs` before and `holdAfterMs` after
   * it; or a payment, pending or confirmed, of the same amount whose reference and UPI ID do not
   * differ, with the same reference or started in that window (`emailHoldBeforeMs` before a bank email).
   */
  fun nearHold(state: CardState, signal: CardSignal): Boolean {
    val rules = state.rules
    fun within(startedAt: Long, beforeMs: Long) = signal.atMs - startedAt <= beforeMs && startedAt - signal.atMs <= rules.holdAfterMs
    val sameBefore = if (signal.source == "email") Math.max(rules.emailHoldBeforeMs, rules.holdBeforeMs) else rules.holdBeforeMs
    return state.holds.any { h ->
      when {
        h.pending && within(h.startedAtMs, rules.holdBeforeMs) -> true
        h.amount != signal.amount || !sameText(h.upiRef, signal.upiRef) || !sameText(h.payeeUpiId, signal.payeeUpiId) -> false
        else -> (h.upiRef != null && signal.upiRef != null) || within(h.startedAtMs, sameBefore)
      }
    }
  }

  private fun sameText(a: String?, b: String?) = a == null || b == null || a.equals(b, ignoreCase = true)

  /**
   * The first brand word that matches. Null when none does, or when the first matching word's tag
   * has no wallet (its wallet id is null). bapp keeps no merchant memory (design pass 1).
   */
  fun knownWallet(state: CardState, sms: DebitSms): String? {
    val active = state.wallets.map { it.id }.toSet()
    return brandWallet(state.brands, state.rules.brandPrefixMin, sms.payeeName, sms.payeeUpiId)?.takeIf { it in active }
  }

  /** The wallet of the first brand word in `brands` order that matches the payee, or null (`brandWallet` in categories.ts). */
  fun brandWallet(brands: List<Pair<String, String?>>, prefixMin: Int, payeeName: String?, payeeUpiId: String?): String? {
    val words = payeeWords(payeeName, payeeUpiId)
    if (words.isEmpty()) return null
    return brands.firstOrNull { (word, _) -> words.any { wordMatches(word, it, prefixMin) } }?.second
  }

  /**
   * The 2x2 grid, at most 4 wallets: `suggestedId`, then the most used others by rank, then Other
   * last. `extraId` (a wallet picked from All wallets) takes the third tile when it is not already
   * shown. With 4 wallets or fewer every wallet has a tile.
   */
  fun tiles(wallets: List<CardWallet>, suggestedId: String?, extraId: String?): List<CardWallet> {
    val other = wallets.firstOrNull { it.isOther }
    // Other keeps the last tile even when it is the suggestion.
    val suggested = wallets.firstOrNull { it.id == suggestedId && !it.isOther }
    val shown = ArrayList<CardWallet>()
    if (suggested != null) shown.add(suggested)
    val room = if (other != null) MAX_TILES - 1 else MAX_TILES
    for (w in wallets.filter { !it.isOther }.sortedBy { it.rank }) {
      if (shown.size >= room) break
      if (w != suggested) shown.add(w)
    }
    if (other != null) shown.add(other)
    val extra = wallets.firstOrNull { it.id == extraId }
    if (extra != null && extra !in shown && shown.size >= 3) shown[2] = extra
    return shown
  }

  /**
   * The header line, `cardHeader` in src/services/outside-card.ts (card-rules.json, cardHeader):
   * where the payment was seen ("Bank SMS" when unnamed), then "just now" under a minute (or ahead
   * of the clock), "3 min ago" under an hour, else whole hours, "5 h ago" (a bank email waits a day).
   */
  fun header(sourceLabel: String?, signalAtMs: Long, nowMs: Long): String {
    val source = sourceLabel?.takeIf { it.isNotBlank() } ?: "Bank SMS"
    // Integer division: a time ahead of the clock reads 0 or less, which is "just now".
    val minutes = (nowMs - signalAtMs) / 60_000L
    return when {
      minutes < 1 -> "$source · just now"
      minutes < 60 -> "$source · $minutes min ago"
      else -> "$source · ${minutes / 60} h ago"
    }
  }

  /** Up to 2 letters for the payee circle: "Chai Point" to "CP", "q123456@ybl" to "Q1". */
  fun initials(label: String?): String {
    val words = (label ?: "").substringBefore('@').split(SPLIT_KEEP_CASE).filter { it.isNotEmpty() }
    return when {
      words.isEmpty() -> "₹"
      words.size == 1 -> words[0].take(2).uppercase()
      else -> (words[0].take(1) + words[1].take(1)).uppercase()
    }
  }

  private fun wordMatches(brand: String, word: String, prefixMin: Int) = word == brand || (brand.length >= prefixMin && word.startsWith(brand))

  private fun payeeWords(name: String?, upiId: String?): List<String> {
    val handle = upiId?.substringBefore('@') ?: ""
    return "${name ?: ""} $handle".lowercase().split(SPLIT).filter { it.isNotEmpty() }
  }
}

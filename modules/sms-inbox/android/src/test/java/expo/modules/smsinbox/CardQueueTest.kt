package expo.modules.smsinbox

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * .scratch/design-pass-1/spec.md, wallet card queue (seam 4): the card shows debits one at a time,
 * oldest first, with "N of M" in the header; a debit that arrives while it is open joins the end;
 * closing empties the queue; the same signal is never queued twice. One row per case.
 */
class CardQueueTest {
  private fun card(n: Int, signalId: String = "s$n") =
    QueuedCard("c$n", signalId, 10_000L * n, null, "shop$n@ybl", "Shop $n", 1_000L * n, null, null)

  private fun queueOf(vararg ns: Int, done: Int = 0) = QueueState(done, ns.map { card(it) })

  /** What a row checks: the head's choice id (or null), "N of M" (or null when empty), and the queued choice ids. */
  private fun seen(q: QueueState) = Triple(q.head?.choiceId, if (q.head == null) null else "${q.position} of ${q.total}", q.cards.map { it.choiceId })

  private data class Row(val case: String, val run: () -> QueueState, val head: String?, val count: String?, val ids: List<String>)

  private val rows = listOf(
    Row("empty: no head", { QueueState.EMPTY }, null, null, emptyList()),
    Row("append to empty: it is the head, 1 of 1", { CardQueue.append(QueueState.EMPTY, card(1)) }, "c1", "1 of 1", listOf("c1")),
    Row("append keeps arrival order: the oldest stays the head", { CardQueue.append(queueOf(1), card(2)) }, "c1", "1 of 2", listOf("c1", "c2")),
    Row("append the same signal again: not queued twice", { CardQueue.append(queueOf(1, 2), card(9, signalId = "s1")) }, "c1", "1 of 2", listOf("c1", "c2")),
    Row("drop the head: the next is the head, 2 of 3", { CardQueue.drop(queueOf(1, 2, 3), "c1") }, "c2", "2 of 3", listOf("c2", "c3")),
    Row("drop the last: empty, nothing to show", { CardQueue.drop(queueOf(3, done = 2), "c3") }, null, null, emptyList()),
    Row("drop an id not queued: nothing changes", { CardQueue.drop(queueOf(1, 2), "c9") }, "c1", "1 of 2", listOf("c1", "c2")),
    Row("a debit joins while the second shows: 2 of 3", { CardQueue.append(CardQueue.drop(queueOf(1, 2), "c1"), card(3)) }, "c2", "2 of 3", listOf("c2", "c3")),
    Row("clear on close: empty", { CardQueue.clear() }, null, null, emptyList()),
    Row("clear, then a new debit: 1 of 1 again", { CardQueue.append(CardQueue.clear(), card(4)) }, "c4", "1 of 1", listOf("c4")),
    Row("JSON round trip keeps the order, the count and every field", { CardQueue.fromJson(CardQueue.toJson(queueOf(1, 2, done = 3))) }, "c1", "4 of 5", listOf("c1", "c2")),
    Row("no stored queue: empty", { CardQueue.fromJson(null) }, null, null, emptyList()),
    Row("broken JSON: empty", { CardQueue.fromJson("{not json") }, null, null, emptyList()),
    Row("a stored card with no amount is skipped", {
      CardQueue.fromJson("""{"done":0,"cards":[{"choiceId":"c0","signalId":"s0","amount":0},{"choiceId":"c1","signalId":"s1","amount":100}]}""")
    }, "c1", "1 of 1", listOf("c1")),
  )

  @Test
  fun queue() {
    for (row in rows) {
      assertEquals(row.case, Triple(row.head, row.count, row.ids), seen(row.run()))
    }
  }

  @Test
  fun jsonKeepsEveryField() {
    val full = QueuedCard("c1", "e-mb1-m1", 24_000L, "634812345678", "swiggy@icici", "SWIGGY", 1_765_000_000_000L, "Bank email", "food")
    val empty = QueuedCard("c2", "n-gpay-1", 5_000L, null, null, null, 1_765_000_060_000L, null, null)
    val queue = QueueState(1, listOf(full, empty))
    assertEquals(queue, CardQueue.fromJson(CardQueue.toJson(queue)))
  }

  @Test
  fun payeeLabelIsTheNameElseTheUpiId() {
    assertEquals("Shop 1", card(1).payeeLabel)
    assertEquals("shop1@ybl", card(1).copy(payeeName = null).payeeLabel)
    assertEquals(null, card(1).copy(payeeName = null, payeeUpiId = null).payeeLabel)
  }
}

package expo.modules.smsinbox

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import android.provider.Telephony
import androidx.core.content.ContextCompat
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads the Android SMS inbox for bank debit messages (SPEC.md section 5).
 * The JS side lives in src/repositories/sms-inbox/native.ts. Bodies are returned to JS for parsing
 * and never stored; only parsed fields reach the database.
 */
class SmsInboxModule : Module() {
  private val permissions: Permissions
    get() = appContext.permissions ?: throw Exceptions.PermissionsModuleNotFound()

  override fun definition() = ModuleDefinition {
    Name("SmsInbox")

    AsyncFunction("getPermissionAsync") { promise: Promise ->
      Permissions.getPermissionsWithPermissionsManager(permissions, promise, Manifest.permission.READ_SMS)
    }

    // RECEIVE_SMS rides along: same permission group, one system prompt, and the outside-payment card needs it.
    AsyncFunction("requestPermissionAsync") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(permissions, promise, Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS)
    }

    // ---- Outside-payment card (SPEC.md section 5, payments made outside bapp) ----

    OnActivityEntersForeground { AppVisibility.foreground = true }
    OnActivityEntersBackground { AppVisibility.foreground = false }
    OnActivityDestroys { AppVisibility.foreground = false }

    // "needs-sms", "needs-overlay" or "ready".
    AsyncFunction("cardAccessAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      when {
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED -> "needs-sms"
        !Settings.canDrawOverlays(context) -> "needs-overlay"
        else -> "ready"
      }
    }

    AsyncFunction("requestReceiveSmsAsync") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(permissions, promise, Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS)
    }

    // Opens the system "Display over other apps" page for bapp. The app re-checks on return.
    AsyncFunction("openOverlaySettingsAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    AsyncFunction("publishCardStateAsync") { json: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      OutsideCardStore.writeState(context, json)
    }

    AsyncFunction("listCardChoicesAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      OutsideCardStore.choicesJson(context)
    }

    AsyncFunction("removeCardChoicesAsync") { ids: List<String> ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      OutsideCardStore.removeChoices(context, ids)
    }

    // Asks the card for one signal from a source the native side does not read itself (bank email).
    // Takes a `NativeCardRequest` (src/repositories/wallet-card/native.ts) as JSON. Every card rule
    // still applies (PaymentCard.handle). True when it joined the card queue; false when a rule kept
    // it out, including while bapp itself is in front. A malformed request throws. Kept for callers
    // from before design pass 1; the app now sends `showCardsAsync`. Writes card-asked to the
    // background log, with whether it joined.
    AsyncFunction("showCardAsync") { json: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val request = CardRequestJson.parse(json) ?: throw CardRequestException()
      val shown = PaymentCard.handle(context, request.debit, request.signal, sourceEnabled = true, sourceLabel = request.sourceLabel, account = request.account)
      BackgroundLogWriter.event(context, "card-asked", "shown" to shown)
      shown
    }

    // Design pass 1: every debit one fetch found, as a JSON array of `NativeCardRequest`, oldest
    // first. Each that passes the card rules joins the card queue in that order, then the card shows
    // once. Returns how many joined. A malformed request throws before any joins. Writes card-asked
    // to the background log, with whether any joined.
    AsyncFunction("showCardsAsync") { json: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val requests = CardRequestJson.parseAll(json) ?: throw CardRequestException()
      val joined = PaymentCard.handleAll(context, requests.map { CardAsk(it.debit, it.signal, it.sourceLabel, it.account) })
      BackgroundLogWriter.event(context, "card-asked", "shown" to (joined > 0))
      joined
    }

    // Messages received at or after `sinceMs` (epoch milliseconds), oldest first, at most `limit`.
    AsyncFunction("readSinceAsync") { sinceMs: Double, limit: Int ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        throw SmsPermissionException()
      }
      val rows = mutableListOf<Map<String, Any>>()
      val projection = arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE)
      context.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        "${Telephony.Sms.DATE} >= ?",
        arrayOf(sinceMs.toLong().toString()),
        "${Telephony.Sms.DATE} ASC",
      )?.use { cursor ->
        val id = cursor.getColumnIndexOrThrow(Telephony.Sms._ID)
        val address = cursor.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
        val body = cursor.getColumnIndexOrThrow(Telephony.Sms.BODY)
        val date = cursor.getColumnIndexOrThrow(Telephony.Sms.DATE)
        while (cursor.moveToNext() && rows.size < limit) {
          rows.add(
            mapOf(
              "id" to cursor.getLong(id).toString(),
              "sender" to (cursor.getString(address) ?: ""),
              "body" to (cursor.getString(body) ?: ""),
              "receivedAtMs" to cursor.getLong(date).toDouble(),
            ),
          )
        }
      }
      rows
    }
  }
}

class SmsPermissionException : CodedException("READ_SMS permission is not granted")

class CardRequestException : CodedException("The wallet card request has no signal id, source, amount or time")

/** What `showCardAsync` asks for: the debit the card shows and the signal the duplicate rule records. */
data class CardRequest(val debit: DebitSms, val signal: CardSignal, val sourceLabel: String?, val account: SignalAccount)

/** Reads `NativeCardRequest` JSON. Null when it is broken or has no id, amount or time. */
object CardRequestJson {
  fun parse(json: String): CardRequest? =
    try {
      val o = org.json.JSONObject(json)
      val id = o.optString("signalId").takeIf { it.isNotEmpty() && !o.isNull("signalId") }
      val source = o.optString("source").takeIf { it.isNotEmpty() && !o.isNull("source") }
      val amount = o.optLong("amount", 0L)
      val atMs = o.optLong("signalAtMs", 0L)
      if (id == null || source == null || amount <= 0L || atMs <= 0L) {
        null
      } else {
        val upiRef = text(o, "upiRef")
        val payeeUpiId = text(o, "payeeUpiId")
        CardRequest(
          debit = DebitSms(amount, payeeUpiId, text(o, "payeeName"), upiRef),
          signal = CardSignal(id, source, amount, upiRef, payeeUpiId, atMs),
          sourceLabel = text(o, "sourceLabel"),
          // Missing in requests from an app before ticket 16: no account, which counts.
          account = SignalAccount(text(o, "bankId"), text(o, "accountLast4")),
        )
      }
    } catch (e: Exception) {
      null
    }

  /** A JSON array of requests, or null when it is broken or any request is. */
  fun parseAll(json: String): List<CardRequest>? =
    try {
      val array = org.json.JSONArray(json)
      val parsed = (0 until array.length()).map { i -> array.optJSONObject(i)?.let { parse(it.toString()) } }
      if (parsed.any { it == null }) null else parsed.filterNotNull()
    } catch (e: Exception) {
      null
    }

  private fun text(o: org.json.JSONObject, key: String): String? = if (o.isNull(key)) null else o.optString(key).takeIf { it.isNotEmpty() }
}

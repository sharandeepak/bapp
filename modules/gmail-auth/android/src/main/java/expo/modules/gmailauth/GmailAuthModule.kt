package expo.modules.gmailauth

import android.accounts.Account
import android.accounts.AccountManager
import android.app.Activity
import android.content.Intent
import android.content.IntentSender
import android.os.Build
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Google authorization for bank email (.scratch/bank-email/spec.md, mail access; ADR 0001): a
 * gmail.readonly access token for one Google account, from Android's authorization client. The JS
 * side is src/repositories/mail/native-auth.ts; Gmail's REST calls run in JS.
 *
 * `pickAccountAsync` resolves { status, email, error }: "picked" with the chosen Google account's
 * email, "cancelled" when the person backed out, or "error". Connect calls it first, every time:
 * authorizing with no account lets Google return a token for an account that granted access
 * before with no UI (spike 06, `hadUi: false`), so nobody could pick another account.
 *
 * `authorizeAsync` resolves { status, token, scopes, error }:
 *  - "granted" with the token and the scopes Google granted;
 *  - "needs-consent" when consent is needed and the call may not show UI;
 *  - "cancelled" when the person closed the picker or the consent screen;
 *  - "error" with the exception class, status and message (no token, no email text).
 * Tokens are never logged or stored here.
 */
class GmailAuthModule : Module() {
  /** The interactive call waiting for Google's consent screen to return. */
  private var pending: Promise? = null
  /** The call waiting for the account picker to return. */
  private var pendingPick: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("GmailAuth")

    // On the main thread: it starts an Activity, and OnActivityResult reads pendingPick there.
    AsyncFunction("pickAccountAsync") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.resolve(error("No screen to show the account picker on"))
        return@AsyncFunction
      }
      if (pendingPick != null) {
        promise.resolve(error("The account picker is still open"))
        return@AsyncFunction
      }
      pendingPick = promise
      try {
        activity.startActivityForResult(chooseAccountIntent(), PICK_REQUEST_CODE)
      } catch (e: Exception) {
        // Any failure to start the chooser clears the wait, so the next Connect can try again.
        pendingPick = null
        promise.resolve(error(describe(e)))
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("authorizeAsync") { email: String?, interactive: Boolean, promise: Promise ->
      val activity: Activity? = if (interactive) appContext.currentActivity else null
      if (interactive && activity == null) {
        promise.resolve(error("No screen to show Google's consent on"))
        return@AsyncFunction
      }
      if (interactive && pending != null) {
        promise.resolve(error("Another Google consent screen is still open"))
        return@AsyncFunction
      }
      // With no Activity (a background fetch), the application context: spike 06 got tokens this way.
      val client = if (activity != null) {
        Identity.getAuthorizationClient(activity)
      } else {
        val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
        Identity.getAuthorizationClient(context.applicationContext)
      }
      client.authorize(request(email))
        .addOnSuccessListener { result ->
          if (!result.hasResolution()) {
            promise.resolve(granted(result))
            return@addOnSuccessListener
          }
          if (activity == null) {
            promise.resolve(mapOf("status" to "needs-consent"))
            return@addOnSuccessListener
          }
          val intent = result.pendingIntent
          if (intent == null) {
            promise.resolve(error("Google asked for consent but gave no screen"))
            return@addOnSuccessListener
          }
          pending = promise
          try {
            activity.startIntentSenderForResult(intent.intentSender, REQUEST_CODE, null, 0, 0, 0)
          } catch (e: IntentSender.SendIntentException) {
            pending = null
            promise.resolve(error(describe(e)))
          }
        }
        .addOnFailureListener { e -> promise.resolve(failure(e)) }
    }

    OnActivityResult { activity, payload ->
      if (payload.requestCode == PICK_REQUEST_CODE) {
        val promise = pendingPick ?: return@OnActivityResult
        pendingPick = null
        val email = payload.data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)
        // Back pressed, or the picker closed with no account: the same as backing out of consent.
        if (payload.resultCode != Activity.RESULT_OK || email.isNullOrBlank()) {
          promise.resolve(mapOf("status" to "cancelled"))
        } else {
          promise.resolve(mapOf("status" to "picked", "email" to email))
        }
        return@OnActivityResult
      }
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      val promise = pending ?: return@OnActivityResult
      pending = null
      val data = payload.data
      if (data == null) {
        // Back pressed on the picker or the consent screen.
        promise.resolve(mapOf("status" to "cancelled"))
        return@OnActivityResult
      }
      try {
        promise.resolve(granted(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data)))
      } catch (e: Exception) {
        promise.resolve(failure(e))
      }
    }

    AsyncFunction("clearTokenAsync") { token: String, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      Identity.getAuthorizationClient(context.applicationContext)
        .clearToken(ClearTokenRequest.builder().setToken(token).build())
        .addOnSuccessListener { promise.resolve(null) }
        .addOnFailureListener { e -> promise.reject("ERR_CLEAR_TOKEN", describe(e), null) }
    }
  }

  /**
   * Android's own account chooser, limited to Google accounts. It needs no permission and offers
   * "Add account" when the phone has none. From Android 8 it always shows; before that, the older
   * call asks for the same with alwaysPromptForAccount.
   */
  private fun chooseAccountIntent(): Intent {
    val types = arrayOf(GOOGLE_ACCOUNT_TYPE)
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      AccountManager.newChooseAccountIntent(null, null, types, null, null, null, null)
    } else {
      @Suppress("DEPRECATION")
      AccountManager.newChooseAccountIntent(null, null, types, true, null, null, null, null)
    }
  }

  private fun request(email: String?): AuthorizationRequest {
    val builder = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(GMAIL_READONLY)))
    if (!email.isNullOrBlank()) builder.setAccount(Account(email.trim(), GOOGLE_ACCOUNT_TYPE))
    return builder.build()
  }

  private fun granted(result: AuthorizationResult): Map<String, Any?> {
    val token = result.accessToken ?: return error("Google returned no access token")
    return mapOf("status" to "granted", "token" to token, "scopes" to result.grantedScopes.map { it.toString() })
  }

  /** ApiException 16 (CANCELED) is the person backing out of the consent screens (spike 06). */
  private fun failure(e: Exception): Map<String, Any?> =
    if (e is ApiException && e.statusCode == CommonStatusCodes.CANCELED) mapOf("status" to "cancelled") else error(describe(e))

  private fun error(message: String): Map<String, Any?> = mapOf("status" to "error", "error" to message)

  private fun describe(e: Exception): String {
    val status = if (e is ApiException) " (status ${e.statusCode})" else ""
    return "${e.javaClass.simpleName}$status: ${e.message}"
  }

  companion object {
    private const val GMAIL_READONLY = "https://www.googleapis.com/auth/gmail.readonly"
    private const val REQUEST_CODE = 0x6A13
    private const val PICK_REQUEST_CODE = 0x6A14
    private const val GOOGLE_ACCOUNT_TYPE = "com.google"
  }
}

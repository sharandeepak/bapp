package expo.modules.smsinbox

import android.Manifest
import android.content.pm.PackageManager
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

    AsyncFunction("requestPermissionAsync") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(permissions, promise, Manifest.permission.READ_SMS)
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

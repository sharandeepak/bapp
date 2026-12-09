package expo.modules.smsinbox

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Opens Android settings pages for payment detection setup (SPEC.md F1 steps 5 to 8, section 8
 * Payment detection). The JS side lives in src/repositories/device-settings/native.ts. Each
 * opener resolves once the page is asked to open; the app re-checks state on return.
 */
class DeviceSettingsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DeviceSettings")

    // A UPI app's notification settings, or its App info page when that page is missing.
    AsyncFunction("openAppNotificationSettingsAsync") { packageName: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
      intent.putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      // try/catch, not resolveActivity: package visibility rules on Android 11+ can hide the
      // Settings activity from resolveActivity even when it exists.
      try {
        context.startActivity(intent)
      } catch (e: ActivityNotFoundException) {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(fallback)
      }
    }

    // bapp's own App info page, where ⋮ > Allow restricted settings lives on a sideloaded APK.
    AsyncFunction("openAppInfoAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    // The battery optimisation list, so Android stops pausing the notification listener. Some
    // phones drop that page; bapp's App info page has the battery setting there.
    AsyncFunction("openBatterySettingsAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try {
        context.startActivity(intent)
      } catch (e: ActivityNotFoundException) {
        val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(fallback)
      }
    }

    // "Display over other apps" for the wallet card.
    AsyncFunction("canDrawOverlaysAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      Settings.canDrawOverlays(context)
    }

    AsyncFunction("openOverlaySettingsAsync") {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }
}

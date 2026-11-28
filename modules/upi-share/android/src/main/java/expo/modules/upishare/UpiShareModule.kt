package expo.modules.upishare

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Sends a QR image straight to one UPI app, with no share sheet (SPEC.md section 4, "Prefilled"
 * for GPay). The JS side lives in src/repositories/upi-apps/native.ts.
 */
class UpiShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("UpiShare")

    // Resolves false when `packageName` takes no image, so the caller opens the app to scan instead.
    AsyncFunction("sendImageAsync") { packageName: String, fileUrl: String, mimeType: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val path = Uri.parse(fileUrl).path ?: return@AsyncFunction false
      // expo-file-system's provider already serves the app cache, where the QR PNG is written.
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.FileSystemFileProvider", File(path))
      val activity = appContext.currentActivity
      val intent = Intent(Intent.ACTION_SEND).apply {
        setPackage(packageName)
        setTypeAndNormalize(mimeType)
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newRawUri(null, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (activity == null) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      if (intent.resolveActivity(context.packageManager) == null) return@AsyncFunction false
      context.grantUriPermission(packageName, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      try {
        (activity ?: context).startActivity(intent)
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }
  }
}

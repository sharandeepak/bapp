package expo.modules.smsinbox

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

// Home-screen widget "Scan & pay": one tap opens the QR camera through the app's deep link, so
// the router (and its onboarding guard) decides what shows. It holds no data and never refreshes.
class ScanWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, widgetIds: IntArray) {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(SCAN_URL)).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    val open = PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val views = RemoteViews(context.packageName, R.layout.bapp_scan_widget)
    views.setOnClickPendingIntent(R.id.bapp_scan_widget_root, open)
    manager.updateAppWidget(widgetIds, views)
  }

  private companion object {
    const val SCAN_URL = "bapp://scan"
  }
}

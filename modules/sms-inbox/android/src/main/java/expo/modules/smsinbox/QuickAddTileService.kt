package expo.modules.smsinbox

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

// Quick Settings tile "Add payment": one tap collapses the shade and opens the "Add payment"
// sheet through the app's deep link, so the router (and its onboarding guard) decides what shows.
class QuickAddTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    val tile = qsTile ?: return
    tile.state = Tile.STATE_ACTIVE
    tile.updateTile()
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  override fun onClick() {
    super.onClick()
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(QUICK_ADD_URL)).apply {
      setPackage(packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    // The tile can sit on the lock screen: unlock first so the sheet never opens over it.
    if (isLocked) unlockAndRun { open(intent) } else open(intent)
  }

  private fun open(intent: Intent) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      // Android 14+ only accepts a PendingIntent here; the Intent overload throws.
      val pending = PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      startActivityAndCollapse(pending)
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(intent)
    }
  }

  private companion object {
    const val QUICK_ADD_URL = "bapp://quick-add"
  }
}

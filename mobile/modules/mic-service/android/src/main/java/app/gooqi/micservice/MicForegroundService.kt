package app.gooqi.micservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Foreground service whose only job is to hold the "microphone" foreground type
 * for the duration of a consultation.
 *
 * It does NOT record. Recording stays in expo-audio (MediaRecorder) inside the app
 * process. What this service buys is permission and lifetime: on Android 14+ the
 * OS mutes background mic capture unless a microphone-typed FGS is running, and on
 * every version it makes the process far less likely to be killed while the screen
 * is off.
 *
 * The persistent notification is not decoration — it is mandatory, and for a
 * clinical recorder it is also the right UX: the patient can see recording is on.
 *
 * Uses the platform Notification API rather than androidx NotificationCompat, so
 * this module needs no androidx dependency at all. Safe because minSdk is 26,
 * which is exactly when notification channels became available.
 */
class MicForegroundService : Service() {

  companion object {
    private const val CHANNEL_ID = "gooqi_recording"
    private const val NOTIFICATION_ID = 4201

    fun start(context: Context) {
      val intent = Intent(context, MicForegroundService::class.java)
      context.startForegroundService(intent)
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, MicForegroundService::class.java))
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    createChannel()

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(NOTIFICATION_ID, buildNotification())
    }

    // START_STICKY: if the OS kills us under memory pressure it restarts the
    // service. Recording does not resume automatically — the app finds the
    // partial file on next launch and offers to upload what exists.
    return START_STICKY
  }

  private fun createChannel() {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return

    val channel = NotificationChannel(
      CHANNEL_ID,
      "Consultation recording",
      NotificationManager.IMPORTANCE_LOW, // LOW = silent, still always visible
    ).apply {
      description = "Shown while a consultation is being recorded."
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pending = launch?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
      )
    }

    return Notification.Builder(this, CHANNEL_ID)
      .setContentTitle("Recording consultation")
      .setContentText("Audio is being recorded for this session.")
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setOngoing(true) // not swipe-dismissible
      .setCategory(Notification.CATEGORY_SERVICE)
      .setContentIntent(pending)
      .build()
  }

  override fun onDestroy() {
    // Nothing to tear down: expo-audio owns the recorder. Stopping the service
    // only relinquishes the foreground/microphone claim.
    super.onDestroy()
  }
}

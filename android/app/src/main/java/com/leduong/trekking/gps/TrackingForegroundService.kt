package com.leduong.trekking.gps

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * Native Android Foreground Service for uninterrupted background & lock-screen GPS recording.
 * Persists raw samples into SQLite before dispatching to WebView, and recovers automatically
 * with START_STICKY if the OS restarts the process.
 */
class TrackingForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "leduong_trekking_gps_channel"
        const val NOTIF_ID = 3001

        const val ACTION_START = "com.leduong.trekking.action.START"
        const val ACTION_PAUSE = "com.leduong.trekking.action.PAUSE"
        const val ACTION_RESUME = "com.leduong.trekking.action.RESUME"
        const val ACTION_STOP = "com.leduong.trekking.action.STOP"

        const val EXTRA_SESSION_ID = "sessionId"
        const val EXTRA_MODE = "mode" // HIGH_ACCURACY | BALANCED | BATTERY_SAVER

        var onSampleListener: ((RawGpsSample) -> Unit)? = null
        var onStateListener: ((TrackingSessionState) -> Unit)? = null
    }

    private lateinit var store: GpsRawSampleStore
    private lateinit var fusedClient: FusedLocationProviderClient
    private var wakeLock: PowerManager.WakeLock? = null
    private var sessionState: TrackingSessionState? = null
    private var sampleCount: Int = 0

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val state = sessionState ?: return
            if (!state.isRecording || state.isPaused) return

            for (loc in result.locations) {
                if (!loc.latitude.isFinite() || !loc.longitude.isFinite()) continue
                val ts = if (loc.time > 0) loc.time else System.currentTimeMillis()
                val prevTs = state.lastSampleTimestampMs
                if (prevTs != null && ts <= prevTs) continue // Strict deduplication / monotonicity

                val verticalAcc = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && loc.hasVerticalAccuracy()) {
                    loc.verticalAccuracyMeters
                } else null

                val sample = RawGpsSample(
                    sessionId = state.sessionId,
                    segmentId = state.currentSegmentId,
                    lat = loc.latitude,
                    lon = loc.longitude,
                    altitude = if (loc.hasAltitude()) loc.altitude else null,
                    accuracy = if (loc.hasAccuracy()) loc.accuracy else null,
                    verticalAccuracy = verticalAcc,
                    speed = if (loc.hasSpeed()) loc.speed else null,
                    bearing = if (loc.hasBearing()) loc.bearing else null,
                    timestampMs = ts,
                    provider = loc.provider ?: "fused",
                    syncedToJs = false
                )

                val rowId = store.insertRawSample(sample)
                if (rowId > 0) {
                    sessionState = state.copy(lastSampleTimestampMs = ts)
                    sampleCount++
                    updateNotification(sample)
                    onSampleListener?.invoke(sample.copy(id = rowId))
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        store = GpsRawSampleStore(applicationContext)
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // If OS restarted the sticky service with null intent, recover active session from SQLite
        if (intent == null) {
            val recovered = store.getActiveSessionState()
            if (recovered != null) {
                sessionState = recovered.copy(currentSegmentId = recovered.currentSegmentId + 1)
                store.upsertSessionState(sessionState!!)
                promoteForeground(buildNotification("Đang khôi phục ghi GPS sau khởi động lại"))
                if (!sessionState!!.isPaused) startLocationUpdates(sessionState!!.mode)
                onStateListener?.invoke(sessionState!!)
                return START_STICKY
            }
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent.action) {
            ACTION_START -> {
                val sid = intent.getStringExtra(EXTRA_SESSION_ID) ?: "trk-${System.currentTimeMillis()}"
                val mode = intent.getStringExtra(EXTRA_MODE) ?: "HIGH_ACCURACY"
                val newState = TrackingSessionState(
                    sessionId = sid,
                    isRecording = true,
                    isPaused = false,
                    currentSegmentId = 1,
                    mode = mode,
                    startedAtMs = System.currentTimeMillis(),
                    lastSampleTimestampMs = null
                )
                sessionState = newState
                store.upsertSessionState(newState)
                promoteForeground(buildNotification("Đang ghi tọa độ GPS nền"))
                acquireWakeLock()
                startLocationUpdates(mode)
                onStateListener?.invoke(newState)
            }
            ACTION_PAUSE -> {
                val st = sessionState ?: store.getActiveSessionState() ?: return START_STICKY
                val paused = st.copy(isPaused = true)
                sessionState = paused
                store.upsertSessionState(paused)
                fusedClient.removeLocationUpdates(locationCallback)
                updateNotification(null, "Đang tạm dừng ghi GPS")
                onStateListener?.invoke(paused)
            }
            ACTION_RESUME -> {
                val st = sessionState ?: store.getActiveSessionState() ?: return START_STICKY
                val resumed = st.copy(isPaused = false, currentSegmentId = st.currentSegmentId + 1)
                sessionState = resumed
                store.upsertSessionState(resumed)
                startLocationUpdates(resumed.mode)
                updateNotification(null, "Đã tiếp tục ghi GPS (đoạn #${resumed.currentSegmentId})")
                onStateListener?.invoke(resumed)
            }
            ACTION_STOP -> {
                val st = sessionState ?: store.getActiveSessionState()
                if (st != null) {
                    val stopped = st.copy(isRecording = false, isPaused = false)
                    store.upsertSessionState(stopped)
                    onStateListener?.invoke(stopped)
                }
                fusedClient.removeLocationUpdates(locationCallback)
                releaseWakeLock()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
        }
        return START_STICKY
    }

    private fun startLocationUpdates(mode: String) {
        val hasFine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!hasFine && !hasCoarse) {
            stopSelf()
            return
        }

        val (priority, intervalMs, minIntervalMs, minDistM) = when (mode) {
            "BATTERY_SAVER" -> Quad(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 8000L, 4000L, 5f)
            "BALANCED" -> Quad(Priority.PRIORITY_HIGH_ACCURACY, 3000L, 1500L, 2f)
            else -> Quad(Priority.PRIORITY_HIGH_ACCURACY, 1000L, 1000L, 0f)
        }

        val req = LocationRequest.Builder(priority, intervalMs)
            .setMinUpdateIntervalMillis(minIntervalMs)
            .setMinUpdateDistanceMeters(minDistM)
            .setWaitForAccurateLocation(false)
            .build()

        fusedClient.requestLocationUpdates(req, locationCallback, Looper.getMainLooper())
    }

    private fun promoteForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Theo dõi GPS hành trình",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Giữ dịch vụ GPS hoạt động liên tục khi màn hình khóa hoặc ở nền"
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
    }

    private fun buildNotification(statusText: String): Notification {
        val isPaused = sessionState?.isPaused == true
        val toggleIntent = Intent(this, TrackingForegroundService::class.java).apply {
            action = if (isPaused) ACTION_RESUME else ACTION_PAUSE
        }
        val togglePi = PendingIntent.getService(
            this, 1, toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = Intent(this, TrackingForegroundService::class.java).apply { action = ACTION_STOP }
        val stopPi = PendingIntent.getService(
            this, 2, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("▲ LE DUONG TREKKING")
            .setContentText(statusText)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, if (isPaused) "Tiếp tục" else "Tạm dừng", togglePi)
            .addAction(0, "Dừng", stopPi)
            .build()
    }

    private fun updateNotification(sample: RawGpsSample?, overrideText: String? = null) {
        val text = overrideText ?: if (sample != null) {
            val accTxt = sample.accuracy?.let { "±${it.toInt()}m" } ?: "N/A"
            "Mẫu #$sampleCount • Đoạn ${sample.segmentId} • $accTxt"
        } else "Đang theo dõi GPS"
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification(text))
    }

    private fun acquireWakeLock() {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        if (wakeLock == null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LeDuongTrekking::GpsWakeLock")
        }
        if (wakeLock?.isHeld == false) {
            wakeLock?.acquire(12 * 60 * 60 * 1000L) // 12h safety cap
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
    }

    override fun onDestroy() {
        fusedClient.removeLocationUpdates(locationCallback)
        releaseWakeLock()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private data class Quad<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)
}

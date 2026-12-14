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
import android.graphics.drawable.Icon
import android.net.Uri
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import android.provider.Settings
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority

/**
 * Native Android location Foreground Service for an explicitly user-started tracking session.
 * Persists raw samples into SQLite before dispatching to WebView and makes a best-effort
 * START_STICKY recovery when Android recreates the service. Force Stop, permission revocation,
 * disabled Location, and OEM power policies can still terminate or suspend recording.
 */
class TrackingForegroundService : Service() {

    companion object {
        const val CHANNEL_ID = "leduong_trekking_gps_channel"
        const val NOTIF_ID = 3001

        const val ACTION_START = "com.leduong.trekking.action.START"
        const val ACTION_PAUSE = "com.leduong.trekking.action.PAUSE"
        const val ACTION_RESUME = "com.leduong.trekking.action.RESUME"
        const val ACTION_STOP = "com.leduong.trekking.action.STOP"
        const val ACTION_SET_MODE = "com.leduong.trekking.action.SET_MODE"
        const val ACTION_UPDATE_METRICS = "com.leduong.trekking.action.UPDATE_METRICS"

        const val EXTRA_SESSION_ID = "sessionId"
        const val EXTRA_MODE = "mode" // HIGH_ACCURACY | BALANCED | BATTERY_SAVER
        const val EXTRA_DISTANCE_TEXT = "distanceText"
        const val EXTRA_DURATION_TEXT = "durationText"
        const val EXTRA_ELEVATION_TEXT = "elevationText"
        const val EXTRA_PACE_TEXT = "paceText"
        const val EXTRA_IS_SIMULATED = "isSimulated"

        @Volatile var liveDistanceText: String = "0.00 km"
        @Volatile var liveDurationText: String = "00:00"
        @Volatile var liveElevationText: String = "--m"
        @Volatile var livePaceText: String = "--/km"
        @Volatile var liveIsSimulated: Boolean = false

        @Volatile var serviceRunning: Boolean = false
        @Volatile var foregroundReady: Boolean = false
        var onSampleListener: ((RawGpsSample) -> Unit)? = null
        var onStateListener: ((TrackingSessionState) -> Unit)? = null
    }

    private lateinit var store: GpsRawSampleStore
    private lateinit var fusedClient: FusedLocationProviderClient
    private lateinit var gpsHandlerThread: HandlerThread
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile private var sessionState: TrackingSessionState? = null
    @Volatile private var xiaomiFocusProtocol: Int = 0
    @Volatile private var xiaomiFocusPermission: Boolean = false
    private var sampleCount: Int = 0
    private var lastNotificationAtMs: Long = 0L

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            if (sessionState?.isRecording != true || sessionState?.isPaused == true) return

            // Refresh state for every element: a fused batch can contain multiple locations.
            // Comparing every point against one stale snapshot used to discard valid samples.
            for (loc in result.locations) {
                val state = sessionState ?: return
                if (!state.isRecording || state.isPaused) return
                if (!loc.latitude.isFinite() || !loc.longitude.isFinite()) continue
                if (loc.latitude !in -90.0..90.0 || loc.longitude !in -180.0..180.0) continue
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
                    val now = System.currentTimeMillis()
                    if (now - lastNotificationAtMs >= 5000L) {
                        updateNotification(sample)
                        lastNotificationAtMs = now
                    }
                    val delivered = sample.copy(id = rowId)
                    mainHandler.post { onSampleListener?.invoke(delivered) }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        serviceRunning = true
        store = GpsRawSampleStore(applicationContext)
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        gpsHandlerThread = HandlerThread("LDT-GPS-Samples", Process.THREAD_PRIORITY_BACKGROUND).apply { start() }
        createNotificationChannel()
        refreshXiaomiFocusCapability()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // If OS restarted the sticky service with null intent, recover active session from SQLite
        if (intent == null) {
            val recovered = store.getActiveSessionState()
            if (recovered != null) {
                val resumedState = recovered.copy(currentSegmentId = recovered.currentSegmentId + 1)
                sessionState = resumedState
                store.upsertSessionState(resumedState)
                if (!promoteForegroundOrPause("Không thể khôi phục dịch vụ GPS")) return START_NOT_STICKY
                if (!resumedState.isPaused) startLocationUpdates(resumedState.mode)
                onStateListener?.invoke(sessionState ?: resumedState)
                return START_STICKY
            }
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent.action) {
            ACTION_START -> {
                val sid = intent.getStringExtra(EXTRA_SESSION_ID) ?: "trk-${System.currentTimeMillis()}"
                val mode = intent.getStringExtra(EXTRA_MODE) ?: "HIGH_ACCURACY"
                val saved = store.getActiveSessionState()?.takeIf { it.sessionId == sid && it.isRecording }
                // Recover a previously persisted trip without resetting its timestamp or segment history.
                val newState = if (saved != null) {
                    saved.copy(isPaused = false, currentSegmentId = saved.currentSegmentId + 1, mode = mode)
                } else {
                    TrackingSessionState(
                        sessionId = sid,
                        isRecording = true,
                        isPaused = false,
                        currentSegmentId = 1,
                        mode = mode,
                        startedAtMs = System.currentTimeMillis(),
                        lastSampleTimestampMs = null
                    )
                }
                sessionState = newState
                store.upsertSessionState(newState)
                if (!promoteForegroundOrPause(if (saved != null) "Đã khôi phục hành trình GPS" else "Đang ghi tọa độ GPS nền")) {
                    return START_NOT_STICKY
                }
                startLocationUpdates(mode)
                onStateListener?.invoke(sessionState ?: newState)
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
                val st = sessionState ?: store.getActiveSessionState() ?: run {
                    stopSelf()
                    return START_NOT_STICKY
                }
                val resumed = st.copy(isRecording = true, isPaused = false, currentSegmentId = st.currentSegmentId + 1)
                sessionState = resumed
                store.upsertSessionState(resumed)
                // A notification action may arrive after Android reclaimed the service process.
                // Promote to a location FGS before requesting updates.
                if (!promoteForegroundOrPause("Không thể tiếp tục dịch vụ GPS")) return START_NOT_STICKY
                startLocationUpdates(resumed.mode)
                updateNotification(null, "Đã tiếp tục ghi GPS (đoạn #${resumed.currentSegmentId})")
                onStateListener?.invoke(sessionState ?: resumed)
            }
            ACTION_SET_MODE -> {
                val st = sessionState ?: store.getActiveSessionState() ?: return START_STICKY
                val requestedMode = intent.getStringExtra(EXTRA_MODE)?.takeIf {
                    it == "HIGH_ACCURACY" || it == "BALANCED" || it == "BATTERY_SAVER"
                } ?: st.mode
                val updated = st.copy(mode = requestedMode)
                sessionState = updated
                store.upsertSessionState(updated)
                fusedClient.removeLocationUpdates(locationCallback)
                if (!updated.isPaused) startLocationUpdates(requestedMode)
                updateNotification(null, if (requestedMode == "BATTERY_SAVER") "Tự động tạm nghỉ • GPS tiết kiệm pin" else "Đang ghi GPS • $requestedMode")
                onStateListener?.invoke(updated)
            }
            ACTION_UPDATE_METRICS -> {
                liveDistanceText = intent.getStringExtra(EXTRA_DISTANCE_TEXT) ?: liveDistanceText
                liveDurationText = intent.getStringExtra(EXTRA_DURATION_TEXT) ?: liveDurationText
                liveElevationText = intent.getStringExtra(EXTRA_ELEVATION_TEXT) ?: liveElevationText
                livePaceText = intent.getStringExtra(EXTRA_PACE_TEXT) ?: livePaceText
                liveIsSimulated = intent.getBooleanExtra(EXTRA_IS_SIMULATED, false)
                val prefix = if (liveIsSimulated) "[GIẢ LẬP] " else ""
                updateNotification(null, "$prefix$liveDistanceText • $liveDurationText • $liveElevationText")
            }
            ACTION_STOP -> {
                val st = sessionState ?: store.getActiveSessionState()
                if (st != null) {
                    val stopped = st.copy(isRecording = false, isPaused = false)
                    store.upsertSessionState(stopped)
                    onStateListener?.invoke(stopped)
                }
                fusedClient.removeLocationUpdates(locationCallback)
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
            suspendSessionForPermissionLoss("Quyền vị trí đã bị thu hồi. Mở ứng dụng để cấp lại.")
            return
        }

        val effectiveMode = if (!hasFine) "BATTERY_SAVER" else mode
        val (priority, intervalMs, minIntervalMs, minDistM) = when (effectiveMode) {
            "BATTERY_SAVER" -> Quad(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 8000L, 4000L, 5f)
            "BALANCED" -> Quad(Priority.PRIORITY_HIGH_ACCURACY, 3000L, 1500L, 2f)
            else -> Quad(Priority.PRIORITY_HIGH_ACCURACY, 1000L, 1000L, 0f)
        }

        val req = LocationRequest.Builder(priority, intervalMs)
            .setMinUpdateIntervalMillis(minIntervalMs)
            .setMinUpdateDistanceMeters(minDistM)
            .setWaitForAccurateLocation(false)
            .build()

        try {
            fusedClient.requestLocationUpdates(req, locationCallback, gpsHandlerThread.looper)
                .addOnFailureListener { error ->
                    android.util.Log.e("LDT-GPS", "Location updates failed", error)
                    val current = sessionState ?: store.getActiveSessionState()
                    if (current?.isRecording == true) {
                        val paused = current.copy(isPaused = true)
                        sessionState = paused
                        store.upsertSessionState(paused)
                        updateNotification(null, "GPS lỗi • Đã tạm dừng, mở ứng dụng để kiểm tra")
                        mainHandler.post { onStateListener?.invoke(paused) }
                    } else {
                        updateNotification(null, "Không lấy được GPS. Kiểm tra quyền và dịch vụ vị trí.")
                    }
                }
        } catch (error: SecurityException) {
            android.util.Log.e("LDT-GPS", "Location permission was revoked", error)
            suspendSessionForPermissionLoss("Quyền vị trí đã bị thu hồi. Mở ứng dụng để cấp lại.")
        }
    }

    private fun promoteForegroundOrPause(statusText: String): Boolean {
        return try {
            promoteForeground(buildNotification(statusText))
            foregroundReady = true
            true
        } catch (error: Exception) {
            android.util.Log.e("LDT-GPS", "Unable to promote location service to foreground", error)
            val current = sessionState ?: store.getActiveSessionState()
            if (current?.isRecording == true) {
                val paused = current.copy(isPaused = true)
                sessionState = paused
                store.upsertSessionState(paused)
                mainHandler.post { onStateListener?.invoke(paused) }
            }
            stopSelf()
            false
        }
    }

    private fun suspendSessionForPermissionLoss(message: String) {
        val current = sessionState ?: store.getActiveSessionState()
        if (current?.isRecording == true) {
            val paused = current.copy(isPaused = true)
            sessionState = paused
            store.upsertSessionState(paused)
            mainHandler.post { onStateListener?.invoke(paused) }
        }
        android.util.Log.w("LDT-GPS", message)
        fusedClient.removeLocationUpdates(locationCallback)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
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
        val togglePi = if (isPaused) {
            val resumeIntent = Intent(this, TrackingActionReceiver::class.java).apply { action = ACTION_RESUME }
            PendingIntent.getBroadcast(
                this, 1, resumeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        } else {
            val pauseIntent = Intent(this, TrackingForegroundService::class.java).apply { action = ACTION_PAUSE }
            PendingIntent.getService(
                this, 1, pauseIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }
        val stopIntent = Intent(this, TrackingForegroundService::class.java).apply { action = ACTION_STOP }
        val stopPi = PendingIntent.getService(
            this, 2, stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val openAppIntent = Intent(this, com.leduong.trekking.MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val openAppPi = PendingIntent.getActivity(
            this, 0, openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("▲ LE DUONG TREKKING")
            .setContentText(statusText)
            .setSmallIcon(com.leduong.trekking.R.drawable.ic_stat_trekking)
            .setContentIntent(openAppPi)
            .setCategory(Notification.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(0, if (isPaused) "Tiếp tục" else "Tạm dừng", togglePi)
            .addAction(0, "Dừng", stopPi)

        return buildXiaomiFocusNotification(builder, statusText, isPaused)
    }

    /**
     * Xiaomi HyperOS Focus/Super Island support is opt-in at ROM/app level. We only
     * attach the documented param_v2 payload after the system reports both a supported
     * protocol and Focus permission. The ordinary Android FGS notification remains the
     * fallback on every other ROM or when Xiaomi ignores the template.
     */
    private fun refreshXiaomiFocusCapability() {
        if (!::gpsHandlerThread.isInitialized) return
        Handler(gpsHandlerThread.looper).post {
            val protocol = try {
                Settings.System.getString(contentResolver, "notification_focus_protocol")?.toIntOrNull() ?: 0
            } catch (_: Exception) { 0 }
            val allowed = try {
                val extras = android.os.Bundle().apply { putString("package", packageName) }
                val result = contentResolver.call(
                    Uri.parse("content://miui.statusbar.notification.public"),
                    "canShowFocus",
                    null,
                    extras
                )
                result?.getBoolean("canShowFocus", false) == true
            } catch (_: Exception) { false }
            xiaomiFocusProtocol = protocol
            xiaomiFocusPermission = allowed
            if (protocol >= 2 && allowed) {
                mainHandler.post {
                    if (serviceRunning && sessionState?.isRecording == true) {
                        updateNotification(null, if (sessionState?.isPaused == true) "Đang tạm dừng" else "Đang ghi hành trình • Focus")
                    }
                }
            }
        }
    }

    private fun buildXiaomiFocusNotification(
        builder: NotificationCompat.Builder,
        statusText: String,
        isPaused: Boolean
    ): Notification {
        if (!xiaomiFocusPermission || xiaomiFocusProtocol < 2) return builder.build()
        return try {
            val conciseStatus = statusText.take(48)
            val paramV2 = JSONObject()
                .put("protocol", 1)
                .put("business", "trekking")
                .put("updatable", true)
                .put("enableFloat", false)
                .put("ticker", if (isPaused) "Tạm dừng trekking" else "Đang trekking")

            if (xiaomiFocusProtocol >= 3) {
                val imageKey = "miui.focus.pic_imageText"
                val picInfo = JSONObject().put("type", 1).put("pic", imageKey)
                val leftTitle = if (isPaused) "Tạm dừng" else if (liveIsSimulated) "Giả lập Trek" else "Đang trekking"
                val textInfoLeft = JSONObject()
                    .put("frontTitle", "LE DUONG TREKKING")
                    .put("title", "$leftTitle • $liveDistanceText")
                    .put("content", "$liveDurationText • $liveElevationText • $livePaceText")
                    .put("useHighLight", true)
                val imageTextInfoLeft = JSONObject()
                    .put("type", 1)
                    .put("picInfo", picInfo)
                    .put("textInfo", textInfoLeft)
                val rightTextInfo = JSONObject()
                    .put("title", liveDistanceText)
                    .put("content", liveDurationText)
                val bigIslandArea = JSONObject()
                    .put("imageTextInfoLeft", imageTextInfoLeft)
                    .put("textInfo", rightTextInfo)
                val smallIslandArea = JSONObject()
                    .put("picInfo", picInfo)
                    .put("textInfo", JSONObject().put("title", liveDistanceText))
                val island = JSONObject()
                    .put("islandProperty", 1)
                    .put("bigIslandArea", bigIslandArea)
                    .put("smallIslandArea", smallIslandArea)
                paramV2
                    .put("islandFirstFloat", true)
                    .put("aodTitle", "$leftTitle $liveDistanceText")
                    .put("param_island", island)

                val focusExtras = android.os.Bundle()
                val pictures = android.os.Bundle()
                pictures.putParcelable(imageKey, Icon.createWithResource(this, com.leduong.trekking.R.drawable.ic_stat_trekking))
                focusExtras.putBundle("miui.focus.pics", pictures)
                builder.addExtras(focusExtras)
            }

            val notification = builder.build()
            notification.extras.putString("miui.focus.param", JSONObject().put("param_v2", paramV2).toString())
            // Android 16+ Live Update / Promoted Ongoing standard hint
            notification.extras.putBoolean("android.requestPromotedOngoing", true)
            notification
        } catch (error: Exception) {
            android.util.Log.w("LDT-HyperOS", "Không thể thêm Focus/Super Island payload; dùng thông báo Android tiêu chuẩn.", error)
            builder.build()
        }
    }

    private fun updateNotification(sample: RawGpsSample?, overrideText: String? = null) {
        val text = overrideText ?: if (sample != null) {
            val accTxt = sample.accuracy?.let { "±${it.toInt()}m" } ?: "N/A"
            "Mẫu #$sampleCount • Đoạn ${sample.segmentId} • $accTxt"
        } else "Đang theo dõi GPS"
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification(text))
    }

    override fun onDestroy() {
        fusedClient.removeLocationUpdates(locationCallback)
        serviceRunning = false
        foregroundReady = false
        if (::gpsHandlerThread.isInitialized) gpsHandlerThread.quitSafely()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private data class Quad<A, B, C, D>(val first: A, val second: B, val third: C, val fourth: D)
}

package com.leduong.trekking.gps

import android.Manifest
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.os.PowerManager
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.location.LocationManagerCompat
import android.content.pm.PackageManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.PermissionState
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import java.util.concurrent.Executors

/** Native GPS bridge. Location permission is requested before starting the location FGS. */
@CapacitorPlugin(
    name = "NativeTracking",
    permissions = [
        Permission(
            alias = "location",
            strings = [Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION]
        ),
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class NativeTrackingPlugin : Plugin() {

    companion object {
        private val databaseExecutor = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "LDT-GPS-Bridge-DB").apply { isDaemon = true }
        }
    }

    private lateinit var store: GpsRawSampleStore

    override fun load() {
        store = GpsRawSampleStore(context)
        TrackingForegroundService.onSampleListener = { sample ->
            notifyListeners("gpsSample", sample.toJsObject())
        }
        TrackingForegroundService.onStateListener = { state ->
            notifyListeners("trackingStateChanged", state.toJsObject())
        }
    }

    @PluginMethod
    fun startSession(call: PluginCall) {
        val sessionId = call.getString("sessionId") ?: "trk-${System.currentTimeMillis()}"
        val mode = call.getString("mode") ?: "HIGH_ACCURACY"
        val active = store.getActiveSessionState()
        if (active?.isRecording == true && active.sessionId != sessionId) {
            call.reject("Một phiên GPS khác đang hoạt động: ${active.sessionId}")
            return
        }
        if (active?.isRecording == true && !active.isPaused && active.sessionId == sessionId &&
            TrackingForegroundService.serviceRunning && TrackingForegroundService.foregroundReady) {
            call.resolve(JSObject().put("sessionId", sessionId).put("started", true).put("alreadyActive", true))
            return
        }
        // A native session can survive after the service/process was killed. In that case
        // starting the same session must recover it rather than falsely reporting it active.

        if (!hasLocationPermission()) {
            requestPermissionForAlias("location", call, "locationPermissionCallback")
            return
        }
        requestNotificationPermissionThenStart(call, sessionId, mode)
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun locationPermissionCallback(call: PluginCall) {
        if (!hasLocationPermission()) {
            call.reject("Bạn cần cấp quyền vị trí chính xác hoặc gần đúng để ghi hành trình.")
            return
        }
        val sessionId = call.getString("sessionId") ?: "trk-${System.currentTimeMillis()}"
        val mode = call.getString("mode") ?: "HIGH_ACCURACY"
        requestNotificationPermissionThenStart(call, sessionId, mode)
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun notificationPermissionCallback(call: PluginCall) {
        // Notification permission is optional for tracking. Android still requires an FGS notification,
        // but on Android 13+ it may only be visible in the system Task Manager when permission is denied.
        startForegroundTracking(call)
    }

    private fun requestNotificationPermissionThenStart(call: PluginCall, sessionId: String, mode: String) {
        call.getData().put("sessionId", sessionId)
        call.getData().put("mode", mode)
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionCallback")
        } else {
            startForegroundTracking(call)
        }
    }

    private fun startForegroundTracking(call: PluginCall) {
        if (!hasLocationPermission()) {
            call.reject("Thiếu quyền vị trí. Hãy cấp quyền rồi thử lại.")
            return
        }
        if (!isLocationEnabled()) {
            call.reject("Dịch vụ vị trí của thiết bị đang tắt. Hãy bật GPS rồi thử lại.")
            return
        }
        val sessionId = call.getString("sessionId") ?: "trk-${System.currentTimeMillis()}"
        val mode = call.getString("mode") ?: "HIGH_ACCURACY"
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_START
            putExtra(TrackingForegroundService.EXTRA_SESSION_ID, sessionId)
            putExtra(TrackingForegroundService.EXTRA_MODE, mode)
        }
        try {
            ContextCompat.startForegroundService(context, intent)
            awaitForegroundReady(call, sessionId)
        } catch (e: SecurityException) {
            call.reject("Android từ chối khởi động dịch vụ GPS. Kiểm tra quyền vị trí và trạng thái ứng dụng.", e)
        } catch (e: Exception) {
            call.reject("Không thể khởi động GPS nền: ${e.message}", e)
        }
    }


    /** Resolve only after Android has actually accepted startForeground() for this session. */
    private fun awaitForegroundReady(call: PluginCall, sessionId: String, attemptsRemaining: Int = 30) {
        Handler(Looper.getMainLooper()).postDelayed({
            val state = store.getActiveSessionState()
            val ready = TrackingForegroundService.serviceRunning &&
                TrackingForegroundService.foregroundReady &&
                state?.sessionId == sessionId && state.isRecording && !state.isPaused
            if (ready) {
                call.resolve(JSObject().put("sessionId", sessionId).put("started", true))
            } else if (attemptsRemaining <= 1) {
                call.reject("Android chưa khởi động được GPS Foreground Service. Phiên được giữ ở trạng thái tạm dừng; hãy kiểm tra quyền Vị trí, thông báo và GPS hệ thống.")
            } else {
                awaitForegroundReady(call, sessionId, attemptsRemaining - 1)
            }
        }, 100L)
    }

    @PluginMethod
    fun pauseSession(call: PluginCall) = sendServiceAction(call, TrackingForegroundService.ACTION_PAUSE, "paused")

    @PluginMethod
    fun resumeSession(call: PluginCall) {
        if (!hasLocationPermission()) {
            call.reject("Thiếu quyền vị trí để tiếp tục ghi GPS.")
            return
        }
        if (!isLocationEnabled()) {
            call.reject("Dịch vụ vị trí của thiết bị đang tắt. Hãy bật GPS rồi thử lại.")
            return
        }
        if (!TrackingForegroundService.serviceRunning) {
            val saved = store.getActiveSessionState()
            if (saved == null) {
                call.reject("Không tìm thấy phiên GPS cần khôi phục.")
                return
            }
            call.getData().put("sessionId", saved.sessionId)
            call.getData().put("mode", saved.mode)
            startForegroundTracking(call)
            return
        }
        sendServiceAction(call, TrackingForegroundService.ACTION_RESUME, "resumed")
    }

    @PluginMethod
    fun stopSession(call: PluginCall) = sendServiceAction(call, TrackingForegroundService.ACTION_STOP, "stopped")

    @PluginMethod
    fun setTrackingMode(call: PluginCall) {
        val requestedMode = call.getString("mode") ?: "BALANCED"
        if (requestedMode != "HIGH_ACCURACY" && requestedMode != "BALANCED" && requestedMode != "BATTERY_SAVER") {
            call.reject("Chế độ GPS không hợp lệ.")
            return
        }
        val saved = store.getActiveSessionState()
        if (saved == null) {
            call.reject("Không có phiên GPS đang hoạt động.")
            return
        }
        if (!TrackingForegroundService.serviceRunning) {
            if (!hasLocationPermission() || !isLocationEnabled()) {
                call.reject("Không thể khôi phục GPS: kiểm tra quyền vị trí và dịch vụ định vị.")
                return
            }
            call.getData().put("sessionId", saved.sessionId)
            call.getData().put("mode", requestedMode)
            startForegroundTracking(call)
            return
        }
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_SET_MODE
            putExtra(TrackingForegroundService.EXTRA_MODE, requestedMode)
        }
        try {
            context.startService(intent)
            call.resolve(JSObject().put("mode", requestedMode).put("updated", true))
        } catch (e: Exception) {
            call.reject("Không thể thay đổi chế độ GPS: ${e.message}", e)
        }
    }

    private fun sendServiceAction(call: PluginCall, action: String, resultKey: String) {
        // Do not recreate a non-foreground Service just to pause/stop a persisted session.
        // Resume is handled separately and promotes the recovered session to a location FGS.
        if (!TrackingForegroundService.serviceRunning) {
            val saved = store.getActiveSessionState()
            if (saved == null) {
                call.resolve(JSObject().put(resultKey, true).put("alreadyStopped", true))
                return
            }
            when (action) {
                TrackingForegroundService.ACTION_PAUSE -> {
                    store.upsertSessionState(saved.copy(isPaused = true))
                    call.resolve(JSObject().put(resultKey, true).put("serviceRunning", false))
                    return
                }
                TrackingForegroundService.ACTION_STOP -> {
                    store.upsertSessionState(saved.copy(isRecording = false, isPaused = false))
                    call.resolve(JSObject().put(resultKey, true).put("serviceRunning", false))
                    return
                }
            }
        }
        val intent = Intent(context, TrackingForegroundService::class.java).apply { this.action = action }
        try {
            context.startService(intent)
            call.resolve(JSObject().put(resultKey, true))
        } catch (e: Exception) {
            call.reject("Không thể điều khiển dịch vụ GPS: ${e.message}", e)
        }
    }

    @PluginMethod
    fun getServiceState(call: PluginCall) {
        val active = store.getActiveSessionState()
        call.resolve(JSObject().apply {
            put("activeSession", active?.toJsObject())
            put("serviceRunning", TrackingForegroundService.serviceRunning)
        })
    }

    @PluginMethod
    fun getUnsyncedSamples(call: PluginCall) {
        val sessionId = call.getString("sessionId")
        if (sessionId.isNullOrBlank()) {
            call.reject("Thiếu mã phiên GPS.")
            return
        }
        val afterTimestampMs = call.getData().optLong("afterTimestampMs", 0L)
        val limit = call.getData().optInt("limit", 5000).coerceIn(1, 5000)
        databaseExecutor.execute {
            try {
                val rows = store.queryUnsyncedSamplesAfter(sessionId, afterTimestampMs, limit)
                val samples = com.getcapacitor.JSArray()
                rows.forEach { samples.put(it.toJsObject()) }
                call.resolve(JSObject().put("samples", samples).put("count", rows.size))
            } catch (error: Exception) {
                call.reject("Không thể đọc dữ liệu GPS đã lưu: ${error.message}", error)
            }
        }
    }

    @PluginMethod
    fun markSamplesSynced(call: PluginCall) {
        val sessionId = call.getString("sessionId")
        if (sessionId.isNullOrBlank()) {
            call.reject("Thiếu mã phiên GPS.")
            return
        }
        val upToTimestampMs = call.getData().optLong("upToTimestampMs", -1L)
        if (upToTimestampMs < 0L) {
            call.reject("Mốc thời gian đồng bộ không hợp lệ.")
            return
        }
        databaseExecutor.execute {
            try {
                val updated = store.markSyncedUpTo(sessionId, upToTimestampMs)
                call.resolve(JSObject().put("updated", updated))
            } catch (error: Exception) {
                call.reject("Không thể đánh dấu dữ liệu GPS đã đồng bộ: ${error.message}", error)
            }
        }
    }

    @PluginMethod
    fun getRuntimeStatus(call: PluginCall) {
        val fine = hasFineLocationPermission()
        val coarse = hasCoarseLocationPermission()
        val runtimeNotificationPermission = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
            context, Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        val notifications = runtimeNotificationPermission && NotificationManagerCompat.from(context).areNotificationsEnabled()
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoringBatteryOptimization = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || pm.isIgnoringBatteryOptimizations(context.packageName)
        val active = store.getActiveSessionState()
        val manufacturer = (Build.MANUFACTURER ?: "").lowercase()
        val brand = (Build.BRAND ?: "").lowercase()
        val xiaomi = manufacturer.contains("xiaomi") || brand.contains("redmi") || brand.contains("poco")
        val hyperOs = readSystemProperty("ro.mi.os.version.name").ifBlank { readSystemProperty("ro.miui.ui.version.name") }
        val focusProtocol = try {
            android.provider.Settings.System.getString(context.contentResolver, "notification_focus_protocol")?.toIntOrNull() ?: 0
        } catch (_: Exception) { 0 }
        // Xiaomi documents Focus protocol 3 as the OS3 Super Island protocol. Avoid relying
        // on a hidden SystemProperties key that may be absent or inaccessible on retail ROMs.
        val islandFeature = focusProtocol >= 3
        val focusPermission = hasXiaomiFocusPermission()
        call.resolve(JSObject().apply {
            put("platform", "android")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("fineLocation", fine)
            put("coarseLocation", coarse)
            put("locationGranted", fine || coarse)
            put("notificationsGranted", notifications)
            put("locationEnabled", isLocationEnabled())
            put("batteryOptimizationIgnored", ignoringBatteryOptimization)
            put("activeSession", active?.toJsObject())
            put("serviceRunning", TrackingForegroundService.serviceRunning)
            put("isXiaomiDevice", xiaomi)
            put("hyperOsVersion", hyperOs)
            put("focusProtocol", focusProtocol)
            put("islandFeature", islandFeature)
            put("focusNotificationPermission", focusPermission)
            put("backgroundLocationPermissionRequired", false)
        })
    }

    @PluginMethod
    fun requestLocationPermission(call: PluginCall) {
        if (hasLocationPermission()) {
            call.resolve(JSObject().put("granted", true).put("fine", hasFineLocationPermission()))
        } else {
            requestPermissionForAlias("location", call, "locationOnlyPermissionCallback")
        }
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun locationOnlyPermissionCallback(call: PluginCall) {
        val granted = hasLocationPermission()
        if (granted) call.resolve(JSObject().put("granted", true).put("fine", hasFineLocationPermission()))
        else call.reject("Bạn chưa cấp quyền vị trí.")
    }

    @PluginMethod
    fun requestNotificationPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) {
            call.resolve(JSObject().put("granted", true))
        } else {
            requestPermissionForAlias("notifications", call, "notificationOnlyPermissionCallback")
        }
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun notificationOnlyPermissionCallback(call: PluginCall) {
        val granted = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    @PluginMethod
    fun openLocationSettings(call: PluginCall) {
        context.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    @PluginMethod
    fun isIgnoringBatteryOptimizations(call: PluginCall) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoring = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || pm.isIgnoringBatteryOptimizations(context.packageName)
        call.resolve(JSObject().put("ignoring", ignoring))
    }

    @PluginMethod
    fun updateLiveMetrics(call: PluginCall) {
        if (!TrackingForegroundService.serviceRunning) {
            call.resolve(JSObject().put("updated", false))
            return
        }
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_UPDATE_METRICS
            putExtra(TrackingForegroundService.EXTRA_DISTANCE_TEXT, call.getString("distanceText") ?: "0.00 km")
            putExtra(TrackingForegroundService.EXTRA_DURATION_TEXT, call.getString("durationText") ?: "00:00")
            putExtra(TrackingForegroundService.EXTRA_ELEVATION_TEXT, call.getString("elevationText") ?: "--m")
            putExtra(TrackingForegroundService.EXTRA_PACE_TEXT, call.getString("paceText") ?: "--/km")
            putExtra(TrackingForegroundService.EXTRA_IS_SIMULATED, call.getBoolean("isSimulated") ?: false)
        }
        try {
            context.startService(intent)
            call.resolve(JSObject().put("updated", true))
        } catch (e: Exception) {
            call.resolve(JSObject().put("updated", false).put("error", e.message))
        }
    }

    @PluginMethod
    fun testHyperIsland(call: PluginCall) {
        val protocol = try {
            Settings.System.getString(context.contentResolver, "notification_focus_protocol")?.toIntOrNull() ?: 0
        } catch (_: Exception) { 0 }
        val focusAllowed = hasXiaomiFocusPermission()
        val hyperOsVer = readSystemProperty("ro.mi.os.version.name")

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = android.app.NotificationChannel(
                TrackingForegroundService.CHANNEL_ID,
                "Theo dõi GPS hành trình",
                android.app.NotificationManager.IMPORTANCE_DEFAULT
            )
            nm.createNotificationChannel(ch)
        }
        val openAppIntent = Intent(context, com.leduong.trekking.MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val openAppPi = android.app.PendingIntent.getActivity(
            context, 99, openAppIntent,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
        )
        val builder = androidx.core.app.NotificationCompat.Builder(context, TrackingForegroundService.CHANNEL_ID)
            .setContentTitle("▲ LE DUONG TREKKING (Hyper Island Test)")
            .setContentText("3.45 km • 01:12:08 • Cao độ 685m")
            .setSmallIcon(com.leduong.trekking.R.drawable.ic_stat_trekking)
            .setContentIntent(openAppPi)
            .setAutoCancel(true)
            .setPriority(androidx.core.app.NotificationCompat.PRIORITY_DEFAULT)

        try {
            val imageKey = "miui.focus.pic_imageText"
            val picInfo = org.json.JSONObject().put("type", 1).put("pic", imageKey)
            val textInfoLeft = org.json.JSONObject()
                .put("frontTitle", "LE DUONG TREKKING")
                .put("title", "Thử nghiệm • 3.45 km")
                .put("content", "01:12:08 • 685m • 6:45/km")
                .put("useHighLight", true)
            val imageTextInfoLeft = org.json.JSONObject()
                .put("type", 1)
                .put("picInfo", picInfo)
                .put("textInfo", textInfoLeft)
            val bigIslandArea = org.json.JSONObject()
                .put("imageTextInfoLeft", imageTextInfoLeft)
                .put("textInfo", org.json.JSONObject().put("title", "3.45 km").put("content", "01:12"))
            val smallIslandArea = org.json.JSONObject()
                .put("picInfo", picInfo)
                .put("textInfo", org.json.JSONObject().put("title", "3.45km"))
            val island = org.json.JSONObject()
                .put("islandProperty", 1)
                .put("bigIslandArea", bigIslandArea)
                .put("smallIslandArea", smallIslandArea)
            val paramV2 = org.json.JSONObject()
                .put("protocol", 1)
                .put("business", "trekking")
                .put("updatable", true)
                .put("enableFloat", true)
                .put("ticker", "LE DUONG TREKKING • 3.45 km")
                .put("islandFirstFloat", true)
                .put("aodTitle", "Trekking 3.45 km")
                .put("param_island", island)

            val focusExtras = Bundle()
            val pictures = Bundle()
            pictures.putParcelable(imageKey, android.graphics.drawable.Icon.createWithResource(context, com.leduong.trekking.R.drawable.ic_stat_trekking))
            focusExtras.putBundle("miui.focus.pics", pictures)
            builder.addExtras(focusExtras)

            val notification = builder.build()
            notification.extras.putString("miui.focus.param", org.json.JSONObject().put("param_v2", paramV2).toString())
            notification.extras.putBoolean("android.requestPromotedOngoing", true)
            nm.notify(3099, notification)
            call.resolve(
                JSObject()
                    .put("sent", true)
                    .put("protocol", protocol)
                    .put("focusPermission", focusAllowed)
                    .put("hyperOsVersion", hyperOsVer)
            )
        } catch (e: Exception) {
            call.reject("Không thể gửi thông báo thử nghiệm: ${e.message}", e)
        }
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        // Open the general settings page. Do not request the policy-sensitive per-app exemption permission.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        call.resolve()
    }

    private fun hasXiaomiFocusPermission(): Boolean {
        return try {
            val extras = Bundle().apply { putString("package", context.packageName) }
            val result = context.contentResolver.call(
                Uri.parse("content://miui.statusbar.notification.public"),
                "canShowFocus",
                null,
                extras
            )
            result?.getBoolean("canShowFocus", false) == true
        } catch (_: Exception) {
            false
        }
    }

    private fun readSystemProperty(key: String): String {
        return try {
            val clazz = Class.forName("android.os.SystemProperties")
            val method = clazz.getMethod("get", String::class.java, String::class.java)
            (method.invoke(null, key, "") as? String).orEmpty()
        } catch (_: Exception) { "" }
    }

    private fun hasFineLocationPermission(): Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    private fun hasCoarseLocationPermission(): Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    private fun hasLocationPermission(): Boolean = hasFineLocationPermission() || hasCoarseLocationPermission()

    private fun isLocationEnabled(): Boolean {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        return try { LocationManagerCompat.isLocationEnabled(manager) } catch (_: Exception) { true }
    }

    private fun RawGpsSample.toJsObject(): JSObject = JSObject().apply {
        put("id", id); put("sessionId", sessionId); put("segmentId", segmentId)
        put("lat", lat); put("lon", lon); put("altitude", altitude)
        put("accuracy", accuracy); put("verticalAccuracy", verticalAccuracy)
        put("speed", speed); put("bearing", bearing); put("timestampMs", timestampMs)
        put("provider", provider); put("syncedToJs", syncedToJs)
    }

    private fun TrackingSessionState.toJsObject(): JSObject = JSObject().apply {
        put("sessionId", sessionId); put("isRecording", isRecording); put("isPaused", isPaused)
        put("currentSegmentId", currentSegmentId); put("mode", mode)
        put("startedAtMs", startedAtMs); put("lastSampleTimestampMs", lastSampleTimestampMs)
    }
}

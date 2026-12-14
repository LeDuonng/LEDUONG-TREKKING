package com.leduong.trekking.gps

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Capacitor Plugin bridge exposing TrackingForegroundService and SQLite raw GPS replay.
 */
@CapacitorPlugin(name = "NativeTracking")
class NativeTrackingPlugin : Plugin() {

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
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_START
            putExtra(TrackingForegroundService.EXTRA_SESSION_ID, sessionId)
            putExtra(TrackingForegroundService.EXTRA_MODE, mode)
        }
        ContextCompat.startForegroundService(context, intent)
        call.resolve(JSObject().put("sessionId", sessionId).put("started", true))
    }

    @PluginMethod
    fun pauseSession(call: PluginCall) {
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_PAUSE
        }
        context.startService(intent)
        call.resolve(JSObject().put("paused", true))
    }

    @PluginMethod
    fun resumeSession(call: PluginCall) {
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_RESUME
        }
        ContextCompat.startForegroundService(context, intent)
        call.resolve(JSObject().put("resumed", true))
    }

    @PluginMethod
    fun stopSession(call: PluginCall) {
        val intent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_STOP
        }
        context.startService(intent)
        call.resolve(JSObject().put("stopped", true))
    }

    @PluginMethod
    fun getUnsyncedSamples(call: PluginCall) {
        val sessionId = call.getString("sessionId")
            ?: return call.reject("sessionId is required")
        val afterTs = call.getLong("afterTimestampMs") ?: 0L
        val limit = call.getInt("limit") ?: 5000
        val samples = store.querySamplesAfter(sessionId, afterTs, limit)
        val arr = JSArray()
        samples.forEach { arr.put(it.toJsObject()) }
        call.resolve(JSObject().put("samples", arr).put("count", samples.size))
    }

    @PluginMethod
    fun markSamplesSynced(call: PluginCall) {
        val sessionId = call.getString("sessionId")
            ?: return call.reject("sessionId is required")
        val upToTs = call.getLong("upToTimestampMs") ?: 0L
        val updated = store.markSyncedUpTo(sessionId, upToTs)
        call.resolve(JSObject().put("updated", updated))
    }

    @PluginMethod
    fun getServiceState(call: PluginCall) {
        val state = store.getActiveSessionState()
        call.resolve(JSObject().put("activeSession", state?.toJsObject()))
    }

    @PluginMethod
    fun isIgnoringBatteryOptimizations(call: PluginCall) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoring = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pm.isIgnoringBatteryOptimizations(context.packageName)
        } else true
        call.resolve(JSObject().put("ignoring", ignoring))
    }

    @PluginMethod
    fun openBatteryOptimizationSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
        call.resolve()
    }

    private fun RawGpsSample.toJsObject(): JSObject = JSObject().apply {
        put("id", id)
        put("sessionId", sessionId)
        put("segmentId", segmentId)
        put("lat", lat)
        put("lon", lon)
        put("altitude", altitude)
        put("accuracy", accuracy)
        put("verticalAccuracy", verticalAccuracy)
        put("speed", speed)
        put("bearing", bearing)
        put("timestampMs", timestampMs)
        put("provider", provider)
        put("syncedToJs", syncedToJs)
    }

    private fun TrackingSessionState.toJsObject(): JSObject = JSObject().apply {
        put("sessionId", sessionId)
        put("isRecording", isRecording)
        put("isPaused", isPaused)
        put("currentSegmentId", currentSegmentId)
        put("mode", mode)
        put("startedAtMs", startedAtMs)
        put("lastSampleTimestampMs", lastSampleTimestampMs)
    }
}

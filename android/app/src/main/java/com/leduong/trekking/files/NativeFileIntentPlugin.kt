package com.leduong.trekking.files

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.util.ArrayDeque
import java.util.concurrent.Executors

/**
 * Receives GPX/KML/KMZ/GeoJSON/JSON/PMTiles files from Android shares, file managers,
 * and an explicit SAF ACTION_OPEN_DOCUMENT picker (wildcard MIME type so unknown extensions
 * like .gpx/.kml/.geojson/.pmtiles are never greyed out in HyperOS / DocumentsUI).
 */
@CapacitorPlugin(name = "NativeFileIntent")
class NativeFileIntentPlugin : Plugin() {
    companion object {
        private const val MAX_IMPORT_BYTES = 64 * 1024 * 1024
        private val ioExecutor = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "LDT-File-Import").apply { isDaemon = true }
        }
        private val mainHandler = Handler(Looper.getMainLooper())
        private val queueLock = Any()
        private val pendingPayloads = ArrayDeque<JSObject>()
        @Volatile private var activeInstance: NativeFileIntentPlugin? = null
        @Volatile private var listenerReady = false

        fun handleIncomingIntent(intent: Intent?, contentResolverOwner: android.content.Context) {
            if (intent == null) return
            val action = intent.action ?: return
            val uri: Uri? = when (action) {
                Intent.ACTION_VIEW -> intent.data
                Intent.ACTION_SEND -> {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
                else -> null
            }
            if (uri == null) return
            val mime = intent.type

            ioExecutor.execute {
                val payload = readUriToPayload(uri, mime, contentResolverOwner) ?: return@execute
                mainHandler.post {
                    val instance = synchronized(queueLock) {
                        val current = activeInstance
                        if (current == null || !listenerReady) {
                            pendingPayloads.addLast(payload)
                            null
                        } else current
                    }
                    instance?.notifyListeners("incomingFile", payload)
                }
            }
        }

        private fun readUriToPayload(uri: Uri, fallbackMime: String?, ctx: android.content.Context): JSObject? {
            return try {
                val resolver = ctx.contentResolver
                var displayName = uri.lastPathSegment ?: "imported_route.gpx"
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                    if (cursor.moveToFirst()) {
                        val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (index >= 0) {
                            val name = cursor.getString(index)
                            if (!name.isNullOrBlank()) displayName = name
                        }
                    }
                }
                // Strip any path prefix that some OEM file managers include in DISPLAY_NAME
                displayName = displayName.substringAfterLast('/').substringAfterLast(':')
                val mime = resolver.getType(uri) ?: fallbackMime ?: "application/octet-stream"
                resolver.openInputStream(uri)?.use { input ->
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(16 * 1024)
                    var total = 0
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > MAX_IMPORT_BYTES) return null
                        output.write(buffer, 0, count)
                    }
                    JSObject().apply {
                        put("fileName", displayName)
                        put("mimeType", mime)
                        put("base64Data", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP))
                    }
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    override fun load() {
        synchronized(queueLock) {
            activeInstance = this
            listenerReady = false
        }
    }

    override fun handleOnDestroy() {
        synchronized(queueLock) {
            if (activeInstance === this) {
                activeInstance = null
                listenerReady = false
            }
        }
        super.handleOnDestroy()
    }

    /** Call only after the JavaScript event listener has been registered. */
    @PluginMethod
    fun setListenerReady(call: PluginCall) {
        val queued = synchronized(queueLock) {
            listenerReady = true
            val items = JSArray()
            while (pendingPayloads.isNotEmpty()) items.put(pendingPayloads.removeFirst())
            items
        }
        call.resolve(JSObject().put("files", queued))
    }

    /**
     * Opens Android Storage Access Framework (ACTION_OPEN_DOCUMENT) with wildcard MIME type
     * so files with custom trekking extensions (.gpx, .kml, .kmz, .geojson, .pmtiles)
     * are always tappable inside Xiaomi HyperOS / DocumentsUI file pickers.
     */
    @PluginMethod
    fun pickFiles(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false)
        }
        startActivityForResult(call, intent, "onFilePicked")
    }

    @ActivityCallback
    private fun onFilePicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        val uri = result.data?.data
        if (uri == null) {
            call.resolve(JSObject().put("cancelled", true))
            return
        }
        ioExecutor.execute {
            val payload = readUriToPayload(uri, null, context)
            mainHandler.post {
                if (payload == null) {
                    call.reject("Không thể đọc tệp đã chọn (vượt quá 64MB hoặc không có quyền truy cập).")
                } else {
                    payload.put("cancelled", false)
                    call.resolve(payload)
                }
            }
        }
    }
}

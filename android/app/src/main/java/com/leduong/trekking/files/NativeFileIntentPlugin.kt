package com.leduong.trekking.files

import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream
import java.util.ArrayDeque
import java.util.concurrent.Executors

/**
 * Receives GPX/KML/KMZ/GeoJSON files from Android shares and file managers.
 * File I/O and Base64 conversion run off the UI thread to avoid blocking the
 * Activity when a large route/archive is opened.
 */
@CapacitorPlugin(name = "NativeFileIntent")
class NativeFileIntentPlugin : Plugin() {
    companion object {
        private const val MAX_IMPORT_BYTES = 32 * 1024 * 1024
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
}

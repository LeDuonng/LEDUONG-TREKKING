package com.leduong.trekking.files

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayOutputStream

/**
 * Handles ACTION_VIEW and ACTION_SEND file intents from Zalo, Google Drive,
 * Files, File Manager, and Android Share Sheet.
 */
@CapacitorPlugin(name = "NativeFileIntent")
class NativeFileIntentPlugin : Plugin() {

    companion object {
        private const val MAX_IMPORT_BYTES = 64 * 1024 * 1024
        private var pendingPayload: JSObject? = null
        private var activeInstance: NativeFileIntentPlugin? = null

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

            val payload = readUriToPayload(uri, intent.type, contentResolverOwner) ?: return
            val instance = activeInstance
            if (instance != null) {
                instance.notifyListeners("incomingFile", payload)
            } else {
                pendingPayload = payload
            }
        }

        private fun readUriToPayload(uri: Uri, fallbackMime: String?, ctx: android.content.Context): JSObject? {
            return try {
                val resolver = ctx.contentResolver
                var displayName = uri.lastPathSegment ?: "imported_route.gpx"
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (idx >= 0) {
                            val name = c.getString(idx)
                            if (!name.isNullOrBlank()) displayName = name
                        }
                    }
                }
                val mime = resolver.getType(uri) ?: fallbackMime ?: "application/octet-stream"
                resolver.openInputStream(uri)?.use { input ->
                    val out = ByteArrayOutputStream()
                    val buf = ByteArray(16 * 1024)
                    var total = 0
                    while (true) {
                        val read = input.read(buf)
                        if (read <= 0) break
                        total += read
                        if (total > MAX_IMPORT_BYTES) return null
                        out.write(buf, 0, read)
                    }
                    val b64 = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                    JSObject().apply {
                        put("fileName", displayName)
                        put("mimeType", mime)
                        put("base64Data", b64)
                    }
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    override fun load() {
        activeInstance = this
    }

    override fun handleOnDestroy() {
        if (activeInstance === this) activeInstance = null
        super.handleOnDestroy()
    }

    @PluginMethod
    fun consumePendingFile(call: PluginCall) {
        val file = pendingPayload
        pendingPayload = null
        call.resolve(JSObject().put("file", file))
    }
}

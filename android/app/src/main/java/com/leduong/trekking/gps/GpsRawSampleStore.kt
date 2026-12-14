package com.leduong.trekking.gps

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class RawGpsSample(
    val id: Long = 0,
    val sessionId: String,
    val segmentId: Int,
    val lat: Double,
    val lon: Double,
    val altitude: Double?,
    val accuracy: Float?,
    val verticalAccuracy: Float?,
    val speed: Float?,
    val bearing: Float?,
    val timestampMs: Long,
    val provider: String,
    val syncedToJs: Boolean = false
)

data class TrackingSessionState(
    val sessionId: String,
    val isRecording: Boolean,
    val isPaused: Boolean,
    val currentSegmentId: Int,
    val mode: String,
    val startedAtMs: Long,
    val lastSampleTimestampMs: Long?
)

/**
 * Crash-safe SQLite store for raw native GPS samples and service state.
 * Native Foreground Service writes samples here BEFORE notifying Capacitor WebView,
 * ensuring zero sample loss and ordered replay if WebView is suspended or killed.
 */
class GpsRawSampleStore(context: Context) :
    SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    companion object {
        private const val DB_NAME = "leduong_native_gps.db"
        private const val DB_VERSION = 1
        private const val TABLE_SAMPLES = "gps_raw_samples"
        private const val TABLE_SESSION = "tracking_session_state"
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.enableWriteAheadLogging()
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_SAMPLES (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                segment_id INTEGER NOT NULL,
                lat REAL NOT NULL,
                lon REAL NOT NULL,
                altitude REAL,
                accuracy REAL,
                vertical_accuracy REAL,
                speed REAL,
                bearing REAL,
                timestamp_ms INTEGER NOT NULL,
                provider TEXT NOT NULL,
                synced_to_js INTEGER NOT NULL DEFAULT 0,
                UNIQUE(session_id, timestamp_ms) ON CONFLICT IGNORE
            )
            """.trimIndent()
        )
        db.execSQL(
            "CREATE INDEX IF NOT EXISTS idx_samples_session_ts ON $TABLE_SAMPLES (session_id, timestamp_ms ASC)"
        )
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_SESSION (
                session_id TEXT PRIMARY KEY,
                is_recording INTEGER NOT NULL,
                is_paused INTEGER NOT NULL,
                current_segment_id INTEGER NOT NULL,
                mode TEXT NOT NULL,
                started_at_ms INTEGER NOT NULL,
                last_sample_timestamp_ms INTEGER
            )
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Future schema migrations go here; never drop user GPS tables.
    }

    fun upsertSessionState(state: TrackingSessionState) {
        val cv = ContentValues().apply {
            put("session_id", state.sessionId)
            put("is_recording", if (state.isRecording) 1 else 0)
            put("is_paused", if (state.isPaused) 1 else 0)
            put("current_segment_id", state.currentSegmentId)
            put("mode", state.mode)
            put("started_at_ms", state.startedAtMs)
            if (state.lastSampleTimestampMs != null) put("last_sample_timestamp_ms", state.lastSampleTimestampMs)
            else putNull("last_sample_timestamp_ms")
        }
        writableDatabase.insertWithOnConflict(TABLE_SESSION, null, cv, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun getActiveSessionState(): TrackingSessionState? {
        readableDatabase.rawQuery(
            "SELECT session_id, is_recording, is_paused, current_segment_id, mode, started_at_ms, last_sample_timestamp_ms FROM $TABLE_SESSION WHERE is_recording = 1 LIMIT 1",
            null
        ).use { c ->
            if (!c.moveToFirst()) return null
            return TrackingSessionState(
                sessionId = c.getString(0),
                isRecording = c.getInt(1) == 1,
                isPaused = c.getInt(2) == 1,
                currentSegmentId = c.getInt(3),
                mode = c.getString(4),
                startedAtMs = c.getLong(5),
                lastSampleTimestampMs = if (c.isNull(6)) null else c.getLong(6)
            )
        }
    }

    fun insertRawSample(sample: RawGpsSample): Long {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val cv = ContentValues().apply {
                put("session_id", sample.sessionId)
                put("segment_id", sample.segmentId)
                put("lat", sample.lat)
                put("lon", sample.lon)
                if (sample.altitude != null) put("altitude", sample.altitude) else putNull("altitude")
                if (sample.accuracy != null) put("accuracy", sample.accuracy) else putNull("accuracy")
                if (sample.verticalAccuracy != null) put("vertical_accuracy", sample.verticalAccuracy) else putNull("vertical_accuracy")
                if (sample.speed != null) put("speed", sample.speed) else putNull("speed")
                if (sample.bearing != null) put("bearing", sample.bearing) else putNull("bearing")
                put("timestamp_ms", sample.timestampMs)
                put("provider", sample.provider)
                put("synced_to_js", if (sample.syncedToJs) 1 else 0)
            }
            val rowId = db.insertWithOnConflict(TABLE_SAMPLES, null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            if (rowId > 0) {
                db.execSQL(
                    "UPDATE $TABLE_SESSION SET last_sample_timestamp_ms = ? WHERE session_id = ?",
                    arrayOf<Any>(sample.timestampMs, sample.sessionId)
                )
            }
            db.setTransactionSuccessful()
            return rowId
        } finally {
            db.endTransaction()
        }
    }

    fun querySamplesAfter(sessionId: String, afterTimestampMs: Long, limit: Int = 5000): List<RawGpsSample> {
        val out = ArrayList<RawGpsSample>()
        readableDatabase.rawQuery(
            """
            SELECT id, session_id, segment_id, lat, lon, altitude, accuracy, vertical_accuracy, speed, bearing, timestamp_ms, provider, synced_to_js
            FROM $TABLE_SAMPLES
            WHERE session_id = ? AND timestamp_ms > ?
            ORDER BY timestamp_ms ASC
            LIMIT ?
            """.trimIndent(),
            arrayOf(sessionId, afterTimestampMs.toString(), limit.toString())
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    RawGpsSample(
                        id = c.getLong(0),
                        sessionId = c.getString(1),
                        segmentId = c.getInt(2),
                        lat = c.getDouble(3),
                        lon = c.getDouble(4),
                        altitude = if (c.isNull(5)) null else c.getDouble(5),
                        accuracy = if (c.isNull(6)) null else c.getFloat(6),
                        verticalAccuracy = if (c.isNull(7)) null else c.getFloat(7),
                        speed = if (c.isNull(8)) null else c.getFloat(8),
                        bearing = if (c.isNull(9)) null else c.getFloat(9),
                        timestampMs = c.getLong(10),
                        provider = c.getString(11),
                        syncedToJs = c.getInt(12) == 1
                    )
                )
            }
        }
        return out
    }

    fun queryUnsyncedSamplesAfter(sessionId: String, afterTimestampMs: Long, limit: Int = 5000): List<RawGpsSample> {
        val out = ArrayList<RawGpsSample>()
        readableDatabase.rawQuery(
            """
            SELECT id, session_id, segment_id, lat, lon, altitude, accuracy, vertical_accuracy, speed, bearing, timestamp_ms, provider, synced_to_js
            FROM $TABLE_SAMPLES
            WHERE session_id = ? AND timestamp_ms > ? AND synced_to_js = 0
            ORDER BY timestamp_ms ASC
            LIMIT ?
            """.trimIndent(),
            arrayOf(sessionId, afterTimestampMs.toString(), limit.coerceIn(1, 5000).toString())
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    RawGpsSample(
                        id = c.getLong(0), sessionId = c.getString(1), segmentId = c.getInt(2),
                        lat = c.getDouble(3), lon = c.getDouble(4),
                        altitude = if (c.isNull(5)) null else c.getDouble(5),
                        accuracy = if (c.isNull(6)) null else c.getFloat(6),
                        verticalAccuracy = if (c.isNull(7)) null else c.getFloat(7),
                        speed = if (c.isNull(8)) null else c.getFloat(8),
                        bearing = if (c.isNull(9)) null else c.getFloat(9),
                        timestampMs = c.getLong(10), provider = c.getString(11),
                        syncedToJs = c.getInt(12) == 1
                    )
                )
            }
        }
        return out
    }

    fun markSyncedUpTo(sessionId: String, upToTimestampMs: Long): Int {
        val cv = ContentValues().apply { put("synced_to_js", 1) }
        return writableDatabase.update(
            TABLE_SAMPLES,
            cv,
            "session_id = ? AND timestamp_ms <= ? AND synced_to_js = 0",
            arrayOf(sessionId, upToTimestampMs.toString())
        )
    }
}

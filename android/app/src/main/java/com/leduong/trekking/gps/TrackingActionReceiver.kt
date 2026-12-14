package com.leduong.trekking.gps

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

/** Notification actions are explicit user interactions. Resume must start/promote a location FGS. */
class TrackingActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != TrackingForegroundService.ACTION_RESUME) return
        val serviceIntent = Intent(context, TrackingForegroundService::class.java).apply {
            action = TrackingForegroundService.ACTION_RESUME
        }
        try {
            ContextCompat.startForegroundService(context, serviceIntent)
        } catch (error: Exception) {
            android.util.Log.e("LDT-GPS", "Unable to resume tracking from notification action", error)
        }
    }
}

package com.leduong.trekking

import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "NativeSystemBars")
class NativeSystemBarsPlugin : Plugin() {
    @PluginMethod
    fun setAppearance(call: PluginCall) {
        val darkContent = call.getBoolean("darkContent") ?: false
        activity.runOnUiThread {
            val controller = WindowInsetsControllerCompat(activity.window, activity.window.decorView)
            controller.isAppearanceLightStatusBars = darkContent
            controller.isAppearanceLightNavigationBars = darkContent
            call.resolve(JSObject().put("applied", true))
        }
    }
}

package com.leduong.trekking

import android.Manifest
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.PermissionState
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission

/** Controls the rear LED torch without opening a camera preview or keeping a camera stream alive. */
@CapacitorPlugin(
    name = "NativeTorch",
    permissions = [Permission(alias = "camera", strings = [Manifest.permission.CAMERA])]
)
class NativeTorchPlugin : Plugin() {
    private var activeCameraId: String? = null

    @PluginMethod
    fun setTorch(call: PluginCall) {
        val enabled = call.getBoolean("enabled") ?: false
        if (enabled && ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback")
            return
        }
        applyTorch(enabled, call)
    }

    @com.getcapacitor.annotation.PermissionCallback
    private fun cameraPermissionCallback(call: PluginCall) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            call.reject("Bạn chưa cấp quyền Camera để bật đèn LED Flash.")
            return
        }
        applyTorch(true, call)
    }

    private fun applyTorch(enabled: Boolean, call: PluginCall) {
        try {
            val manager = context.getSystemService(CameraManager::class.java)
            val cameraId = activeCameraId ?: run {
                val flashIds = manager.cameraIdList.filter { id ->
                    manager.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
                }
                flashIds.firstOrNull { id ->
                    manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK
                } ?: flashIds.firstOrNull()
            } ?: run {
                call.reject("Thiết bị không có đèn LED Flash.")
                return
            }
            manager.setTorchMode(cameraId, enabled)
            activeCameraId = if (enabled) cameraId else null
            call.resolve(JSObject().put("enabled", enabled))
        } catch (e: SecurityException) {
            call.reject("Android từ chối quyền Camera/Flash.", e)
        } catch (e: Exception) {
            call.reject("Không thể điều khiển đèn LED Flash: ${e.message}", e)
        }
    }

    override fun handleOnDestroy() {
        try {
            activeCameraId?.let { context.getSystemService(CameraManager::class.java).setTorchMode(it, false) }
        } catch (_: Exception) {
            // System may already have revoked camera access or turned the torch off.
        }
        activeCameraId = null
        super.handleOnDestroy()
    }
}

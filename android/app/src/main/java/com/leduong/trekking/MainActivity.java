package com.leduong.trekking;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.Window;
import android.view.WindowManager.LayoutParams;

import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.leduong.trekking.files.NativeFileIntentPlugin;
import com.leduong.trekking.gps.NativeTrackingPlugin;
import com.leduong.trekking.NativeTorchPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        androidx.core.splashscreen.SplashScreen.installSplashScreen(this);
        registerPlugin(NativeTrackingPlugin.class);
        registerPlugin(NativeFileIntentPlugin.class);
        registerPlugin(NativeSystemBarsPlugin.class);
        registerPlugin(NativeTorchPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge-to-edge is intentional. Insets are applied once to the WebView host so
        // the web UI remains clear of the camera cutout, status bar and gesture area.
        EdgeToEdge.enable(this);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        configureDisplayCutout();
        applySafeInsets();

        NativeFileIntentPlugin.Companion.handleIncomingIntent(getIntent(), this);
    }

    private void configureDisplayCutout() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            Window window = getWindow();
            WindowManager.LayoutParams params = window.getAttributes();
            // Draw the app background edge-to-edge at short-edge cutouts. Actual controls
            // remain inside the WindowInsets safe rectangle applied below.
            params.layoutInDisplayCutoutMode = LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(params);
        }
    }

    private void applySafeInsets() {
        final ViewGroup content = findViewById(android.R.id.content);
        if (content == null) return;
        final int initialLeft = content.getPaddingLeft();
        final int initialTop = content.getPaddingTop();
        final int initialRight = content.getPaddingRight();
        final int initialBottom = content.getPaddingBottom();

        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {
            Insets safe = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            view.setPadding(
                initialLeft + safe.left,
                initialTop + safe.top,
                initialRight + safe.right,
                initialBottom + safe.bottom
            );
            // Do not consume: WebView children may still need IME/window inset information.
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(content);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        NativeFileIntentPlugin.Companion.handleIncomingIntent(intent, this);
    }
}

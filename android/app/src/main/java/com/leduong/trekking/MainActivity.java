package com.leduong.trekking;

import android.content.Intent;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.leduong.trekking.files.NativeFileIntentPlugin;
import com.leduong.trekking.gps.NativeTrackingPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeTrackingPlugin.class);
        registerPlugin(NativeFileIntentPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        NativeFileIntentPlugin.Companion.handleIncomingIntent(getIntent(), this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        NativeFileIntentPlugin.Companion.handleIncomingIntent(intent, this);
    }
}

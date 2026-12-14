import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.leduong.trekking',
  appName: 'LE DUONG TREKKING',
  webDir: 'dist',
  bundledWebRuntime: false,
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#07130f'
  },
  plugins: {
    // MainActivity applies WindowInsets to the native content root. Disable
    // Capacitor's second inset handler to prevent double padding on Android.
    SystemBars: {
      insetsHandling: 'disable'
    },
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#07130f',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false
    }
  }
};

export default config;

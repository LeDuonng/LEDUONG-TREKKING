# Build and release guide

## Toolchain

Use Node.js 24+, npm 12+, Android Studio 2026.1.4+, Android SDK API 37 and the Android Studio bundled JDK. Capacitor 9's current setup guide lists Node 24+ and Android Studio 2026.1.4 as minimum requirements.

## Debug APK (Windows)

1. Install Node 24 LTS.
2. Install Android Studio 2026.1.4 or later.
3. In SDK Manager install Android SDK Platform 37, Platform-Tools and Build-Tools.
4. Set `ANDROID_HOME` to the SDK folder (normally `%LOCALAPPDATA%\Android\Sdk`).
5. Open this project folder and run:

```bat
scripts\build-android.bat
```

APK output:

```text
release\LE_DUONG_TREKKING_3.1.1-debug.apk
```

## Debug APK (Linux/macOS)

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
./scripts/build-android.sh
```

## Android Studio manual build

1. `npm install`
2. `npm run build`
3. `npx cap sync android`
4. Open the `android/` folder in Android Studio.
5. Wait for Gradle sync, select the `app` configuration and build/run on a connected device.

## Signed release

Do not distribute a release APK signed with the debug key. Keep the keystore in two secure backups. Set `LDT_KEYSTORE_PATH`, `LDT_KEYSTORE_PASSWORD`, `LDT_KEY_ALIAS`, and `LDT_KEY_PASSWORD`, then run `scripts/build-android-release.bat` or `scripts/build-android-release.sh`.

Never put passwords or keystores in source control. A lost signing key can prevent updates to an installed application.

## GitHub Release

The GitHub Actions workflow uploads a build artifact for main/manual runs. If you push a version tag such as `v3.1.1`, the workflow also creates a GitHub pre-release and attaches the named `LE_DUONG_TREKKING_3.1.1-debug.apk`. GitHub's automatically generated “Source code (zip/tar.gz)” is source, not an APK.

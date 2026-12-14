# ▲ LE DUONG TREKKING V3.1.1

Offline-first trekking platform with a Web/PWA client and an Android Capacitor shell.

## Project layout

- `src/`: TypeScript application source.
- `public/`: PWA manifest, Service Worker, app icons and static public files.
- `android/`: Android Studio project, native GPS foreground service, system bar insets, file-intent bridge and runtime permission bridge.
- `scripts/`: Windows and Linux build scripts.
- `docs/`: feature audit, Android permission matrix, HyperOS notes and build instructions.

## Build requirements

- Node.js **24 or newer** and npm 12 or newer.
- Android Studio **2026.1.4 or newer** for Capacitor 9.
- Android SDK Platform 37, Android SDK Build-Tools and Platform-Tools.
- JDK đi kèm Android Studio (khuyến nghị dùng bundled JDK; build chưa được thực thi trong môi trường hiện tại).
- A physical Android device is recommended for GPS, camera flash, screen cutouts, HyperOS background management and notification validation.

After dependencies are installed, run `npx cap sync android` before opening Android Studio.

The Android module uses application ID `com.leduong.trekking`, min SDK 26, target/compile SDK 37 and version `3.1.1` / `30101`. The package targets Capacitor 9 and requires Node.js 24+ and npm 12+; Java 21 and Android SDK 37 are used for Android builds.

## Install dependencies and run Web/PWA

```bash
npm install
npm run dev
```

Build Web/PWA:

```bash
npm run typecheck
npm test
npm run build
```

The static web output is written to `dist/`. Deploy the **contents of `dist/`**, not the repository root, to Cloudflare Pages.

## Build Android debug APK

Windows:

```bat
scripts\build-android.bat
```

Linux/macOS:

```bash
chmod +x scripts/build-android.sh
./scripts/build-android.sh
```

The script builds the web assets, runs `npx cap sync android`, builds `assembleDebug` and copies the APK into `release/`.

## Build a signed release APK

Create and safely store your own upload/release keystore. Do not commit the keystore or passwords into Git.

Set these environment variables before running the release script:

- `LDT_KEYSTORE_PATH` – absolute path to `.jks` / `.keystore` file.
- `LDT_KEYSTORE_PASSWORD`.
- `LDT_KEY_ALIAS`.
- `LDT_KEY_PASSWORD`.

Windows PowerShell example:

```powershell
$env:LDT_KEYSTORE_PATH = 'C:\keys\le-duong-trekking.jks'
$env:LDT_KEYSTORE_PASSWORD = '...'
$env:LDT_KEY_ALIAS = 'leduong'
$env:LDT_KEY_PASSWORD = '...'
.\scripts\build-android-release.bat
```

Linux/macOS example:

```bash
export LDT_KEYSTORE_PATH="$HOME/keys/le-duong-trekking.jks"
export LDT_KEYSTORE_PASSWORD='...'
export LDT_KEY_ALIAS='leduong'
export LDT_KEY_PASSWORD='...'
./scripts/build-android-release.sh
```

The signed release APK is copied to `release/LE_DUONG_TREKKING_3.1.1-release.apk`.

## Native architecture

- `NativeTracking`: requests location and notification permissions on demand, starts/stops/pauses a location Foreground Service and provides native SQLite sample recovery.
- `TrackingForegroundService`: records raw fused-location samples while a user-started tracking session is active; it does not promise to survive Force Stop, revoked permissions, disabled location or all OEM battery policies.
- `NativeSystemBars`: adjusts Android status/navigation bar icon appearance for app themes.
- `NativeFileIntent`: receives route files shared/opened from Android apps using content URIs; no broad storage permission is requested.

## Data safety

- V2.6.3 IndexedDB migration is included in the application source.
- Native raw GPS samples are persisted in SQLite before being emitted to the WebView.
- Use the in-app JSON backup/export before migrating a live installation or installing a test build that uses a different package ID.
- App backup via Android Auto Backup is disabled; users control portable backups through the app.

## Known platform constraints

- Web/PWA GPS is not guaranteed to continue while the browser is backgrounded or the screen is locked.
- Android Foreground Service is the preferred background GPS path. Start tracking while the app is visible and location permission is granted.
- Xiaomi HyperOS Focus/Super Island: the native tracking notification adds a best-effort `miui.focus.param` payload only when the ROM reports a supported Focus protocol and Focus permission. The payload follows Xiaomi public example fields; actual display still needs exact Template Library / app permission validation on the target ROM. Standard Android Foreground Service notification is always the fallback.
- Offline map packages are user/self-hosted PMTiles imports or manifest downloads from sources you are licensed to use. No bulk tile scraping from public tile endpoints is included.

See `docs/` before distributing builds.

## Review report

See [`BAO_CAO_RA_SOAT_V3.1.1.md`](./BAO_CAO_RA_SOAT_V3.1.1.md) for the source audit, permission matrix summary, build limitations and Redmi K60 Ultra acceptance checklist.

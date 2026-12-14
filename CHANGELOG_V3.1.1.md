# CHANGELOG – ▲ LE DUONG TREKKING V3.1.1

## Android / GPS
- Added native Android Foreground Service for user-started location tracking, including pause/resume/stop notification actions.
- Persisted native GPS samples to SQLite before sending events to the WebView; added bounded replay/sync from SQLite into IndexedDB.
- Fixed GPS batch timestamp handling and recover persisted sessions as paused when the native service is no longer running.
- Wait for foreground-service promotion before returning a successful native start result.
- Handle permission loss and fused-location request failures by pausing the session and updating the notification.
- Added native LED torch support through CameraManager, with CAMERA permission requested only on explicit use.
- Added safe Android file intent/share handling with app-scoped FileProvider paths.

## Display / HyperOS
- Added Android edge-to-edge and WindowInsets handling for status/navigation bars and display cutouts.
- Added responsive CSS safe-area support for browser PWA layouts, small screens and landscape mode.
- Avoided double insets by making the native Android root the single safe-area owner.
- Added Xiaomi Focus protocol and permission diagnostics; best-effort `miui.focus.param` payload is attached only when supported protocol and Focus permission are reported. Standard FGS notification remains fallback.

## Trekking core
- Preserved local-first IndexedDB data and V2.6.3 migration path.
- Added multi-mountain / multi-trail / multi-trip data management and GPX/KML/KMZ/GeoJSON workflows.
- Added segment-aware GPS metrics, route progress, flythrough playback and offline region package validation.
- Added coordinate conversion, daylight calculation, SOS confirmation, checklist/weight tools, local team share and journal/story export modules.
- Removed silent fallback to Bà Đen coordinates when no user/route location is available.

## Build and release
- Pinned package versions and set Capacitor 9 toolchain requirements (Node 24+, npm 12+, JDK 21, Android SDK API 37).
- Added Windows/Linux debug and signed-release build scripts.
- Added GitHub Actions workflow to produce a debug APK artifact and attach it to a pre-release when a version tag such as `v3.1.1` is pushed.

## Validation limitations
- TypeScript syntax, XML, JSON and shell-script syntax checks passed in the preparation environment.
- Full `npm install`, strict TypeScript typecheck, Vitest run, Vite production build and Gradle APK build were not run in this environment because required toolchain/dependencies/Android SDK were unavailable.
- Real-device acceptance testing on Redmi K60 Ultra is still required. Xiaomi Hyper Island must not be considered confirmed until the correct ROM, Focus permission and template are validated on-device.

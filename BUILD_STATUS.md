# Build status – ▲ LE DUONG TREKKING V3.1.1

## Deliverable

This is a hybrid Web/PWA + Android Capacitor **source package ready for a supported build environment**. It is not an APK artifact; no binary APK is included from this workspace.

## Validation performed in this workspace

- TypeScript syntax transpilation: 56 `.ts` files across application, tests and build configuration; zero syntax diagnostics.
- Android XML well-formedness: 14 XML files parsed successfully.
- JSON validation: package metadata, TypeScript config and generated Capacitor asset configs parsed successfully.
- Shell syntax validation: Linux debug APK build script passed `bash -n`.
- Kotlin parser check: compiler emitted no Kotlin syntax/parser diagnostics; full type compilation is not possible without AndroidX, Capacitor and Google Play Services dependencies.
- Permission manifest review: only INTERNET, coarse/fine location, foreground service/location, notifications, camera (optional torch), and vibration are declared.
- Version metadata is consistent across the package, Android Gradle config, build scripts and workflow.
- Gradle wrapper / AGP pairing: AGP 9.4.1 with Gradle 9.8.2, matching the current official compatibility table.
- Source and UI review: Android WindowInsets/cutout handling, native safe-area ownership, GPS session recovery, notification actions, scoped FileProvider paths, and Xiaomi Focus/Super Island payload fallback paths.

## Not performed / not verified

- `npm install`, strict `tsc --noEmit`, `npm test`, and Vite production build: not run. This workspace has Node 22.16/npm 10.9; Capacitor 9 requires Node 24+ and npm 12+, and registry access timed out.
- Android Gradle build and APK signing: not run. Android SDK Platform 37 / Build Tools are not installed in this workspace.
- No physical-device validation was performed on Redmi K60 Ultra. GPS screen-off, HyperOS battery policy, cutout/gesture layout, torch and notifications require device tests.
- Xiaomi Hyper Island was not confirmed on the user's ROM. Source sends a best-effort public-example `miui.focus.param` only when the ROM reports a supported Focus protocol and Focus permission; actual display still depends on Xiaomi's template/app permission and ROM validation. Standard Android FGS notification is always the fallback.
- No package lockfile is included. Exact package versions are pinned in `package.json`; the first `npm install` on the build machine will generate a lockfile.

## Build on Windows

Follow `HUONG_DAN_BUILD_APK_V3.1.1.md` or run `scripts\\build-android.bat` after installing Node 24+, npm 12+, Android Studio 2026.1.4+, JDK 21 and Android SDK Platform 37.

Debug APK output: `release\\LE_DUONG_TREKKING_3.1.1-debug.apk`.

Signed Release APK output: `release\\LE_DUONG_TREKKING_3.1.1-release.apk` (requires the user's own signing keystore and environment variables).

GitHub Actions workflow: `.github/workflows/android-build.yml`. Push to `main` or run it manually to produce an artifact. Push a tag such as `v3.1.1` to additionally create a GitHub pre-release with the debug APK attached.

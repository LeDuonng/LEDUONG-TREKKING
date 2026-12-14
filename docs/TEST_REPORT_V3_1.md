# LE DUONG TREKKING 3.1.1 – Test report

## Automated checks performed in this workspace

- TypeScript syntax transpilation: 56 `.ts` files across application, tests and build config; zero syntax diagnostics. This is syntax-only, not a strict project typecheck.
- Android XML resources/manifest: 13 XML files parsed successfully.
- Capacitor WebView layout uses `com.getcapacitor.CapacitorWebView`.
- Manual native WindowInsets handling is the single owner; Capacitor `SystemBars.insetsHandling` is disabled to avoid double padding.
- Native GPS start resolves only after the Android service has promoted itself to foreground; failures/timeouts reject instead of showing a premature success.
- Native GPS async location request failure persists the session as paused and updates the ongoing notification.
- JSON manifests/configuration: package.json, tsconfig and generated Capacitor JSON assets parsed successfully.
- Shell build scripts: Linux debug script passed `bash -n`; Kotlin parser check reported no syntax diagnostics, but dependency/type compilation is not claimed.
- Native bridge contract review: added Android implementations for `getServiceState`, `getUnsyncedSamples`, and `markSamplesSynced`; those methods are called by the TypeScript tracker bridge.
- GPS callback persistence moved off the UI thread; JavaScript bridge sample events are dispatched on the main thread.
- Android file intent reads moved to a background executor and startup intents are queued until the WebView listener is ready.

## Not run / not passed

- `npm install`, `npm test`, `npm run typecheck`, and full Vite build could not be completed in this workspace because npm registry access timed out and dependencies were not present.
- Android Gradle build and APK generation were not run: Android SDK Platform 37 / Android SDK Build Tools were not installed in this workspace.
- No physical-device tests were run. In particular, no claims are made that GPS survives every HyperOS battery policy or that Hyper Island is enabled. A best-effort public-example `miui.focus.param` payload is now added only when protocol and Focus permission are reported; Xiaomi template approval and K60 Ultra ROM validation remain outstanding.

## Required before public release

1. Run the Windows build script or the GitHub Actions workflow to produce a debug APK.
2. Install on Redmi K60 Ultra and run the display, permission, GPS, notification and flashlight acceptance tests.
3. Compare native SQLite raw samples to the final GPX/track after a 60-minute screen-off test.
4. Test backup + restore, including a backup created by V2.6.3.
5. Obtain/confirm Xiaomi Focus Notification permission and validate the correct OS2/OS3 template on the actual K60 Ultra ROM before claiming Hyper Island support.

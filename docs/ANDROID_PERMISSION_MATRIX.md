# Android permission and privacy review – V3.1.1

The manifest is intentionally limited to permissions tied to an actual trekking feature. Permissions are requested only when the user invokes the feature that needs them.

| Permission | Why it exists | When it is used | Runtime prompt? |
|---|---|---|---|
| `INTERNET` | Map tiles, weather, external data packs, optional online resources | When those online screens/resources are used | No |
| `ACCESS_COARSE_LOCATION` | Approximate location fallback | When starting GPS / locate | Yes |
| `ACCESS_FINE_LOCATION` | Accurate route recording and navigation | When starting GPS / locate | Yes; user may choose approximate on Android 12+ |
| `FOREGROUND_SERVICE` | Keep user-started GPS session in a foreground service | Only after Start Tracking | No |
| `FOREGROUND_SERVICE_LOCATION` | Declare the location FGS type on modern Android | Only after Start Tracking | No |
| `POST_NOTIFICATIONS` | Show the ongoing tracking notification and controls | Requested when tracking starts, Android 13+ | Yes; denial does not replace the required FGS notification, but normal notification visibility may be limited by Android |
| `CAMERA` | Optional rear LED torch using Android CameraManager (no camera preview) | Only when user taps the flashlight feature | Yes, requested by NativeTorch plugin on demand |
| `VIBRATE` | Haptic SOS/timer feedback | Only when vibration is triggered | No |

## Permissions deliberately not requested

- `ACCESS_BACKGROUND_LOCATION`: not required for the supported flow where the user opens the app, grants foreground location permission, and explicitly starts the location Foreground Service while the activity is visible. Android restricts starting a location FGS from the background when only while-in-use permission is held; do not attempt to bypass this restriction.
- `WAKE_LOCK`: no permanent partial wake lock is acquired by default because it can materially increase battery drain. Verify screen-off GPS on the target device and change only if real testing justifies it.
- `READ_EXTERNAL_STORAGE`, `READ_MEDIA_*`, `MANAGE_EXTERNAL_STORAGE`: file imports use Android `content://` URI grants / share intents instead of broad storage access.
- `CALL_PHONE`: emergency call uses a system `tel:` link / dialer confirmation, not direct unattended calling.
- `SEND_SMS`: SOS message is prefilled in the system SMS composer; the user confirms sending.
- `RECORD_AUDIO`, contacts, phone-state, SMS read permissions: not needed by the current feature set.

## Camera / flashlight flow

The native Android build uses `CameraManager.setTorchMode()` through `NativeTorchPlugin`, requests `CAMERA` only after the user taps the flashlight button, and switches the torch off when leaving the Safety screen or destroying the plugin. A browser PWA may use `getUserMedia` where supported and granted.

## Runtime flow

1. User taps Start Tracking while the app is visible.
2. App asks for location only if not already granted.
3. App checks system Location is enabled.
4. App requests notification permission on Android 13+; a denial is recorded, but the user can still proceed with tracking where the OS permits it.
5. App starts `TrackingForegroundService` with `foregroundServiceType="location"`.
6. Service creates its notification immediately and persists GPS samples to native SQLite before notifying the WebView.
7. If location permission is revoked or Location is disabled, the service reports the failure and the app must not claim that recording continues.

## Xiaomi / HyperOS on Redmi K60 Ultra

Recommended first-run setup:

- Grant Precise location when the user wants accurate tracking; Approximate location remains a supported low-accuracy fallback.
- Allow notifications so the ongoing GPS notification and its Pause/Resume/Stop actions are visible.
- Keep system Location enabled.
- Start the tracking session from the app while it is in the foreground.
- If testing shows HyperOS stops updates after screen-off, check App info → Battery saver and select No restrictions for this app. This is an OEM-specific mitigation, not a guaranteed setting and not a mandatory runtime permission.
- Enable Background autostart only if that option exists and an observed use case needs it; it is not a substitute for starting a location FGS from a visible activity.
- Locking the app in Recents is optional and is not a guarantee against Force Stop or system termination.

Do not tell users to grant “Allow all the time” for this user-started Foreground Service flow. Do not request Android's special battery-optimization exemption by default.

## User-facing transparency

Explain before prompting:
- Location is used to show the user's position and record the route they explicitly start.
- Background operation is used only while that recording session remains active.
- Raw coordinates are saved locally for recovery and route statistics.
- The user can pause/stop tracking and revoke location permission in system settings.

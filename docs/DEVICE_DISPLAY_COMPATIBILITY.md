# Display compatibility – notch, punch-hole, rounded corners and gesture navigation

## Android native window

`MainActivity` enables edge-to-edge drawing and applies the union of:
- `WindowInsetsCompat.Type.systemBars()`
- `WindowInsetsCompat.Type.displayCutout()`

Insets are applied once to the Android content root (top/bottom for system bars, left/right for landscape cutouts). `capacitor.config.ts` sets `SystemBars.insetsHandling = disable` so Capacitor does not apply a second set of insets. The listener does not consume insets so the WebView can still receive IME information. The app does not lock orientation.

## Web content

- The viewport uses `viewport-fit=cover`.
- Web/PWA uses CSS `env(safe-area-inset-*)` values.
- Native Android adds `.native-android` and zeroes the CSS insets because the Android root already applies WindowInsets. This avoids double-padding.
- Bottom navigation, bottom sheets, modal panels, map controls and toast overlays use the safe-area variables.
- Landscape layouts with short height reduce the bottom navigation height and reserve left/right cutout insets.
- The Android app uses a transparent status and navigation bar with icon contrast updated when the user changes theme.

## Xiaomi HyperOS / Hyper Island

The operating-system island is not part of the app's WebView viewport. Do not place a fake pill at the top of the HTML. A valid Xiaomi Focus Notification may appear in the OS-managed island only on supported HyperOS releases and after Xiaomi's app permission and scenario validation.

## Device test checklist

Test on the Redmi K60 Ultra with the exact installed HyperOS build:
- Portrait with status bar visible.
- Portrait with camera front cutout / notification shade.
- Gesture navigation and three-button navigation if available.
- Landscape with cutout at the side.
- Keyboard open in forms.
- Fullscreen 3D map enter/exit.
- Modal and bottom sheet near the navigation gesture area.
- Dark, Light and Outdoor theme status-bar icon contrast.
- App resume after screen rotation and after system bars reappear.

Also test at least one centered punch-hole phone, one corner/side cutout landscape case, and a tablet if supported.

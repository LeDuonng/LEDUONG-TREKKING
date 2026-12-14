# LE DUONG TREKKING 3.1.1 – Feature audit

This is a source-level audit of the supplied project. A feature is not marked device-verified until tested on physical devices.

| Area | Status | Notes / limits |
|---|---|---|
| Multi-mountain / multi-trail records | Implemented in source | User-created records and imported route workflows; no fabricated trail catalogue is bundled. |
| GPX/KML/KMZ/GeoJSON parsing | Implemented in source | Large-file limits and device memory still need physical stress testing. |
| GPS filtering and segment-aware statistics | Implemented in source | Kalman/segment logic requires comparison against reference tracks. |
| Android foreground GPS | Implemented in source; device test required | User must start it from a visible Activity with Location permission. Native SQLite stores raw samples; WebView sync replays them. |
| Web/PWA GPS | Implemented with browser limits | Browser may suspend location when backgrounded or screen-locked. |
| 2D/3D MapLibre | Implemented in source | Actual tiles/styles/DEM depend on accessible, licensed sources and device GPU. |
| Live GPS 3D / flythrough | Implemented in source | Must validate live sensor updates, camera behavior and FPS on target phone. |
| Offline app shell | Implemented in source | Requires one successful online installation/cache cycle. |
| Offline Region Packs | Partial / data-dependent | PMTiles import and manifest download are available; no map/DEM dataset is bundled. Offline readiness depends on complete package metadata, sources, style and license. |
| Full public tile-region downloader | Not provided | Bulk scraping public tile services is deliberately excluded; use self-hosted/licensed datasets. |
| DEM, contours, hillshade offline | Data-dependent | Requires the actual DEM/terrain package. |
| Safety Center / SOS / coordinate conversion | Implemented in source | SMS is user-confirmed; SOS does not dispatch automatically. |
| Safety timer in background | Limited | Browser/WebView process suspension can delay JavaScript timers; it is not an exact alarm or rescue monitoring service. |
| Trip planner / smart packing / weight | Implemented in source | Quantitative estimates are prompts, not guarantees about water or medical needs. |
| Local offline team / QR | Implemented in source | No real-time cross-device live tracking or cloud synchronization backend. |
| Journal / Story Maker / PNG | Implemented in source | Rendering and export quality need device/browser validation. |
| Weather | Cache/provider dependent | Requires network to refresh; stale cache must be displayed with age. |
| Compass / heading | Capability-dependent | Browser/device orientation support and permission differ by OS/device. No barometer/medical sensor plugin is included. |
| Xiaomi HyperOS status detection | Implemented as diagnostics | Reads protocol and permission state when Xiaomi exposes them. |
| Xiaomi HyperOS Focus / Super Island | Best-effort payload added; not device-validated / not Xiaomi-approved | Uses public `miui.focus.param` example structure only when protocol and Focus permission are reported. Exact Template Library approval and K60 Ultra ROM validation remain required. Standard FGS notification is fallback. |
| Camera LED flashlight | Implemented in native source | Camera runtime permission is requested only when the user enables flashlight. Requires physical test on camera hardware. |
| Display cutout / gesture safe areas | Implemented in source | Android WindowInsets + CSS safe-area layout; must be tested in portrait/landscape on K60 Ultra. |
| Cloud account / multi-device sync | Not included | Project is local-first; portable JSON backup is the cross-device path. |

## Device-specific acceptance tests

On Redmi K60 Ultra, record exact HyperOS version and Android API level, then test: display cutout in portrait and landscape; bottom gesture bar; font/display scaling; permission denial/regrant; GPS with display off for 60 minutes; notification Pause/Resume/Stop; app process killed by OEM policy; low battery; Hyper Island permission/protocol; flashlight; and 100k+ point GPX import.

# CHANGELOG – ▲ LE DUONG TREKKING V3

## [3.0.0] – 2026-12-14 (Milestone M5: Final QA & Release Preparation)

### Added & Hardened
- **Release Versioning & ProGuard Hardening**:
  - Chuẩn hóa phiên bản `3.0.0` (`package.json`, `index.html`, `public/sw.js` `VERSION = 'v3.0.0'`, `settingsView.ts`, `android/app/build.gradle` `versionCode 30000` / `versionName "3.0.0"`).
  - Bổ sung quy tắc `android/app/proguard-rules.pro` giữ nguyên các lớp Capacitor `@Plugin` / `@PluginMethod` và `TrackingForegroundService` khi bật `minifyEnabled true`.
- **Full QA & Security Test Suite (`tests/m5SecurityAndRegression.test.ts`, `tests/e2e_chrome_m5_qa.mjs`)**:
  - Kiểm thử XSS escape/sanitize trên GPX/KML/Backup JSON, giới hạn dung lượng tệp (64MB route / 80MB backup), kiểm tra `0` CDN runtime trong `dist/index.html`, xác nhận `allowMixedContent: false` và `webContentsDebuggingEnabled: false`.
  - Đo hiệu năng lạnh Offline Chrome (`coldStartMs`), kiểm tra responsive Desktop (`1440×900`) & Mobile (`390×844` không tràn ngang trên 10 tab), 4 theme ngoài trời (`Light`, `Dark`, `Outdoor High Contrast`, `OLED`), và GPX `150.000` điểm.
- **Release Documentation**:
  - Bổ sung [BUILD_INSTRUCTIONS.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/BUILD_INSTRUCTIONS.md), [DATABASE_MIGRATION_GUIDE.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/DATABASE_MIGRATION_GUIDE.md), [MAP_PACKAGE_GUIDE.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/MAP_PACKAGE_GUIDE.md), [USER_MANUAL.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/USER_MANUAL.md), [PREMIUM_FEATURE_PARITY_MATRIX.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/PREMIUM_FEATURE_PARITY_MATRIX.md), và [M5_FINAL_QA_REPORT.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/M5_FINAL_QA_REPORT.md).

## [3.0.0-m4] – 2026-12-14 (Milestone M4: Planning, Team & Journal)

### Added
- **Multi-day Trip Planner & Smart Packing (`src/planning/smartPacking.ts`, `src/ui/views/tripManagerView.ts`)**:
  - Hỗ trợ lịch trình đa ngày (`daysCount`, `schedule[].day`, `kind`: `general` / `checkpoint` / `rest` / `camping`), điểm tập trung, Leader, liên hệ khẩn cấp, dự toán ngân sách (VNĐ), trạng thái chuyến đi.
  - Công cụ **Smart Packing** tính nước uống, bữa ăn, pin dự phòng, áo mưa, đồ cắm trại theo quãng đường, tổng leo, số ngày, qua đêm, số thành viên và thời tiết (minh bạch công thức, tự chỉnh sửa, ghi rõ không phải tư vấn y tế), áp dụng trực tiếp vào Checklist.
- **Weather Cache & Offline Honesty (`src/weather/weatherCache.ts`)**:
  - Nâng `DB_VERSION = 4` (`v3_m4_planning_weather_journal`) bổ sung store `weatherCache` và `storyTemplates`.
  - Online đọc Open-Meteo và cache local; khi Offline chỉ hiển thị dữ liệu đã cache kèm tuổi dữ liệu (`describeWeatherAge`), cảnh báo dữ liệu cũ (`> 180 phút`) và không tự suy đoán thời tiết hiện tại.
- **Offline Team & QR / Share Sheet (`src/planning/qrSharing.ts`)**:
  - Quản lý thành viên theo vai trò (`Leader`, `Sweeper`, ...), trạng thái và phân công nhiệm vụ (`taskAssignment`).
  - Sinh mã QR offline trên `<canvas>` qua thư viện cục bộ `qrcode` (compact JSON danh sách đoàn & lịch trình) + Share Sheet / Clipboard (`buildTripShareSummaryText`). Không giả lập Live Tracking khi chưa có backend.
- **Journal, Story Maker V3, Analytics & Comparison (`src/journal/analytics.ts`, `src/ui/views/journalView.ts`)**:
  - Tab **6. Nhật ký & Story**: Thống kê Kỷ lục Cá nhân (`computePersonalRecords`), Tìm kiếm Offline (`searchOfflineCatalog` xuyên núi, POI, tuyến, waypoint), So sánh Tuyến & Track song song (Route Comparison).
  - **Story Maker V3**: Tỉ lệ `9:16` / `1:1` / `16:9`, 4 mẫu (`GPS Route Overlay`, `Minimal Statistics`, `Summit Check-in`, `Trail Badge`), xuất PNG nền Alpha trong suốt hoặc ảnh nền thực tế hoặc **Chụp nền trực tiếp từ Bản đồ 2D/3D** (`MapEngine.captureSnapshotDataUrl`), kéo-thả bố cục + hoàn tác, lưu template vào IndexedDB.
  - **Nhật ký Chuyến đi**: Lưu trải nghiệm, sự cố và ảnh đính kèm qua `FileReader` DataURL bảo toàn dữ liệu khi reload.

### Fixed
- Sửa `JournalAndStoryController` dùng đúng trường `finishedAt` trên `CompletedTrack` và `estimatedDurationMin` trên `Trail`.

## [3.0.0-m3] – 2026-12-14 (Milestone M3: Native GPS & Safety)

### Added
- **Unified Tracker Engine (`src/tracker/trackerEngine.ts`, `trackerStats.ts`, `navigationEngine.ts`)**:
  - Kết nối Native Android `TrackingForegroundService` (SQLite WAL `getUnsyncedSamples` replay theo timestamp) & Web Geolocation fallback, lưu từng mẫu GPS thô vào `gpsRawSamples` trước khi qua Kalman 2D V2.6.3 (`Q = 0.36 × dt`, neo `max(4m, 0.7 × accuracy)`).
  - Auto-Pause / Auto-Resume (`< 0.6 km/h` sau 20s nghỉ, tự tiếp tục khi `>= 1.2 km/h`), Quick Waypoint, Splits mỗi km, VAM, Ascent/Descent làm mịn, Avg/Max Grade, ETA địa hình (gắn nhãn ước tính).
  - Off-route Alert có bù sai số GPS, debounce 3 mẫu liên tiếp, hysteresis `0.8x`, cooldown 15s và nút tắt âm.
  - **Backtrack 2 chế độ**: (1) *Retrace My Track* theo vết đã ghi, (2) *Hướng chim bay tới Waypoint* kèm cảnh báo không phải đường mòn an toàn.
  - Hoàn tất hành trình nguyên tử (`completeTrackAtomically`) ở `DB_VERSION = 3` (`v3_m3_native_gps_and_safety`).
- **Safety Center (`src/safety/safetyTools.ts`, `readinessCheck.ts`, `batteryGuide.ts`, `safetyView.ts`)**:
  - SOS hiển thị tuổi dữ liệu tọa độ & phân biệt tọa độ hiện tại vs vị trí lần cuối, chuẩn bị SMS `sms:<phone>?body=...` xác nhận tay, gọi nhanh `112`/`115`/`114`/BQL, Còi SOS 3000Hz, Strobe, Đèn pin.
  - Safety Timer đếm ngược cảnh báo + rung + Notification + mở sẵn SMS khi hết giờ.
  - Thẻ Y tế Khẩn cấp, Nhật ký sự cố, Cẩm nang S.T.O.P / R.I.C.E, **Trip Readiness Check** (`READY` / `NEEDS ATTENTION` / `NOT READY`), và **Hướng dẫn Tối ưu Pin** cho Xiaomi, Redmi, POCO, OPPO, Realme, Vivo, Samsung, Huawei.
- **Outdoor Toolkit (`src/safety/coordConverter.ts`, `sunCalculator.ts`, `toolsView.ts`)**:
  - Chuyển đổi tọa độ offline **DD ↔ DMS ↔ UTM (WGS84) ↔ Plus Code**.
  - Tính offline NOAA **Mặt trời mọc, Mặt trời lặn, Giờ vàng, Ánh sáng còn lại, Giờ quay đầu khuyến nghị**.
  - La bàn phần cứng, Cao độ GPS / Áp kế (trung thực không mô phỏng cảm biến không có), GPS Accuracy Monitor.

### Fixed
- Sửa `parseDmsInput` hỗ trợ ký tự `"` trước hướng `N/S/E/W`.
- Sửa `OffRouteDetector.lastAlarmAtMs` khởi tạo `-Infinity` để lần cảnh báo đầu tiên luôn kích hoạt đúng dù timestamp nhỏ.
- Sửa `buildRetraceBacktrack` chọn điểm tiếp theo quay lại (`> 10m`) thay vì điểm hiện tại.

## [3.0.0-m2] – 2026-12-14 (Milestone M2: Offline Map & 3D)

### Added
- **Unified MapLibre GL JS 2D & 3D Engine (`src/map/mapEngine.ts`)**:
  - Hợp nhất 2D và 3D terrain (`setTerrain` Terrarium/Mapbox, phóng đại `0.8x–2.0x`), hỗ trợ xoay/nghiêng, `Follow Me`, `Follow Direction`, `Heading Up`, `North Up`, `Free Camera`, `Look Ahead`, `Recenter` với damping mượt.
  - **Live GPS Marker tách biệt hoàn toàn** khỏi Planned GPX Route và Flythrough Camera (hiển thị vòng sai số + điểm GPS thật, không dùng marker mô phỏng).
  - **16 lớp bản đồ (`src/map/mapLayers.ts`)**: Topographic, Street, Satellite, Satellite+Terrain, Contour, GPU Hillshade, Slope, Aspect, DEM 3D, GPX Route, Recorded Track, Live GPS, Waypoints, POI, Danger Zones, Custom GeoJSON Layers — kèm bật/tắt, opacity, legend, attribution, nguồn và trạng thái `Offline OK` / `Online-only`.
- **Region Pack Manager (`src/map/regionPackManager.ts`, `regionPackModal.ts`) & DB Migration v2**:
  - Nâng `LeDuongTrekkingV3DB` lên `v2` (`regionPacks`, `regionPackBlobs`, `customMapLayers`).
  - Nạp tệp `.pmtiles` cục bộ hoặc tải từ static host (Cloudflare R2 / Netlify) hỗ trợ HTTP `Range` pause/resume, kiểm tra toàn vẹn & **SHA-256** (`crypto.subtle.digest`), lưu trên OPFS / IndexedDB, ước tính dung lượng theo hành lang GPX / bbox.
- **Flythrough 3D thiết kế lại hoàn toàn (`src/map/flythroughEngine.ts`)**:
  - Tính tốc độ theo chiều dài tuyến thực (m), hỗ trợ `0.25x`–`8x` + tùy chỉnh, scrubber, seek `-10%/+10%`, chọn segment, 5 chế độ camera (`Trail Following`, `Aerial Overview`, `Top Down`, `Summit Orbit`, `Low Altitude`).
  - Hỗ trợ GPX đa segment (nhảy qua khoảng trống không nối đường giả), `0` lần `setData()` trong khi bay, HUD cập nhật ≤ 5–10Hz.
- **Terrain Tools (`src/map/terrainMath.ts`)**: Chạm bản đồ đọc tọa độ, độ cao DEM local (tách biệt với độ cao GPS), độ dốc (% / °), hướng sườn (Horn 3×3), đo khoảng cách & chênh cao tích lũy, đánh dấu điểm nguy hiểm.
- **Fullscreen 2D/3D HUD & Performance Controller (`src/map/performanceController.ts`)**:
  - 4 chế độ chất lượng (`Smooth`, `Balanced`, `High`, `Adaptive Auto`), giới hạn `pixelRatio ≤ 1.5`, tắt antialias ở `Smooth`/`Balanced`, cảnh báo pin `< 20%`, xử lý `webglcontextlost`, giải phóng GPU khi rời tab Bản đồ.
  - Code-split `maplibre-gl` và bundled worker (`?worker&url`) thành chunk riêng, giữ bundle khởi động `index` ở `108.99 kB` (`33.38 kB` gzip).

### Fixed
- Sửa aspect calculation trong Horn 3×3 (`atan2(-dzdx, dzdy)`) cho hướng sườn xuống chính xác (`0°=N, 90°=E, 180°=S, 270°=W`).
- Sửa `saveRegionPack` keyPath `id` trong IndexedDB.
- Bỏ qua sự kiện `webglcontextlost` bất đồng bộ từ canvas cũ khi đang chủ động `destroy()` hoặc chuyển quality mode.

## [3.0.0-m1] – 2026-12-14 (Milestone M1: Core Architecture & Multi-Trail)

### Added
- **Kiến trúc mô-đun Vite + TypeScript strict + Tailwind CSS v4 build local**: Loại bỏ hoàn toàn monolith `index.html` và 10 URL CDN ngoài; cold start offline 0 request ra ngoài.
- **Capacitor 9.2.0 Android & Kotlin Plugins**:
  - `NativeTrackingPlugin.kt`, `TrackingForegroundService.kt`, `GpsRawSampleStore.kt` (SQLite WAL background persistence).
  - `NativeFileIntentPlugin.kt` + `AndroidManifest.xml` intent filters (`ACTION_VIEW` & `ACTION_SEND`) mở trực tiếp `.gpx`, `.kml`, `.kmz`, `.geojson`, `.json` từ Zalo, Google Drive, Files, File Manager và Share Sheet.
- **Database có phiên bản (`LeDuongTrekkingV3DB` v1)** & bảng `schema_migrations`, `mountains`, `trails`, `trips`, `completedTracks`, `gpsRawSamples`, `journalEntries`, `settings`, `backups`.
- **Multi-Mountain Trail Hub (`src/ui/views/trailHubView.ts`)**: Tạo, sửa, xóa nhiều khu vực núi và tuyến đường; tách dữ liệu Núi Bà Đen ra gói dữ liệu ngoài (`public/data/baden_pack.json` + `public/data/baden_cot_dien.gpx`).
- **Geo Parsers (`src/geo/parsers.ts`)**: Nhập/xuất GPX, KML, KMZ (`fflate`), GeoJSON hỗ trợ tới **150.000 điểm** và giữ nguyên ranh giới segment.
- **Migration & Backup V2.6.3 (`src/storage/backupV263.ts`, `v263IdbMigrator.ts`)**: Import JSON backup V2.6.3 & V3 với snapshot rollback tự động trước khi ghi đè; hỗ trợ chuyển dữ liệu PWA cùng origin từ `TrekkingCompanionDB`.
- **4 chế độ giao diện ngoài trời (`src/styles/app.css`, `settingsView.ts`)**: Light, Dark, Outdoor High Contrast, OLED Battery Saver.

### Fixed (từ M0 Audit)
- Sửa `manifest.webmanifest` sang tên chính thức `▲ LE DUONG TREKKING`.
- Sửa `sw.js` bỏ cache CDN ngoài và xóa mâu thuẫn `TILE_HOST` OpenTopoMap.
- Sửa `UnifiedKalmanTracker` không tách segment giả khi trùng `timestamp` (`dt <= 0`) và không rò rỉ `nativeSpeed` khi đứng yên.
- Sửa `decimateChartValues` bắt buộc decimate mảng độ cao lớn (150.000 điểm) cho biểu đồ Canvas.

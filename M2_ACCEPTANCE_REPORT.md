# BÁO CÁO NGHIỆM THU MILESTONE M2 – ▲ LE DUONG TREKKING V3

**Ngày báo cáo:** 2026-12-14  
**Phạm vi:** M2 – Offline Map & 3D

## 1. Kết quả kiểm thử & benchmark thực tế

| Hạng mục kiểm thử | Kết quả | Bằng chứng / Ghi chú |
|---|---|---|
| TypeScript Strict (`tsc --noEmit`) & Vite Build | **PASS** | `index` 108.99 kB (33.38 kB gzip), `mapView` chunk 1,160.65 kB (321.64 kB gzip), `maplibre-gl-worker` 524.26 kB, built in 679ms, 0 CDN |
| Unit & Integration Tests (`npm test` – Vitest) | **PASS** | 4 files, **12/12 tests pass** (gồm Terrarium/Mapbox decode, Horn 3×3 slope/aspect, terrain measure, corridor bbox/size estimator, multi-segment flythrough 5 camera modes, PerformanceController Adaptive Auto, SHA-256, 16-layer offline status) |
| Offline 3D & Region Pack E2E (`npm run test:m2` – Airplane Mode) | **PASS** | Chặn 100% mạng ngoài + giả lập `navigator.onLine = false`: `externalRequests = 0`, `runtimeErrors = 0`; nạp PMTiles Raster & DEM, verify SHA-256 `true`, đọc local DEM `0m`, `terrainEnabled = true`, `exaggeration = 1.6` |
| 3D Flythrough Benchmark (`m2_chrome_offline_bench.json`) | **PASS** | **68.2 FPS**, `avg = 14.66ms`, `p95 = 15.1ms`, `setDataCountDuringFly = 0`, `hudUpdateCountDuringFly = 13` (~5 Hz), `contextLostCount = 0`, JS Heap `16.51 → 31.2 MB` |
| Capacitor Android Sync (`npx cap sync android`) | **PASS** | Đồng bộ `dist/` vào `android/app/src/main/assets/public` (70ms) |
| Benchmark 3D & Test thực địa trên điện thoại Android thật | **NOT TESTED** | Số đo 68.2 FPS / p95 15.1ms ở trên là trên **Windows Desktop Headless Chrome (NVIDIA RTX 3050 Ti, DPR=1)**; cần đo lại trên máy Android tầm trung/cao cấp thật khi có thiết bị thử nghiệm |
| Biên dịch APK (`assembleDebug`) | **NOT TESTED** | Máy Windows hiện tại chưa cài JDK / Android SDK / Gradle |

## 2. Lưu ý nguồn dữ liệu bản đồ offline
- Các lớp online-only (`Satellite`, `OpenTopoMap` / `OSM` khi chưa có Region Pack) được gắn nhãn **Online-only** rõ ràng trong ngăn Lớp bản đồ, không gây nhầm lẫn với dữ liệu đã tải offline.
- Tệp `baden_poc_grid.pmtiles` và `baden_poc_dem.pmtiles` dùng trong `test:m2` là container định dạng kiểm thử từ M0; bản đồ thực tế cho các khu vực trekking sẽ do chủ dự án nạp qua **Region Pack Manager** (tự build từ OpenStreetMap / Copernicus DEM / nguồn hợp lệ host trên Cloudflare R2 hoặc Netlify).

## 3. Nội dung cần chủ dự án xác nhận trước khi sang M3
1. Nghiệm thu M2 (Unified MapLibre 2D/3D, 16 lớp bản đồ, Region Pack Manager PMTiles + SHA-256 + Range resume, Flythrough 3D đa segment, Terrain Tools, Fullscreen HUD, Performance Controller).
2. Cho phép tiến hành **M3 – Native GPS & Safety** (gắn Foreground Service GPS thật vào UI Tracker + replay Kalman thống nhất, Auto Pause, Splits/ETA/Backtrack/Off-route Alert có debounce+hysteresis, Safety Timer, SOS + chuẩn bị SMS, Coordinate Converter DD/DMS/UTM/PlusCode, Compass, Sun/Turnaround Calculator, Battery Saver, Trip Readiness Check, Hướng dẫn tối ưu pin theo hãng Xiaomi/OPPO/Samsung/...).

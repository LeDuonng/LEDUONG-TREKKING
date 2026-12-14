# ▲ LE DUONG TREKKING v3.0.0

**Explore More. Go Further. Come Back Safely.**

Nền tảng điều hướng ngoài trời **Offline-First** (Android Native qua Capacitor 9 + Kotlin Foreground Service + PWA), tự phát triển, không thuê bao, không quảng cáo, không telemetry ẩn.

---

## Kiến trúc & Module chính
- `src/core/`: `types.ts`, `sanitize.ts` (escape HTML/XML, kiểm soát XSS), `appStore.ts`
- `src/geo/`: `geoMath.ts` (Kalman 2D V2.6.3 `Q = 0.36 × dt`, decimation), `parsers.ts` (GPX, KML, KMZ, GeoJSON tới `150.000` điểm + route edit/export)
- `src/map/`: `mapEngine.ts` (MapLibre GL JS 2D/3D hợp nhất), `flythroughEngine.ts` (đa segment, nội suy cung thực), `regionPackManager.ts` (PMTiles + SHA-256 + OPFS/IDB), `terrainMath.ts` (Terrarium/Mapbox DEM, Horn 3×3), `performanceController.ts`, `mapLayers.ts` (16 lớp)
- `src/tracker/`: `trackerEngine.ts` (replay native SQLite + Web fallback), `trackerStats.ts` (Splits km, VAM, ETA), `navigationEngine.ts` (Off-route debounce/hysteresis, 2 chế độ Backtrack)
- `src/safety/`: `safetyTools.ts`, `coordConverter.ts` (DD/DMS/UTM/Plus Code), `sunCalculator.ts` (NOAA offline), `readinessCheck.ts`, `batteryGuide.ts`
- `src/planning/`, `src/weather/`, `src/journal/`: `smartPacking.ts`, `qrSharing.ts`, `weatherCache.ts`, `analytics.ts`
- `src/storage/`: `migrations.ts` (`DB_VERSION = 4`), `database.ts`, `backupV263.ts`, `v263IdbMigrator.ts`
- `src/native/`: `androidIntentBridge.ts`, `nativeTrackingBridge.ts`
- `android/app/src/main/java/com/leduong/trekking/`: `MainActivity.java`, `gps/TrackingForegroundService.kt`, `gps/GpsRawSampleStore.kt`, `gps/NativeTrackingPlugin.kt`, `files/NativeFileIntentPlugin.kt`

## Lệnh build & kiểm thử
```bash
npm install
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run test:m2
npm run test:m3
npm run test:m4
npm run test:m5
npx cap sync android
```

Xem thêm:
- [BUILD_INSTRUCTIONS.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/BUILD_INSTRUCTIONS.md)
- [DATABASE_MIGRATION_GUIDE.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/DATABASE_MIGRATION_GUIDE.md)
- [MAP_PACKAGE_GUIDE.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/MAP_PACKAGE_GUIDE.md)
- [USER_MANUAL.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/USER_MANUAL.md)
- [PREMIUM_FEATURE_PARITY_MATRIX.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/PREMIUM_FEATURE_PARITY_MATRIX.md)
- [CHANGELOG.md](file:///d:/PROJECT/LEDUONG%20TREKKING/v3/CHANGELOG.md)

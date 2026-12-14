# DATABASE & MIGRATION GUIDE – ▲ LE DUONG TREKKING v3.0.0

## 1. Lược đồ lưu trữ Offline

Ứng dụng tách biệt rõ lớp dữ liệu nghiệp vụ (IndexedDB + Native SQLite WAL) khỏi dữ liệu bản đồ dung lượng lớn (OPFS / Capacitor Filesystem / IndexedDB Blob):

### IndexedDB `LeDuongTrekkingV3DB` (`src/storage/migrations.ts`, `DB_VERSION = 4`)
| Store | Key / Indexes | Milestone thêm | Mục đích |
|---|---|---|---|
| `settings` | `key` | M1 (v1) | Cấu hình theme, ngưỡng lệch tuyến, ngôn ngữ, GPS mode |
| `mountains` | `id`, idx `name`, `province` | M1 (v1) | Danh mục núi & POI |
| `trails` | `id`, idx `mountainId`, `name` | M1 (v1) | Tuyến đường GPX/KML/GeoJSON đa segment & waypoint |
| `trips` | `id`, idx `mountainId`, `date` | M1 (v1) | Chuyến đi đa ngày, lịch trình, checklist, thành viên nhóm |
| `completedTracks` | `id`, idx `tripId`, `finishedAt` | M1 (v1) | Hành trình đã ghi hoàn tất (atomic) |
| `journalEntries` | `id`, idx `tripId`, `createdAt` | M1 (v1) | Nhật ký thực địa & ảnh DataURL |
| `migrations` | `id` | M1 (v1) | Lịch sử các lần migrate thành công |
| `regionPacks` | `id` | M2 (v2) | Metadata & SHA-256 của từng gói bản đồ offline |
| `regionPackBlobs` | `id` | M2 (v2) | Fallback blob `.pmtiles` khi trình duyệt không hỗ trợ OPFS |
| `customMapLayers` | `id` | M2 (v2) | Lớp GeoJSON tùy chỉnh do người dùng nạp |
| `gpsRawSamples` | `id` (auto), idx `sessionId`, `timestampMs` | M3 (v3) | Lưu bền vững raw GPS sample trước khi Kalman/replay |
| `activeSession` | `id` | M3 (v3) | Snapshot khôi phục phiên ghi hành trình & Safety Timer |
| `emergencyProfile` | `id` | M3 (v3) | Thẻ y tế & liên hệ khẩn cấp cá nhân |
| `incidents` | `id`, idx `createdAt` | M3 (v3) | Nhật ký sự cố thực địa |
| `weatherCache` | `key` | M4 (v4) | Cache thời tiết kèm `fetchedAt` để tính tuổi dữ liệu offline |
| `storyTemplates` | `id` | M4 (v4) | Bố cục mẫu Story Maker người dùng đã lưu |

### Native Android SQLite (`GpsRawSampleStore.kt`)
- Dùng chế độ WAL (`ENABLE_WRITE_AHEAD_LOGGING`), lưu raw GPS sample ngay trong `TrackingForegroundService.kt` trước khi đồng bộ sang WebView (`getUnsyncedSamples` -> `markSamplesSynced`) để chống mất dữ liệu khi WebView bị kill.

---

## 2. Chuyển dữ liệu từ V2.6.3 sang V3

1. **Qua JSON Backup (Khuyến nghị trên cả Web và APK)**:
   - Tại V2.6.3 cũ, xuất file `.json` sao lưu.
   - Mở V3 → Tab **9. Dữ liệu & Backup** → **Nhập Backup JSON (V3 / V2.6.3)**.
   - `parseBackupJson` (`src/storage/backupV263.ts`) tự động nhận diện định dạng V2.6.3, gán sang núi/tuyến chuẩn hóa V3, sanitize chuỗi & tọa độ, thực thi ghi atomic (`applyBackupAtomically`) không xóa dữ liệu gốc nếu file lỗi.
2. **Qua trình duyệt cùng Origin (`v263IdbMigrator.ts`)**:
   - Nếu chạy PWA V3 trên cùng domain/origin với V2.6.3, có thể kiểm tra và import trực tiếp từ database cũ mà không ghi đè dữ liệu gốc.

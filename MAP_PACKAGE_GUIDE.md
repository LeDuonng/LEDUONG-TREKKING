# MAP PACKAGE & OFFLINE TILES GUIDE – ▲ LE DUONG TREKKING v3.0.0

## 1. Kiến trúc bản đồ Offline
- **Engine**: MapLibre GL JS (WebGL) code-split kèm worker đóng gói cục bộ (`maplibre-gl-worker`), dùng chung một engine cho cả 2D và 3D terrain để tránh trùng lặp dữ liệu & tăng độ ổn định.
- **Định dạng offline chính**: **PMTiles** (`.pmtiles`) — đọc trực tiếp qua custom `pmtiles://` protocol cục bộ từ **OPFS** (Origin Private File System) hoặc IndexedDB (`regionPackBlobs`), không cần tile server trung gian.
- **Độ cao 3D & DEM**: Hỗ trợ raster DEM local định dạng `terrarium` hoặc `mapbox` qua `demPmtiles` trong Region Pack (`setTerrain`, `exaggeration` `0.8x–2.0x`), kèm tính toán tại chỗ (chạm bản đồ đọc cao độ DEM tách biệt GPS, độ dốc %/°, hướng sườn Horn 3×3).

---

## 2. Nguồn dữ liệu & Tuân thủ bản quyền
1. **Không** bulk-download hàng loạt tile từ OpenStreetMap standard tile server, OpenTopoMap hoặc Esri để đóng gói offline trái điều khoản. Các lớp online trong app (`opentopomap`, `openstreetmap`, `esri`) được gắn nhãn rõ **`Online-only`**.
2. **Nguồn khuyến nghị để tự build Region Pack (Static Host như Cloudflare R2 / Netlify)**:
   - **Vector Tiles**: OpenStreetMap extracts (`Geofabrik`) xử lý qua **Planetiler** hoặc **Protomaps (`pmtiles`)** (© OpenStreetMap contributors – ODbL 1.0).
   - **Raster DEM (Terrarium / Mapbox RGB)**: **Copernicus DEM GLO-30** hoặc **SRTM** đóng gói thành `.pmtiles` kèm attribution & ngày dữ liệu.

---

## 3. Cấu trúc `pack_manifest.json` cho Hosting tĩnh (R2 / Netlify / Local)
Hosting tĩnh phải bật `Accept-Ranges: bytes` và CORS `GET, HEAD` (với `Range`, `Content-Range`, `Content-Length`) để tính năng **Pause / Resume** hoạt động chuẩn:
```json
{
  "id": "vn-tayninh-baden-v1",
  "name": "Núi Bà Đen – Tây Ninh",
  "version": "1.0.0",
  "bbox": [106.13, 11.34, 106.21, 11.41],
  "minZoom": 10,
  "maxZoom": 16,
  "source": "OpenStreetMap / Copernicus DEM",
  "license": "ODbL 1.0 / Copernicus",
  "dataDate": "2026-12-01",
  "files": {
    "vectorPmtilesUrl": "https://your-r2-host/baden_vector.pmtiles",
    "vectorSha256": "<sha256-hex>",
    "vectorBytes": 12500000,
    "demPmtilesUrl": "https://your-r2-host/baden_dem_terrarium.pmtiles",
    "demSha256": "<sha256-hex>",
    "demBytes": 8400000,
    "demEncoding": "terrarium"
  }
}
```
Khi tải hoặc nạp file `.pmtiles` trực tiếp từ bộ nhớ máy, `RegionPackManager` tự tính và đối chiếu **SHA-256** (`crypto.subtle.digest`) và quản lý dung lượng từng khu vực.

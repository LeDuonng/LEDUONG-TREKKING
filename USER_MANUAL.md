# HƯỚNG DẪN SỬ DỤNG – ▲ LE DUONG TREKKING v3.0.0

## 1. Tổng quan 10 phân hệ chính
1. **Tổng quan (Dashboard)**: Tóm tắt chuyến đi đang hoạt động, tuyến đường đang chọn, lối tắt kiểm tra trước chuyến đi.
2. **Bản đồ 2D/3D (Map)**:
   - Chuyển đổi **2D / 3D**, chỉnh phóng đại địa hình `0.8x–2.0x`, quản lý 16 lớp bản đồ (Topographic, Street, Satellite, Contour, Hillshade, Slope, Aspect, DEM 3D, GPX, Recorded Track, Live GPS, Waypoints, POI, Danger Zones, Custom Layers).
   - **Follow Me / Heading Up / North Up / Look Ahead / Free Camera**, chế độ **Fullscreen HUD**, chạm địa hình đọc tọa độ/cao độ DEM/độ dốc và đo khoảng cách tích lũy.
   - **Region Pack Manager**: Nạp tệp `.pmtiles` từ máy hoặc tải từ manifest tĩnh hỗ trợ Tạm dừng/Tiếp tục & kiểm tra SHA-256.
   - **Flythrough 3D**: Phát lại đa segment theo chiều dài thực (`0.25x–8x`), scrubber, chọn 5 góc camera (`Trail Following`, `Aerial Overview`, `Top Down`, `Summit Orbit`, `Low Altitude`).
3. **Máy đo GPS (Tracker)**: Ghi GPS qua Foreground Service (Android APK) hoặc Web fallback, bộ lọc Kalman 2D V2.6.3, Auto-Pause/Resume, **Quick Waypoint**, Splits theo km, VAM, ETA ước tính, **Cảnh báo lệch tuyến**, **Backtrack** (*Đi ngược track đã ghi* hoặc *Hướng chim bay tới Waypoint*).
4. **Trail Hub**: Quản lý nhiều ngọn núi và nhiều tuyến (`Mountain → Trail → Waypoint`), nhập/xuất GPX/KML/KMZ/GeoJSON (hỗ trợ mở trực tiếp từ Zalo/Google Drive/Files trên Android), cắt/đảo chiều/chọn segment/xóa điểm lỗi.
5. **Chuyến đi (Trip Planner)**: Lịch trình đa ngày (`N1..Nn`), **Smart Packing**, **Thời tiết Online/Offline** (hiển thị tuổi cache), Quản lý nhóm (`Leader`/`Sweeper`/nhiệm vụ) & **Chia sẻ QR offline / Share Sheet**.
6. **Nhật ký & Story**: Thống kê Kỷ lục cá nhân, Tìm kiếm Offline, So sánh Tuyến/Track, **Story Maker V3** (`9:16` / `1:1` / `16:9`, PNG Alpha, ảnh nền hoặc ảnh chụp từ Bản đồ 2D/3D) và Nhật ký kèm ảnh.
7. **An toàn & SOS**: Gửi/mở sẵn **SMS khẩn cấp** kèm tọa độ hiện tại hoặc tọa độ cuối cùng + tuổi dữ liệu (luôn yêu cầu người dùng bấm gửi), gọi nhanh `112`/`115`/`114`, **Safety Timer**, Còi SOS 3000Hz / Strobe, **Thẻ Y tế**, **Nhật ký sự cố**, **Trip Readiness Check**, và **Hướng dẫn Tối ưu Pin** (Xiaomi, Redmi, POCO, OPPO, Realme, Vivo, Samsung, Huawei).
8. **Outdoor Tools**: La bàn, Cao độ GPS/Áp kế (trung thực không mô phỏng cảm biến không có), Bộ chuyển đổi **DD ↔ DMS ↔ UTM ↔ Plus Code**, **Mặt trời mọc/lặn & Giờ quay đầu (NOAA offline)**.
9. **Dữ liệu & Backup**: Xuất/nhập toàn bộ dữ liệu V3 JSON và tương thích ngược Backup JSON từ V2.6.3.
10. **Cài đặt**: 4 chế độ hiển thị (**Light**, **Dark**, **Outdoor High Contrast**, **OLED Battery Saver**) và ngưỡng cảnh báo lệch tuyến mặc định.

---

## 2. Lưu ý quan trọng khi đi rừng / leo núi thực địa
- Trước khi vào vùng mất sóng:
  1. Mở **An toàn & SOS → Trip Readiness Check** đảm bảo trạng thái `READY` (đã cấp quyền Vị trí nền + Thông báo, tắt tối ưu pin cho ứng dụng).
  2. Tải sẵn **Region Pack `.pmtiles`** và nhập **GPX tuyến dự kiến** vào Trail Hub.
  3. Bấm cập nhật **Thời tiết** khi còn mạng để lưu bản cache tham khảo.
- Khi pin dưới `20%`, hệ thống khuyến nghị chuyển chế độ bản đồ về **Smooth** hoặc tạm tắt **3D** để ưu tiên duy trì ghi GPS và liên lạc khẩn cấp.
- Nếu GPS mất sóng trên 30 giây, Tracker tự động tách **Segment mới** khi có tín hiệu lại và không tự nối đường chim bay giả làm sai lệch quãng đường.

# ▲ LE DUONG TREKKING V3.1.1 – BÁO CÁO RÀ SOÁT SOURCE & HƯỚNG BUILD

Ngày rà soát: 14/12/2026  
Phạm vi: Web/PWA + Android Capacitor + native GPS/permission/display integration.

## 1. Kết luận

Đã hợp nhất source Web và Android thành một project Capacitor có thể đưa vào môi trường build phù hợp. Source đã được chỉnh sửa về GPS nền, lưu mẫu GPS native, quyền runtime, file intent, đèn pin, xử lý vùng an toàn màn hình và chẩn đoán Xiaomi HyperOS.

**Đây là gói source sẵn sàng đưa vào build, không phải APK đã build.** Môi trường hiện tại không có Android SDK Platform/Build Tools và không cài được dependencies từ npm registry; do đó không được đánh dấu `npm run build`, Vitest hoặc Gradle APK build là PASS.

## 2. Các hạng mục đã sửa

### GPS và độ tin cậy dữ liệu
- Ghi mẫu GPS bằng Android Foreground Service khi người dùng chủ động bắt đầu tracking từ app đang hiển thị.
- Lưu mẫu raw vào SQLite native trước khi phát sự kiện về WebView.
- Sửa logic duyệt batch GPS để cập nhật timestamp theo từng sample; tránh loại nhầm các mẫu tiếp theo trong cùng một batch.
- Có cơ chế đồng bộ/replay mẫu chưa chuyển vào IndexedDB, deduplicate theo session/timestamp.
- Chỉ báo bắt đầu thành công sau khi service đã promote foreground.
- Khôi phục session đã lưu khi service bị hệ điều hành thu hồi; không giả vờ rằng GPS vẫn tiếp tục khi service không chạy.
- Khi mất quyền vị trí hoặc tắt Location, session được tạm dừng và thông báo lỗi.
- Notification hỗ trợ Pause/Resume/Stop.
- Không đảm bảo sống sót sau Force Stop, thu hồi quyền hoặc mọi chế độ tiết kiệm pin của OEM.

### Màn hình tai thỏ / punch-hole / Dynamic Island
- Android dùng edge-to-edge và `WindowInsetsCompat` gồm system bars + display cutout.
- Insets được áp dụng một lần ở native content root; CSS không cộng thêm safe inset lần hai trong Android WebView.
- PWA trên browser vẫn dùng `env(safe-area-inset-*)`.
- Có bố cục responsive cho màn hình nhỏ, landscape và navigation gesture area.
- Không vẽ một Dynamic Island giả bên trong trang Web; Hyper Island là giao diện do hệ điều hành Xiaomi quản lý.

### Xiaomi HyperOS / Hyper Island
- Nhận diện Xiaomi/Redmi/POCO, đọc `notification_focus_protocol` và hỏi quyền Focus Notification qua ContentProvider của Xiaomi.
- Nếu protocol OS2/OS3 và quyền được báo là có, app thử thêm payload `miui.focus.param`; OS3 có cấu trúc `param_island` tham khảo.
- Notification Foreground Service Android tiêu chuẩn luôn là fallback.
- Đây là best-effort, chưa có template/app approval riêng và chưa được test trên ROM K60 Ultra của người dùng. Không cam kết Hyper Island sẽ xuất hiện chỉ từ payload.

### Quyền và riêng tư
Manifest hiện yêu cầu:
- INTERNET.
- ACCESS_COARSE_LOCATION và ACCESS_FINE_LOCATION.
- FOREGROUND_SERVICE và FOREGROUND_SERVICE_LOCATION.
- POST_NOTIFICATIONS.
- CAMERA (chỉ khi người dùng bấm bật đèn pin).
- VIBRATE.

Không yêu cầu:
- ACCESS_BACKGROUND_LOCATION.
- MANAGE_EXTERNAL_STORAGE / READ_MEDIA / READ_EXTERNAL_STORAGE.
- CALL_PHONE / SEND_SMS / đọc SMS.
- RECORD_AUDIO / danh bạ / phone state.

File GPX/KML/KMZ/GeoJSON được nhận qua Android content URI/share intent; không xin quyền đọc toàn bộ bộ nhớ. SOS mở ứng dụng gọi điện hoặc trình soạn SMS hệ thống để người dùng tự xác nhận. Đèn pin dùng CameraManager; không mở preview camera.

### Công cụ trekking
- Mountain/Trail/Trip/Track/Journal local data model.
- Import/export GPX/KML/KMZ/GeoJSON.
- GPS filter và metrics theo segment.
- 2D/3D map, live GPS overlay, multi-segment flythrough.
- PMTiles package import/validation và DEM format handling.
- Safety Center, SOS xác nhận, tọa độ DD/DMS/UTM/Plus Code và daylight calculations.
- Checklist/weight, team QR/JSON offline, Journal/Story PNG, weather cache.

## 3. Giới hạn chức năng cần hiểu trước khi phát hành

| Tính năng | Trạng thái thực tế |
|---|---|
| GPS Android khi màn hình khóa | Đã có native FGS; cần test máy thật 60 phút |
| GPS Web/PWA ở nền | Bị giới hạn bởi browser/OS; không cam kết chạy liên tục |
| 2D/3D Map | Có source; phụ thuộc tile/style/DEM hợp lệ và GPU |
| Offline map | Có cơ chế import package; không kèm dữ liệu bản đồ toàn Việt Nam |
| Offline 3D | Chỉ sẵn sàng nếu package có đủ vector tiles/style/DEM phù hợp |
| Hyper Island | Best-effort payload; chưa xác nhận trên K60 Ultra |
| Live team/cloud sync | Chưa có backend real-time; Team QR/JSON là offline/manual |
| Weather | Phụ thuộc provider và cache; cần ghi rõ thời điểm cập nhật |
| Compass/heading | Phụ thuộc hardware/browser permission; không có barometer plugin |
| Android Auto Backup | Tắt; người dùng cần dùng backup/export trong app |

## 4. Kiểm tra tĩnh đã thực hiện

- 56 file TypeScript được transpile kiểm tra cú pháp: 0 syntax error.
- 14 file XML được parse: hợp lệ.
- 5 file JSON/manifest được parse: hợp lệ.
- Shell scripts và Gradle wrapper qua `bash -n`.
- GitHub Actions YAML parse được.
- Kotlin parser không báo lỗi cú pháp; đây không phải full compile vì thiếu AndroidX/Capacitor/Google Play Services classpath.
- Đã rà soát permission manifest và đường dẫn FileProvider.

## 5. Những kiểm tra chưa thể thực hiện ở môi trường hiện tại

- `npm install`, `npm run typecheck`, `npm test`, `npm run build` chưa chạy thành công do workspace dùng Node 22/npm 10 trong khi project Capacitor 9 yêu cầu Node 24+/npm 12+, và npm registry timeout.
- Gradle build/APK chưa chạy do thiếu Android SDK Platform 37 và Build Tools.
- Chưa kiểm thử trên thiết bị thật: Redmi K60 Ultra, HyperOS Focus permission/island, GPS khi khóa màn hình, torch, cutout, gesture navigation.
- Chưa thể xác nhận APK cuối cùng hoặc signed release.

## 6. Cách tạo APK

Trên Windows 10/11 cài:
- Node.js 24+.
- npm 12+.
- JDK 21.
- Android Studio tương thích Capacitor 9.
- Android SDK Platform 37, Build Tools và Platform Tools.

Sau đó mở PowerShell tại thư mục source và chạy:

```bat
scripts\build-android.bat
```

APK debug mong đợi:

```text
release\LE_DUONG_TREKKING_3.1.1-debug.apk
```

Hoặc push source lên GitHub `main`, chạy workflow **Android APK build** trong Actions. Để tạo GitHub pre-release có đính kèm APK, tag phải là `v3.1.1` và phải khớp `package.json`:

```bash
git tag v3.1.1
git push origin v3.1.1
```

Nếu workflow thành công, Release sẽ có asset APK riêng. Hai mục Source code ZIP/TAR.GZ do GitHub tự tạo không phải APK.

## 7. Kiểm thử bắt buộc trên Redmi K60 Ultra

1. Ghi lại chính xác HyperOS version và Android API level.
2. Kiểm tra permission vị trí, thông báo, đèn pin; từ chối và cấp lại từng quyền.
3. Test portrait, landscape, cutout, status bar, gesture navigation và 3-button navigation.
4. Bắt đầu GPS từ app đang mở, khóa màn hình 20–60 phút, so sánh raw SQLite và GPX xuất ra.
5. Thử Pause/Resume/Stop từ thông báo.
6. Kiểm tra trường hợp vuốt Recents, process killed và Force Stop (Force Stop phải được coi là dừng bởi hệ điều hành).
7. Kiểm tra Focus Notification permission/protocol và xác nhận Hyper Island có xuất hiện hay không; nếu không, giữ notification chuẩn làm phương án sử dụng.
8. Import GPX/KMZ từ Zalo, Drive và Files.
9. Cài gói bản đồ có license phù hợp, bật airplane mode và test 2D/3D.
10. Backup dữ liệu V2.6.3 trước khi dùng build mới và thử restore trước chuyến đi dài.

**Khuyến cáo:** Không dùng phiên bản chưa qua test thiết bị làm phương tiện định vị/cứu hộ duy nhất trong chuyến đi xa. Hãy mang thêm phương án liên lạc và định vị dự phòng.

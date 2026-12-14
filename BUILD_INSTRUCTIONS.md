# BUILD & RELEASE INSTRUCTIONS – ▲ LE DUONG TREKKING v3.0.0

## 1. Yêu cầu môi trường build Android APK
- **Node.js** >= 20 & **npm**
- **JDK 17** trở lên (`JAVA_HOME` trỏ đúng JDK)
- **Android SDK / Build-Tools** (hiện `android/variables.gradle` khai báo `minSdkVersion = 26`, `compileSdkVersion = 37`, `targetSdkVersion = 37` theo Capacitor 9; nếu dùng SDK khác trên máy build, điều chỉnh đồng bộ `variables.gradle` trước khi build Gradle)
- **Không** đưa keystore, mật khẩu keystore hoặc API secret vào mã nguồn hoặc Git.

---

## 2. Build Web / PWA & đồng bộ Capacitor
```bash
cd v3
npm install
npm run build
npx cap sync android
```
- Đầu ra web/PWA nằm tại `v3/dist/`.
- Toàn bộ tài nguyên CSS/JS/Worker (`maplibre-gl-worker`, `tailwindcss`, `lucide`, `fflate`, `pmtiles`, `qrcode`) được đóng gói cục bộ trong `dist/`, **0 CDN runtime**.

---

## 3. Build Debug APK (Cài thử nghiệm trực tiếp)
```bash
cd v3/android
./gradlew assembleDebug
```
APK đầu ra: `v3/android/app/build/outputs/apk/debug/app-debug.apk`

---

## 4. Ký & Build Release APK / AAB
### Tạo Keystore (chỉ làm 1 lần, sao lưu tối thiểu 2 nơi an toàn ngoài repo)
```bash
keytool -genkey -v -keystore leduong-trekking-release.jks -alias leduong_key -keyalg RSA -keysize 2048 -validity 10000
```

### Cấu hình biến môi trường / `keystore.properties` (ngoài Git)
Không lưu mật khẩu trong `build.gradle`. Truyền tham số ký khi chạy hoặc đọc từ tệp `android/keystore.properties` đã đưa vào `.gitignore`:
```bash
cd v3/android
./gradlew assembleRelease \
  -Pandroid.injected.signing.store.file=/path/to/leduong-trekking-release.jks \
  -Pandroid.injected.signing.store.password="$KEYSTORE_PASS" \
  -Pandroid.injected.signing.key.alias=leduong_key \
  -Pandroid.injected.signing.key.password="$KEY_PASS"
```
- `android/app/build.gradle` đặt sẵn `versionCode 30000`, `versionName "3.0.0"`, bật `minifyEnabled true` và `proguard-rules.pro` giữ lại `@CapacitorPlugin` / `@PluginMethod` và `TrackingForegroundService`.

---

## 5. Build tự động trên GitHub Actions (Không cần cài JDK/Android SDK trên máy)
Workflow đã được tạo sẵn tại `.github/workflows/android-apk.yml`. Đẩy thư mục `v3/` lên nhánh `main` (hoặc kích hoạt tay trong tab **Actions** trên GitHub), sau đó tải artifact `le-duong-trekking-v3-debug-apk` (`app-debug.apk`).

---

## 6. Checklist chính sách trước khi phát hành Google Play (nếu phát hành Play Store)
1. **Background Location & Foreground Service Location**: Chuẩn bị video demo thực tế lý do sử dụng `ACCESS_BACKGROUND_LOCATION` và `FOREGROUND_SERVICE_LOCATION` (ghi hành trình khi tắt màn hình lúc trekking) cho Play Console Declaration.
2. **Post Notifications (`POST_NOTIFICATIONS`)**: Bắt buộc xin quyền thông báo rõ ràng trên Android 13+ để hiển thị notification cố định của `TrackingForegroundService`.
3. **Privacy Policy & Data Safety**: Khai báo rõ dữ liệu vị trí lưu cục bộ trên máy (`local-first`), không telemetry ẩn, chỉ gọi Open-Meteo hoặc tải Region Pack khi người dùng chủ động thao tác online.
4. **Target SDK**: Kiểm tra yêu cầu `targetSdkVersion` hiện hành của Google Play tại thời điểm nộp bản.

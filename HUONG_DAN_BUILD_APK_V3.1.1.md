# HƯỚNG DẪN BUILD ▲ LE DUONG TREKKING V3.1.1

## 1. Kết quả cần tạo

- Debug APK để cài thử: `release/LE_DUONG_TREKKING_3.1.1-debug.apk`.
- Signed Release APK để phát hành: `release/LE_DUONG_TREKKING_3.1.1-release.apk`.
- Package name: `com.leduong.trekking`.
- Version: `3.1.1` (versionCode `30101`).

**Trong gói source này chưa có APK**, vì môi trường tạo gói không có Android SDK và không cài được npm dependencies. Cần chạy script bên dưới hoặc GitHub Actions để tạo APK thật.

## 2. Công cụ cần cài trên Windows 10/11

1. Node.js 24 trở lên.
2. npm 12 trở lên (kiểm tra bằng `npm --version`).
3. Android Studio tương thích Capacitor 9 (tài liệu hiện hành ghi Android Studio 2026.1.4 trở lên).
4. Android SDK Platform 37, Android SDK Build-Tools, Platform-Tools và Command-line Tools.
5. JDK 21 (Android Studio Bundled JDK 21 cũng được).

Capacitor 9 yêu cầu Node.js 24+; npm 12 có thay đổi về phê duyệt install scripts. Build script đã phê duyệt lifecycle script theo phiên bản đang cài cho `esbuild` và `@tailwindcss/oxide`, sau đó chạy `npm rebuild` hai package này. Nếu npm báo package khác bị chặn, chạy `npm install-scripts ls`, kiểm tra lý do và chỉ phê duyệt package đã xác minh; không dùng `npm install-scripts approve --all` một cách máy móc.

## 3. Cấu hình Android SDK

Mở Android Studio → More Actions → SDK Manager:

- SDK Platforms: bật Android API 37.
- SDK Tools: Android SDK Build-Tools, Android SDK Platform-Tools, Android SDK Command-line Tools.

Trên Windows, SDK thường ở:

`%LOCALAPPDATA%\Android\Sdk`

Đặt biến môi trường `ANDROID_HOME` trỏ tới thư mục đó. Mở terminal mới và kiểm tra:

```powershell
node --version
npm --version
java -version
```

## 4. Build Debug APK

Giải nén source, mở PowerShell/Command Prompt tại thư mục gốc dự án và chạy:

```bat
scripts\build-android.bat
```

Script sẽ cài dependencies, chạy `npm run build`, đồng bộ Capacitor và gọi Gradle `assembleDebug`.

APK ở:

`release\LE_DUONG_TREKKING_3.1.1-debug.apk`

Có thể cài thử bằng cách chép APK sang điện thoại hoặc:

```bat
adb install -r release\LE_DUONG_TREKKING_3.1.1-debug.apk
```

## 5. Build từ Android Studio

Tại terminal dự án:

```bat
npm install
npm run typecheck
npm test
npm run build
npx cap sync android
```

Sau đó mở riêng thư mục `android` trong Android Studio, chờ Gradle Sync, chọn Build → Build Bundle(s) / APK(s) → Build APK(s).

## 6. Tạo signed Release APK

Không dùng debug key để phát hành. Tạo keystore riêng, giữ backup ở hai nơi an toàn:

```bat
keytool -genkeypair -v -keystore leduong-trekking-release.jks -keyalg RSA -keysize 4096 -validity 10000 -alias leduong-trekking
```

Trong PowerShell, đặt bốn biến môi trường (không commit vào Git):

```powershell
$env:LDT_KEYSTORE_PATH = "C:\secure\leduong-trekking-release.jks"
$env:LDT_KEYSTORE_PASSWORD = "YOUR_KEYSTORE_PASSWORD"
$env:LDT_KEY_ALIAS = "leduong-trekking"
$env:LDT_KEY_PASSWORD = "YOUR_KEY_PASSWORD"
```

Sau đó chạy:

```bat
scripts\build-android-release.bat
```

APK sẽ ở `release\LE_DUONG_TREKKING_3.1.1-release.apk`. Không gửi keystore hoặc mật khẩu cho người khác và không tải lên GitHub.

## 7. Build trên GitHub Actions

1. Push toàn bộ source lên repository GitHub, nhánh `main`.
2. Mở tab Actions → workflow **Android APK build**.
3. Chọn Run workflow hoặc chờ workflow chạy sau khi push.
4. Mở lượt chạy thành công → Artifacts → tải `LE-DUONG-TREKKING-3.1.1-debug-apk`.

Để APK debug tự xuất hiện trong GitHub Releases: push tag `v3.1.1` (hoặc tag version mới tương ứng và khớp `package.json`) lên GitHub. Workflow kiểm tra tag/version, build APK và đính kèm file APK vào GitHub pre-release. Mục “Source code (zip/tar.gz)” GitHub tự tạo vẫn chỉ là mã nguồn.

## 8. Thiết lập trên Redmi K60 Ultra / HyperOS

Lần đầu mở app:

1. Cấp quyền Vị trí chính xác nếu muốn ghi track tốt; quyền gần đúng vẫn chạy được nhưng độ chính xác thấp hơn.
2. Cho phép thông báo để thấy thông báo GPS thường trực và các nút Tạm dừng/Tiếp tục/Dừng.
3. Bật Location/GPS của máy.
4. Bắt đầu tracking khi app đang mở ở màn hình.
5. Test 10–20 phút, khóa màn hình, đi bộ ngoài trời, mở lại app và kiểm tra track.
6. Nếu ROM HyperOS thực tế dừng GPS, vào Thông tin ứng dụng → Tiết kiệm pin → Không hạn chế (tên menu có thể khác theo ROM). Chỉ bật tự khởi động nền nếu thiết bị có tùy chọn và kiểm thử cho thấy cần.

Không cần cấp “Allow all the time” cho luồng bắt đầu Foreground Service từ app đang mở. Không cấp quyền quản lý toàn bộ file, đọc SMS, gửi SMS hoặc gọi điện trực tiếp vì app không cần các quyền đó.

### Hyper Island

Bản 3.1.1 kiểm tra protocol và quyền Focus Notification của Xiaomi. Khi ROM báo protocol phù hợp và quyền Focus Notification được cấp, app thử đính kèm payload `miui.focus.param`; OS3 có payload `param_island` theo cấu trúc mẫu công khai. Đây chỉ là tích hợp best-effort, chưa được Xiaomi xác nhận template cho ứng dụng này và chưa được kiểm thử trên ROM K60 Ultra của bạn. HyperOS có thể bỏ qua payload hoặc không hiển thị Hyper Island dù API báo đã có quyền. Thông báo Foreground Service Android chuẩn vẫn luôn là phương án dự phòng. Nếu chưa hiện Hyper Island, hãy kiểm tra quyền Focus Notification trong HyperOS và gửi lại log ROM/protocol; không cấp thêm quyền Android không liên quan.

## 9. Checklist kiểm thử bắt buộc trước khi dùng trekking

- Cấp/thu hồi quyền vị trí rồi thử Start/Resume.
- Tắt GPS hệ thống trong lúc đang ghi.
- Khóa màn hình 20–30 phút và kiểm tra track.
- Tạm dừng/tiếp tục bằng thông báo.
- Vuốt app khỏi Recents (không Force Stop) rồi xem trạng thái phục hồi.
- Force Stop: chấp nhận Android dừng tác vụ; khi mở lại phải hiển thị phiên cần phục hồi, không giả vờ GPS vẫn đang chạy.
- Kiểm tra màn hình có camera đục lỗ khi portrait và landscape.
- Kiểm tra navigation gesture và 3-button navigation.
- Import GPX từ Zalo/Drive/Files.
- Sao lưu rồi khôi phục dữ liệu trước khi đi chuyến dài.
- Kiểm tra Offline Region Pack sau khi cài dữ liệu bản đồ có license hợp lệ; source không kèm bộ tile/DEM toàn Việt Nam.

Không dùng app làm thiết bị cứu hộ duy nhất. WebView, ROM OEM, GPS và pin vẫn có thể bị hệ điều hành gián đoạn.

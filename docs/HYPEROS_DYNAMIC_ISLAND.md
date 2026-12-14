# Xiaomi HyperOS Focus Notification / Hyper Island – trạng thái tích hợp V3.1.1

## Kết luận quan trọng

Bản V3.1.1 có:
- Kiểm tra protocol và quyền Focus Notification của Xiaomi.
- Đính kèm payload `miui.focus.param` theo cấu trúc `param_v2` / `param_island` trong ví dụ công khai của Xiaomi **chỉ khi** ROM báo protocol OS2/OS3 và `canShowFocus=true`.
- OS2 nhận ticker Focus; OS3 nhận thêm payload đảo lớn/đảo nhỏ dạng image-text mẫu.
- Thông báo Android Foreground Service tiêu chuẩn luôn là fallback.

Đây là **tích hợp best-effort từ ví dụ tài liệu công khai**, không phải xác nhận đã được Xiaomi cấp phép template hoặc đã hiển thị thành công trên Redmi K60 Ultra. Template Library có schema riêng cho từng mẫu; app chưa có template ID/app approval riêng và chưa được test trên ROM của bạn. Không được đánh dấu Hyper Island PASS trước khi thử trên thiết bị thật.

## Tương thích theo hệ điều hành

Theo tài liệu nhà phát triển Xiaomi được cập nhật ngày 14/12/2026:

- `notification_focus_protocol = 1`: OS1 Focus Notification templates.
- `notification_focus_protocol = 2`: OS2 Focus Notification templates.
- `notification_focus_protocol = 3`: OS3 Xiaomi Super Island templates.
- Protocol và quyền Focus Notification là hai kiểm tra riêng biệt.
- Xiaomi hướng dẫn kiểm tra quyền qua ContentProvider `content://miui.statusbar.notification.public`, method `canShowFocus`, kèm package name.
- Client-side island notification dùng notification Android bình thường, kèm JSON trong extra `miui.focus.param`, cấu trúc root `param_v2`. Mỗi template có schema riêng.

Nguồn chính thức: https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2131

## Hiện trạng trong source

- Phát hiện manufacturer/brand Xiaomi, Redmi, POCO.
- Đọc HyperOS/MIUI version khi ROM cho phép.
- Đọc `notification_focus_protocol`.
- Kiểm tra `canShowFocus`.
- Trả trạng thái capability và permission về màn hình Cài đặt.
- Khi Focus permission bật và protocol >=2, builder thêm `miui.focus.param`; protocol >=3 có `param_island` big/small island theo ví dụ công khai của Xiaomi.
- Ảnh icon được gắn qua `miui.focus.pics`.
- Notification có mở ứng dụng, Pause/Resume/Stop; fallback chuẩn trên thiết bị không hỗ trợ hoặc khi Xiaomi bỏ qua payload.

## Kế hoạch để bật Hyper Island thật trên Redmi K60 Ultra

1. Cài APK debug V3.1.1 lên đúng Redmi K60 Ultra và mở Cài đặt trong ứng dụng.
2. Ghi lại HyperOS version, Android API, `focusProtocol` và `focusNotificationPermission`.
3. Đăng ký ứng dụng `com.leduong.trekking` trên Xiaomi Developer Platform, lấy Xiaomi App ID.
4. Chuẩn bị use case: người dùng tự bấm bắt đầu trekking, hiển thị thời gian phiên, trạng thái đang ghi/tạm dừng, quãng đường hoặc thông tin ngắn; có hành động quay lại app/dừng phiên; tự kết thúc khi người dùng Stop. Đây là hoạt động hữu hạn do người dùng chủ động, không phải quảng cáo.
5. Xin Focus Notification permission theo hướng dẫn Xiaomi, kèm App ID, package, channel, thiết kế và ảnh chụp màn hình. Tài liệu developer Q&A có hướng dẫn liên hệ `mipush-permission@xiaomi.com`; xác nhận lại địa chỉ/quy trình hiện hành trên Developer Platform trước khi gửi.
6. Xác nhận template phù hợp trong Template Library của Xiaomi cho protocol thực tế. Source hiện chỉ dùng cấu trúc image-text mẫu được tài liệu Developer Guide công bố; không tự nhận đó là template đã duyệt.
7. Nếu Xiaomi yêu cầu template/app registration riêng, cập nhật payload theo chính xác schema được cấp, giữ notification thường làm fallback và gửi APK/kịch bản để Xiaomi validate.
8. Test trên chính ROM K60 Ultra, cả trạng thái app foreground/background, khóa màn hình, Pause/Resume/Stop, permission tắt/bật và cập nhật phiên.

## Không thể cam kết

- Web/PWA không thể vẽ vào vùng Hyper Island do hệ điều hành quản lý.
- Không phải mọi HyperOS build hoặc mọi khu vực đều có cùng template/quyền.
- `focusProtocol >= 3` chỉ là dấu hiệu giao thức OS3; không chứng minh payload được chấp nhận hoặc template đã được duyệt.
- Quyền Focus Notification có thể bị tắt riêng trong HyperOS.
- Không bảo đảm mọi ROM, khu vực hoặc bản cập nhật K60 Ultra đều hiển thị cùng cách.
- Web/PWA không thể tự vẽ vào vùng Hyper Island do hệ điều hành quản lý.

## Tài liệu tham chiếu kỹ thuật

- Xiaomi HyperOS Developer Guide: https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2131
- Android location Foreground Service prerequisites: https://developer.android.com/about/versions/14/changes/fgs-types-required
- Android background FGS restrictions: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start

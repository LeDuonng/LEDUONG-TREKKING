export interface ManufacturerGuide {
  brand: string;
  osSkin: string;
  autoStart: string;
  batteryOpt: string;
  backgroundActivity: string;
  lockRecents: string;
}

export const MANUFACTURER_BATTERY_GUIDES: ManufacturerGuide[] = [
  {
    brand: 'Xiaomi / Redmi / POCO',
    osSkin: 'MIUI / HyperOS',
    autoStart: 'Cài đặt → Ứng dụng → Quản lý ứng dụng → ▲ LE DUONG TREKKING → Bật "Tự khởi chạy" (Auto Start).',
    batteryOpt: 'Tiết kiệm pin → Chọn "Không hạn chế" (No restrictions).',
    backgroundActivity: 'Quyền khác → Cho phép chạy nền và hiển thị trên màn hình khóa.',
    lockRecents: 'Mở danh sách ứng dụng gần đây (Recents), nhấn giữ app ▲ LE DUONG TREKKING → chạm biểu tượng ổ khóa để ghim.'
  },
  {
    brand: 'OPPO / Realme',
    osSkin: 'ColorOS / Realme UI',
    autoStart: 'Quản lý ứng dụng → ▲ LE DUONG TREKKING → Mức sử dụng pin → Bật "Cho phép khởi chạy tự động".',
    batteryOpt: 'Bật "Cho phép hoạt động nền" (Allow background activity) và tắt "Tối ưu hóa sử dụng pin".',
    backgroundActivity: 'Cài đặt Pin → Tắt chế độ Ngủ chờ thông minh (Sleep standby optimization) cho ứng dụng.',
    lockRecents: 'Trong màn hình đa nhiệm, chạm menu (⋮) của thẻ app → chọn "Khóa" (Lock).'
  },
  {
    brand: 'Vivo / iQOO',
    osSkin: 'Funtouch OS / OriginOS',
    autoStart: 'iManager → Quản lý ứng dụng → Tự khởi động → Bật cho ▲ LE DUONG TREKKING.',
    batteryOpt: 'Cài đặt → Pin → Tiêu thụ điện nền cao (Background power consumption) → Chọn "Không hạn chế" / Cho phép chạy nền cao.',
    backgroundActivity: 'Quyền vị trí đặt ở mức "Luôn cho phép" (Allow all the time).',
    lockRecents: 'Vuốt xuống hoặc chạm biểu tượng khóa trên thẻ ứng dụng trong Recents.'
  },
  {
    brand: 'Samsung',
    osSkin: 'One UI',
    autoStart: 'Không cần mục Auto Start riêng; kiểm tra mục Chăm sóc thiết bị (Device Care).',
    batteryOpt: 'Cài đặt → Ứng dụng → ▲ LE DUONG TREKKING → Pin → Chọn "Không bị hạn chế" (Unrestricted).',
    backgroundActivity: 'Chăm sóc thiết bị → Pin → Giới hạn sử dụng nền → Thêm ▲ LE DUONG TREKKING vào "Ứng dụng không bao giờ ngủ" (Never sleeping apps).',
    lockRecents: 'Mở Recents → chạm vào biểu tượng app phía trên thẻ → chọn "Giữ mở" (Keep open).'
  },
  {
    brand: 'Huawei',
    osSkin: 'EMUI / HarmonyOS',
    autoStart: 'Cài đặt → Pin → Khởi chạy ứng dụng (App launch) → Chuyển ▲ LE DUONG TREKKING sang "Quản lý thủ công".',
    batteryOpt: 'Trong Quản lý thủ công, bật cả 3 mục: Tự động khởi chạy, Khởi chạy gián tiếp, Chạy ở chế độ nền.',
    backgroundActivity: 'Cài đặt → Ứng dụng → Quyền truy cập đặc biệt → Bỏ qua tối ưu hóa pin → Cho phép.',
    lockRecents: 'Kéo thẻ ứng dụng xuống trong Recents để hiện biểu tượng ổ khóa.'
  }
];

export const ANDROID_BACKGROUND_LIMIT_NOTE =
  'Lưu ý kỹ thuật: Các thiết lập trên giúp giảm nguy cơ hệ điều hành đóng băng GPS nền, nhưng KHÔNG có ứng dụng nào giữ được GPS nếu người dùng nhấn "Buộc dừng" (Force Stop) trong Cài đặt Android hoặc thu hồi quyền Vị trí.';

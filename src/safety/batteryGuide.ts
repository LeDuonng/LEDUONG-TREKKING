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
    autoStart: 'Nếu HyperOS có mục Tự khởi chạy: Cài đặt → Ứng dụng → Quyền → Tự khởi chạy nền (Background autostart) → bật cho LE DUONG TREKKING. Tên/vị trí mục có thể thay đổi theo bản HyperOS.',
    batteryOpt: 'Cài đặt → Ứng dụng → Quản lý ứng dụng → LE DUONG TREKKING → Tiết kiệm pin → Không hạn chế (No restrictions) khi cần ghi GPS dài giờ.',
    backgroundActivity: 'Cho phép thông báo của kênh Theo dõi GPS, cho phép hoạt động nền nếu HyperOS cung cấp. Với luồng bắt đầu tracking từ màn hình app, chỉ cấp quyền vị trí khi dùng ứng dụng; không xin ACCESS_BACKGROUND_LOCATION. Nếu HyperOS ngắt GPS khi thử thực tế, kiểm tra mục Tiết kiệm pin và đặt ứng dụng Không hạn chế.',
    lockRecents: 'Có thể khóa thẻ LE DUONG TREKKING trong Recents để giảm khả năng bị dọn thủ công; đây không phải bảo đảm chống Force Stop hoặc chính sách nhiệt/pin của hệ thống.'
  },
  {
    brand: 'OPPO / Realme',
    osSkin: 'ColorOS / Realme UI',
    autoStart: 'Chỉ bật Tự khởi chạy nếu bạn cần mở app tự động theo một workflow riêng. Với GPS trekking, hãy mở ứng dụng và chủ động bấm Bắt đầu ghi GPS.',
    batteryOpt: 'Bắt đầu bằng cấu hình mặc định. Nếu thử nghiệm cho thấy GPS bị ngắt khi khóa màn hình, mở Thông tin ứng dụng → Pin và chọn chế độ ít hạn chế hơn nếu thiết bị có tùy chọn.',
    backgroundActivity: 'Cấp quyền vị trí khi dùng ứng dụng, bật thông báo và bắt đầu tracking khi app đang hiển thị. Không yêu cầu quyền vị trí Luôn cho phép cho luồng Foreground Service này.',
    lockRecents: 'Trong màn hình đa nhiệm, chạm menu (⋮) của thẻ app → chọn "Khóa" (Lock).'
  },
  {
    brand: 'Vivo / iQOO',
    osSkin: 'Funtouch OS / OriginOS',
    autoStart: 'Chỉ bật Tự khởi động nếu có workflow cần tự mở ứng dụng. Với GPS trekking, hãy mở app và chủ động bấm Bắt đầu ghi GPS.',
    batteryOpt: 'Giữ mặc định trước. Chỉ giảm giới hạn tiết kiệm pin nếu kiểm thử trên máy cho thấy GPS bị dừng khi khóa màn hình.',
    backgroundActivity: 'Cấp quyền vị trí khi dùng ứng dụng và bắt đầu chuyến đi từ màn hình app. Không yêu cầu “Luôn cho phép” cho luồng Foreground Service này.',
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
    batteryOpt: 'Không cần bật quyền tự khởi chạy cho phiên GPS do người dùng chủ động bắt đầu. Chỉ điều chỉnh quản lý pin nếu đã xác nhận GPS bị ngắt trong thử nghiệm thực tế.',
    backgroundActivity: 'Cho phép thông báo GPS và bắt đầu tracking từ màn hình app. Chỉ chỉnh chế độ pin khi thử nghiệm cho thấy Huawei quản lý nền làm gián đoạn GPS.',
    lockRecents: 'Kéo thẻ ứng dụng xuống trong Recents để hiện biểu tượng ổ khóa.'
  }
];

export const ANDROID_BACKGROUND_LIMIT_NOTE =
  'Lưu ý kỹ thuật: Foreground GPS phải được người dùng chủ động bắt đầu khi ứng dụng đang hiển thị và đã cấp quyền vị trí. Các thiết lập pin chỉ giảm nguy cơ bị giới hạn; không thể vượt Force Stop, quyền bị thu hồi, tắt GPS hoặc chính sách nhiệt của hệ thống.';

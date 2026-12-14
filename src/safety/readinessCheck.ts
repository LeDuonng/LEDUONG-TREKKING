export interface ReadinessInput {
  hasRegionPack: boolean;
  hasTrail: boolean;
  hasDem: boolean;
  storageAvailableBytes: number | null;
  gpsPermissionState: 'granted' | 'prompt' | 'denied' | 'unknown';
  notificationPermission: 'granted' | 'denied' | 'default' | 'unknown';
  batteryPct: number | null;
  isIgnoringBatteryOpt: boolean | null; // Android native only
  checklistMandatoryMissingCount: number;
  hasEmergencyContact: boolean;
  weatherCacheUpdatedAt: string | null;
  lastBackupAt: string | null;
}

export interface ReadinessCheckItem {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
  fixHint: string;
}

export interface ReadinessReport {
  overall: 'READY' | 'NEEDS ATTENTION' | 'NOT READY';
  items: ReadinessCheckItem[];
}

export function evaluateTripReadiness(input: ReadinessInput): ReadinessReport {
  const items: ReadinessCheckItem[] = [];

  items.push({
    id: 'gpx',
    label: 'Tuyến đường GPX / KML',
    status: input.hasTrail ? 'ok' : 'fail',
    detail: input.hasTrail ? 'Đã có tuyến đường' : 'Chưa chọn tuyến đường',
    fixHint: 'Vào Trail Hub để chọn hoặc nhập tệp GPX.'
  });

  items.push({
    id: 'region-pack',
    label: 'Bản đồ nền Offline (Region Pack)',
    status: input.hasRegionPack ? 'ok' : 'warn',
    detail: input.hasRegionPack ? 'Đã cài Region Pack' : 'Chưa có Region Pack cục bộ (chỉ xem được sơ đồ GPX khi mất mạng)',
    fixHint: 'Mở Bản đồ → Region Packs để nạp gói .pmtiles.'
  });

  items.push({
    id: 'dem',
    label: 'Dữ liệu địa hình DEM local',
    status: input.hasDem ? 'ok' : 'warn',
    detail: input.hasDem ? 'Đã có DEM Terrarium local' : 'Chưa có DEM local cho 3D offline',
    fixHint: 'Nạp gói DEM .pmtiles trong Region Pack Manager.'
  });

  items.push({
    id: 'gps-perm',
    label: 'Quyền định vị GPS',
    status: input.gpsPermissionState === 'granted' ? 'ok' : input.gpsPermissionState === 'denied' ? 'fail' : 'warn',
    detail: `Trạng thái: ${input.gpsPermissionState}`,
    fixHint: 'Cấp quyền vị trí khi dùng ứng dụng, bật dịch vụ vị trí và bắt đầu GPS khi app đang mở. Không xin quyền Luôn cho phép cho luồng Foreground Service do người dùng chủ động bắt đầu.'
  });

  items.push({
    id: 'notif-perm',
    label: 'Quyền thông báo (Foreground Service / Safety Timer)',
    status: input.notificationPermission === 'granted' ? 'ok' : input.notificationPermission === 'denied' ? 'warn' : 'warn',
    detail: `Trạng thái: ${input.notificationPermission}`,
    fixHint: 'Bật quyền Thông báo để hiển thị thanh trạng thái ghi GPS và cảnh báo Safety Timer.'
  });

  items.push({
    id: 'battery',
    label: 'Mức pin & Tối ưu pin',
    status:
      input.batteryPct !== null && input.batteryPct < 20
        ? 'fail'
        : input.batteryPct !== null && input.batteryPct < 35
          ? 'warn'
          : 'ok',
    detail: `${input.batteryPct !== null ? `${input.batteryPct}%` : 'Pin không rõ'} • ${
      input.isIgnoringBatteryOpt === true
        ? 'Ứng dụng đang được miễn tối ưu pin'
        : input.isIgnoringBatteryOpt === false
          ? 'Hệ thống vẫn quản lý pin (trạng thái mặc định)'
          : 'Không có trạng thái native'
    }`,
    fixHint: 'Sạc đủ pin và mang sạc dự phòng. Chỉ cân nhắc đặt app “Không hạn chế” trong cài đặt pin của HyperOS nếu thử nghiệm cho thấy hệ thống ngắt GPS; không cần xin quyền bỏ qua tối ưu pin toàn hệ thống.'
  });

  items.push({
    id: 'checklist',
    label: 'Trang bị bắt buộc',
    status: input.checklistMandatoryMissingCount === 0 ? 'ok' : 'warn',
    detail:
      input.checklistMandatoryMissingCount === 0
        ? 'Đủ vật dụng bắt buộc'
        : `Còn thiếu ${input.checklistMandatoryMissingCount} vật dụng bắt buộc`,
    fixHint: 'Kiểm tra danh sách hành trang trong tab Chuyến đi.'
  });

  items.push({
    id: 'emergency-contact',
    label: 'Liên hệ khẩn cấp / Chốt BQL',
    status: input.hasEmergencyContact ? 'ok' : 'fail',
    detail: input.hasEmergencyContact ? 'Đã cấu hình SĐT khẩn cấp' : 'Chưa có SĐT liên hệ khẩn cấp hoặc BQL',
    fixHint: 'Cập nhật SĐT người thân / Chốt kiểm soát trong Trung tâm An toàn.'
  });

  items.push({
    id: 'storage',
    label: 'Dung lượng bộ nhớ trống',
    status: input.storageAvailableBytes !== null && input.storageAvailableBytes < 100 * 1024 * 1024 ? 'warn' : 'ok',
    detail:
      input.storageAvailableBytes !== null
        ? `Còn trống ~${Math.round(input.storageAvailableBytes / (1024 * 1024))} MB`
        : 'Không đo được dung lượng trống',
    fixHint: 'Đảm bảo còn ít nhất 100MB trống cho bản đồ và log GPS.'
  });

  items.push({
    id: 'weather-backup',
    label: 'Cache thời tiết & Sao lưu gần nhất',
    status: input.weatherCacheUpdatedAt && input.lastBackupAt ? 'ok' : 'warn',
    detail: `Thời tiết: ${input.weatherCacheUpdatedAt ? 'Đã cache' : 'Chưa cache'} • Backup: ${input.lastBackupAt ? 'Đã có' : 'Chưa backup'}`,
    fixHint: 'Cập nhật thời tiết khi còn mạng và xuất backup JSON trước khi đi.'
  });

  const hasFail = items.some((i) => i.status === 'fail');
  const hasWarn = items.some((i) => i.status === 'warn');

  return {
    overall: hasFail ? 'NOT READY' : hasWarn ? 'NEEDS ATTENTION' : 'READY',
    items
  };
}

import { Capacitor } from '@capacitor/core';
import { isAndroidNative, NativeTracking } from '../../native/nativeTrackingBridge';
import type { AppStore } from '../../core/appStore';
import { createEl } from '../../core/sanitize';
import type { ThemeMode } from '../../core/types';
import { showToast } from '../feedback';

export function renderSettingsView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const header = createEl('div');
  header.appendChild(createEl('p', 'text-xs font-bold text-emerald-700 dark:text-emerald-400', 'SETTINGS & DISPLAY'));
  header.appendChild(createEl('h2', 'text-xl font-extrabold', 'Cài đặt Giao diện Ngoài trời & Hệ thống'));
  container.appendChild(header);

  // 4 Outdoor Themes
  const themeCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3');
  themeCard.appendChild(createEl('h3', 'font-bold text-sm', 'Chế độ hiển thị (4 chế độ ngoài trời)'));

  const themes: Array<{ id: ThemeMode; label: string; desc: string }> = [
    { id: 'light', label: 'Light (Sáng chuẩn)', desc: 'Dễ đọc trong điều kiện ánh sáng thường' },
    { id: 'dark', label: 'Dark (Tối dịu mắt)', desc: 'Phù hợp ban đêm hoặc trong lều' },
    { id: 'outdoor', label: 'Outdoor High Contrast', desc: 'Tương phản cực cao dưới nắng gắt' },
    { id: 'oled', label: 'OLED Battery Saver', desc: 'Nền đen tuyệt đối #000000 tiết kiệm pin AMOLED' }
  ];

  const tGrid = createEl('div', 'grid grid-cols-1 sm:grid-cols-2 gap-2.5');
  for (const t of themes) {
    const active = store.settings.theme === t.id;
    const btn = createEl(
      'button',
      `text-left p-3.5 rounded-xl border transition ${
        active ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
      }`
    );
    btn.type = 'button';
    btn.appendChild(createEl('div', 'font-bold text-xs sm:text-sm', t.label));
    btn.appendChild(createEl('div', active ? 'text-[11px] text-emerald-100 mt-0.5' : 'text-[11px] muted-text text-slate-500 mt-0.5', t.desc));
    btn.onclick = async () => {
      await store.setTheme(t.id);
      showToast(`Đã chuyển giao diện: ${t.label}`, 'info');
    };
    tGrid.appendChild(btn);
  }
  themeCard.appendChild(tGrid);
  container.appendChild(themeCard);

  // Off-route threshold + Runtime info
  const sysCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs');
  sysCard.appendChild(createEl('h3', 'font-bold text-sm', 'Cấu hình mặc định & Môi trường chạy'));

  const threshRow = createEl('div', 'flex flex-wrap items-center gap-2');
  threshRow.appendChild(createEl('span', 'font-semibold', 'Ngưỡng lệch tuyến mặc định:'));
  for (const m of [30, 50, 80, 120]) {
    const b = createEl(
      'button',
      `px-3 py-1.5 rounded-lg font-mono font-bold ${
        store.settings.offRouteThresholdMeters === m
          ? 'bg-orange-600 text-white'
          : 'bg-slate-100 dark:bg-slate-800'
      }`,
      `${m}m`
    );
    b.type = 'button';
    b.onclick = () => void store.setOffRouteThreshold(m);
    threshRow.appendChild(b);
  }
  sysCard.appendChild(threshRow);

  const envBox = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono text-[11px] space-y-1');
  envBox.appendChild(createEl('div', '', `Sản phẩm: ▲ LE DUONG TREKKING v3.1.1`));
  envBox.appendChild(createEl('div', '', `Nền tảng: ${Capacitor.isNativePlatform() ? `Capacitor Native (${Capacitor.getPlatform()})` : 'Web / PWA Offline-First'}`));
  envBox.appendChild(createEl('div', '', `Ngôn ngữ mặc định: Tiếng Việt (vi)`));
  envBox.appendChild(createEl('div', '', `Thư viện giao diện: đóng gói local • bản đồ/thời tiết: cần mạng hoặc dữ liệu offline đã cài` ));
  sysCard.appendChild(envBox);
  container.appendChild(sysCard);

  if (isAndroidNative()) {
    const permCard = createEl('section', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3');
    permCard.appendChild(createEl('h3', 'font-extrabold text-sm', 'Quyền Android & HyperOS'));
    permCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Kiểm tra quyền thực tế của thiết bị. Quyền chỉ được xin khi bạn chủ động bật chức năng cần dùng.'));
    const status = createEl('div', 'grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs');
    const statusLine = (label: string, value: string, ok: boolean | null) => {
      const row = createEl('div', 'rounded-xl border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-2');
      row.appendChild(createEl('span', 'font-semibold', label));
      row.appendChild(createEl('span', `font-bold ${ok === null ? 'text-slate-500' : ok ? 'text-emerald-600' : 'text-amber-600'}`, value));
      return row;
    };
    const refresh = async () => {
      status.innerHTML = '';
      try {
        const s = await NativeTracking.getRuntimeStatus();
        status.appendChild(statusLine('Vị trí', s.fineLocation ? 'Chính xác' : s.coarseLocation ? 'Gần đúng' : 'Chưa cấp', s.locationGranted));
        status.appendChild(statusLine('GPS hệ thống', s.locationEnabled ? 'Đang bật' : 'Đang tắt', s.locationEnabled));
        status.appendChild(statusLine('Thông báo', s.notificationsGranted ? 'Đã cấp' : 'Chưa cấp', s.notificationsGranted));
        status.appendChild(statusLine('Dịch vụ GPS nền', s.serviceRunning ? 'Đang chạy' : 'Đang dừng', s.serviceRunning));
        status.appendChild(statusLine('Tối ưu pin', s.batteryOptimizationIgnored ? 'Không bị giới hạn' : 'Đang tối ưu', s.batteryOptimizationIgnored));
        status.appendChild(statusLine('Thiết bị Xiaomi', s.isXiaomiDevice ? 'Đã nhận diện' : 'Không nhận diện', s.isXiaomiDevice));
        status.appendChild(statusLine('HyperOS', s.hyperOsVersion || 'Không đọc được', s.hyperOsVersion ? true : null));
        const islandDetected = s.focusProtocol >= 3;
        const islandLabel = islandDetected ? 'OS3 protocol được phát hiện' : s.focusProtocol === 2 ? 'OS2 Focus protocol' : 'Chưa xác nhận';
        status.appendChild(statusLine('Hyper Island protocol', islandLabel, islandDetected ? true : s.focusProtocol === 2 ? null : false));
        status.appendChild(statusLine('Focus protocol', s.focusProtocol > 0 ? `OS${s.focusProtocol}` : 'Không có dữ liệu', s.focusProtocol > 0));
        status.appendChild(statusLine('Quyền Focus Notification', s.focusNotificationPermission ? 'Đã cấp' : 'Chưa cấp / không đọc được', s.focusNotificationPermission));
      } catch (err) {
        status.appendChild(createEl('p', 'text-xs text-amber-700 dark:text-amber-300', `Không đọc được trạng thái: ${(err as Error).message}`));
      }
    };
    permCard.appendChild(status);
    const actions = createEl('div', 'flex flex-wrap gap-2');
    const actionButton = (label: string, fn: () => Promise<unknown>) => {
      const b = createEl('button', 'rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold');
      b.type = 'button'; b.textContent = label;
      b.onclick = () => { void fn().then(() => refresh()).catch((err) => showToast((err as Error).message, 'error')); };
      return b;
    };
    actions.appendChild(actionButton('Cấp quyền vị trí', () => NativeTracking.requestLocationPermission()));
    actions.appendChild(actionButton('Cấp quyền thông báo', () => NativeTracking.requestNotificationPermission()));
    actions.appendChild(actionButton('Mở cài đặt ứng dụng', () => NativeTracking.openAppSettings()));
    actions.appendChild(actionButton('Cài đặt vị trí', () => NativeTracking.openLocationSettings()));
    actions.appendChild(actionButton('Cài đặt pin', () => NativeTracking.openBatteryOptimizationSettings()));
    const testIslandBtn = createEl('button', 'rounded-xl bg-[#D95D1E] text-white px-3.5 py-2 text-xs font-bold', 'Thử Hyper Island (K60 Ultra)');
    testIslandBtn.type = 'button';
    testIslandBtn.onclick = async () => {
      try {
        const res = await NativeTracking.testHyperIsland();
        showToast(
          `Đã gửi thông báo Hyper Island (OS protocol ${res.protocol}, Focus: ${res.focusPermission ? 'Bật' : 'Chưa cấp'}).`,
          res.focusPermission ? 'success' : 'info'
        );
      } catch (err) {
        showToast((err as Error).message || 'Không thể gửi thử nghiệm Hyper Island.', 'error');
      }
    };
    actions.appendChild(testIslandBtn);
    permCard.appendChild(actions);
    permCard.appendChild(createEl('p', 'text-[11px] leading-relaxed text-slate-500', 'Khi ROM báo Focus protocol OS2/OS3 và quyền Focus đã bật, app sẽ đính kèm payload Focus/Hyper Island theo cấu trúc ví dụ công khai của Xiaomi. Việc hiển thị thật vẫn phụ thuộc template được Xiaomi hỗ trợ/cấp quyền trên đúng ROM; thông báo Foreground Service Android luôn là phương án dự phòng.'));
    container.appendChild(permCard);
    void refresh();
  }

  const k60Card = createEl('section', 'surface-card rounded-2xl bg-white dark:bg-[#111A17] border border-slate-200 dark:border-slate-800 p-5 space-y-2 text-xs');
  k60Card.appendChild(createEl('h3', 'font-bold text-sm', 'Hướng dẫn tối ưu cho Redmi K60 Ultra (HyperOS 3)'));
  const steps = createEl('ul', 'list-disc pl-5 space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed');
  [
    'Pin & Hiệu năng: Nhấn giữ icon app → Thông tin ứng dụng → Tiết kiệm pin → Chọn "Không hạn chế".',
    'Chống xóa đa nhiệm: Mở màn hình Đa nhiệm (Recents) → Nhấn giữ thẻ LE DUONG TREKKING → Chọn biểu tượng Ổ khóa.',
    'Tự khởi chạy (Autostart): Bật "Tự khởi chạy chạy nền" để Foreground Service tự phục hồi nếu hệ thống thu hồi RAM.',
    'Hyper Island: Bật quyền Thông báo & Focus Notification (nếu ROM hỗ trợ) để hiện quãng đường và thời gian trên đảo động.'
  ].forEach((t) => steps.appendChild(createEl('li', '', t)));
  k60Card.appendChild(steps);
  container.appendChild(k60Card);
}

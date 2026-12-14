import { Capacitor } from '@capacitor/core';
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
  envBox.appendChild(createEl('div', '', `Sản phẩm: ▲ LE DUONG TREKKING v3.0.0`));
  envBox.appendChild(createEl('div', '', `Nền tảng: ${Capacitor.isNativePlatform() ? `Capacitor Native (${Capacitor.getPlatform()})` : 'Web / PWA Offline-First'}`));
  envBox.appendChild(createEl('div', '', `Ngôn ngữ mặc định: Tiếng Việt (vi)`));
  envBox.appendChild(createEl('div', '', `Phụ thuộc CDN runtime: KHÔNG (0 CDN, hoạt động hoàn toàn offline)`));
  sysCard.appendChild(envBox);
  container.appendChild(sysCard);
}

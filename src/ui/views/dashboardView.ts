import type { AppStore } from '../../core/appStore';
import { createEl, formatDurationMs } from '../../core/sanitize';
import { createIconSvg } from '../icons';

export function renderDashboardView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const activeMountain = store.getActiveMountain();
  const activeTrail = store.getActiveTrail();
  const activeTrip = store.getActiveTrip();

  // Full-bleed atmospheric hero card (no eyebrow kickers, no badge clutter)
  const hero = createEl(
    'section',
    'relative overflow-hidden rounded-3xl bg-[#0B3B2E] text-white shadow-lg min-h-[220px] flex items-end'
  );

  const heroImg = createEl('img', 'absolute inset-0 h-full w-full object-cover object-center opacity-85');
  heroImg.src = './thumbs/trail-hero.webp';
  heroImg.alt = 'Cung đường núi';
  heroImg.loading = 'eager';
  hero.appendChild(heroImg);

  const scrim = createEl(
    'div',
    'absolute inset-0 bg-gradient-to-r from-[#071F18]/92 via-[#0B3B2E]/75 to-transparent'
  );
  hero.appendChild(scrim);

  const heroBody = createEl('div', 'relative z-10 p-5 sm:p-7 max-w-xl space-y-3');
  const headline = createEl(
    'h1',
    'text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight',
    activeTrip?.name ?? activeMountain?.name ?? 'Sẵn sàng cho cung đường tiếp theo'
  );
  heroBody.appendChild(headline);

  const subCopy = activeTrail
    ? `${activeTrail.name} · ${(activeTrail.distance2dMeters / 1000).toFixed(2)} km${activeMountain?.elevationM != null ? ` · Đỉnh ${activeMountain.elevationM}m` : ''}`
    : 'Nạp tệp GPX, mở bản đồ 2D/3D offline hoặc chạy giả lập tại nhà để kiểm thử.';
  heroBody.appendChild(createEl('p', 'text-sm text-emerald-50/90 leading-snug', subCopy));

  const primaryBtn = createEl(
    'button',
    'inline-flex items-center gap-2 rounded-xl bg-[#D95D1E] hover:bg-[#c24f16] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors'
  );
  primaryBtn.type = 'button';
  primaryBtn.appendChild(createIconSvg('activity', 'w-4 h-4'));
  primaryBtn.appendChild(createEl('span', '', 'Mở trình ghi hành trình'));
  primaryBtn.onclick = () => store.setTab('tracker');
  heroBody.appendChild(primaryBtn);

  hero.appendChild(heroBody);
  container.appendChild(hero);

  // Quick access row (non-button clutter avoided; clean 3-item action strip)
  const quickGrid = createEl('div', 'grid grid-cols-3 gap-2.5 mt-4');
  const quickActions: Array<{ label: string; sub: string; icon: Parameters<typeof createIconSvg>[0]; tab: Parameters<AppStore['setTab']>[0] }> = [
    { label: 'Bản đồ 2D/3D', sub: 'Địa hình & GPS', icon: 'map', tab: 'map' },
    { label: 'Cung đường', sub: 'Nhập GPX/KML', icon: 'mountain', tab: 'trails' },
    { label: 'An toàn & SOS', sub: 'Tọa độ & Mặt trời', icon: 'shield', tab: 'safety' }
  ];
  for (const act of quickActions) {
    const card = createEl(
      'button',
      'surface-card rounded-2xl bg-white dark:bg-[#111A17] border border-slate-200 dark:border-slate-800 p-3.5 text-left hover:border-[#0B3B2E] dark:hover:border-emerald-500'
    );
    card.type = 'button';
    const top = createEl('div', 'flex items-center gap-2 text-[#0B3B2E] dark:text-emerald-400 font-bold text-sm');
    top.appendChild(createIconSvg(act.icon, 'w-4 h-4 shrink-0'));
    top.appendChild(createEl('span', 'truncate', act.label));
    card.appendChild(top);
    card.appendChild(createEl('div', 'text-xs muted-text text-slate-500 dark:text-slate-400 mt-1 truncate', act.sub));
    card.onclick = () => store.setTab(act.tab);
    quickGrid.appendChild(card);
  }
  container.appendChild(quickGrid);

  // Summary metrics grid
  const grid = createEl('div', 'grid grid-cols-2 lg:grid-cols-4 gap-3 mt-4');
  const totalPackGrams = activeTrip
    ? activeTrip.basePackWeightGrams +
      activeTrip.checklist.reduce((sum, i) => sum + (i.packed ? i.qty * i.unitWeight : 0), 0)
    : 0;
  const checkedItems = activeTrip ? activeTrip.checklist.filter((c) => c.checked).length : 0;
  const totalItems = activeTrip ? activeTrip.checklist.length : 0;

  const cards = [
    { title: 'Khu vực núi', val: String(store.mountains.length), sub: 'Quản lý trong Cung đường', tab: 'trails' as const },
    { title: 'Tuyến đường', val: String(store.trails.length), sub: activeTrail ? `${(activeTrail.distance2dMeters / 1000).toFixed(2)} km đang chọn` : 'Chưa chọn tuyến', tab: 'trails' as const },
    { title: 'Chuyến đi', val: String(store.trips.length), sub: activeTrip ? `${checkedItems}/${totalItems} mục · ${(totalPackGrams / 1000).toFixed(1)}kg` : 'Chưa tạo chuyến đi', tab: 'trips' as const },
    { title: 'Lịch sử đã ghi', val: String(store.completedTracks.length), sub: store.completedTracks[0] ? `${(store.completedTracks[0].distanceMeters / 1000).toFixed(2)} km · ${formatDurationMs(store.completedTracks[0].movingTimeMs)}` : 'Chưa có lịch sử', tab: 'journal' as const }
  ];

  for (const c of cards) {
    const card = createEl(
      'button',
      'surface-card text-left rounded-2xl bg-white dark:bg-[#111A17] p-4 border border-slate-200 dark:border-slate-800 hover:border-[#0B3B2E] dark:hover:border-emerald-500'
    );
    card.type = 'button';
    card.appendChild(createEl('div', 'text-xs font-semibold muted-text text-slate-500 dark:text-slate-400', c.title));
    card.appendChild(createEl('div', 'text-2xl font-extrabold mt-1 tabular-nums', c.val));
    card.appendChild(createEl('div', 'text-xs muted-text text-slate-500 dark:text-slate-400 mt-1 truncate', c.sub));
    card.onclick = () => store.setTab(c.tab);
    grid.appendChild(card);
  }
  container.appendChild(grid);

  if (activeMountain) {
    const infoCard = createEl(
      'div',
      'surface-card mt-4 rounded-2xl bg-white dark:bg-[#111A17] p-4 sm:p-5 border border-slate-200 dark:border-slate-800 space-y-2'
    );
    infoCard.appendChild(createEl('h2', 'font-bold text-base', `Thông tin thực địa: ${activeMountain.name}`));
    infoCard.appendChild(createEl('p', 'text-sm muted-text text-slate-600 dark:text-slate-300', `Tiếp cận / Đăng ký: ${activeMountain.accessInfo || 'Chưa xác minh'}`));
    if (activeMountain.emergencyNotes) {
      infoCard.appendChild(createEl('p', 'text-sm font-semibold text-amber-700 dark:text-amber-300', activeMountain.emergencyNotes));
    }
    container.appendChild(infoCard);
  }
}

import type { AppStore } from '../../core/appStore';
import { createEl, formatDurationMs } from '../../core/sanitize';
import { createIconSvg } from '../icons';

export function renderDashboardView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const activeMountain = store.getActiveMountain();
  const activeTrail = store.getActiveTrail();
  const activeTrip = store.getActiveTrip();

  // Hero card (Multi-Mountain & Multi-Trip aware, zero hardcoded mountain!)
  const hero = createEl(
    'div',
    'rounded-3xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-slate-900 text-white p-5 sm:p-6 shadow-lg space-y-4'
  );

  const badgeRow = createEl('div', 'flex flex-wrap items-center gap-2');
  badgeRow.appendChild(
    createEl(
      'span',
      'px-2.5 py-1 rounded-full text-xs font-bold bg-white/15 border border-white/20',
      activeMountain ? `${activeMountain.name} • ${activeMountain.province}` : 'Chưa chọn khu vực núi'
    )
  );
  if (activeMountain?.elevationM != null) {
    badgeRow.appendChild(
      createEl('span', 'px-2.5 py-1 rounded-full text-xs font-bold bg-orange-500 text-white font-mono', `Đỉnh ${activeMountain.elevationM}m`)
    );
  }
  if (activeTrip) {
    badgeRow.appendChild(
      createEl('span', 'px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-400/20 text-emerald-100 border border-emerald-300/30', activeTrip.status)
    );
  }
  hero.appendChild(badgeRow);

  const title = createEl(
    'h2',
    'text-xl sm:text-2xl font-extrabold tracking-tight',
    activeTrip?.name ?? 'Chưa có chuyến đi nào được tạo'
  );
  hero.appendChild(title);

  const meta = createEl(
    'p',
    'text-xs sm:text-sm text-emerald-100/90',
    activeTrail
      ? `Tuyến đang chọn: ${activeTrail.name} • ${(activeTrail.distance2dMeters / 1000).toFixed(2)} km • ${activeTrail.segments.length} đoạn`
      : 'Chưa chọn tuyến đường. Hãy vào Trail Hub để nhập GPX/KML/KMZ/GeoJSON hoặc tạo tuyến mới.'
  );
  hero.appendChild(meta);

  const actionGrid = createEl('div', 'grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1');
  const actions: Array<{ label: string; icon: Parameters<typeof createIconSvg>[0]; onClick: () => void }> = [
    { label: 'Bắt đầu GPS Tracker', icon: 'activity', onClick: () => store.setTab('tracker') },
    { label: 'Mở Bản đồ 2D/3D', icon: 'map', onClick: () => store.setTab('map') },
    { label: 'Trail Hub', icon: 'mountain', onClick: () => store.setTab('trails') },
    { label: 'An toàn & SOS', icon: 'shield', onClick: () => store.setTab('safety') }
  ];
  for (const act of actions) {
    const btn = createEl(
      'button',
      'p-3 rounded-2xl bg-white/10 hover:bg-white/20 active:scale-[0.98] transition text-left flex items-center gap-2.5 font-bold text-xs sm:text-sm'
    );
    btn.type = 'button';
    btn.appendChild(createIconSvg(act.icon, 'w-5 h-5 shrink-0'));
    btn.appendChild(createEl('span', '', act.label));
    btn.onclick = act.onClick;
    actionGrid.appendChild(btn);
  }
  hero.appendChild(actionGrid);
  container.appendChild(hero);

  // Summary metrics cards
  const grid = createEl('div', 'grid grid-cols-2 lg:grid-cols-4 gap-3');
  const totalPackGrams = activeTrip
    ? activeTrip.basePackWeightGrams +
      activeTrip.checklist.reduce((sum, i) => sum + (i.packed ? i.qty * i.unitWeight : 0), 0)
    : 0;
  const checkedItems = activeTrip ? activeTrip.checklist.filter((c) => c.checked).length : 0;
  const totalItems = activeTrip ? activeTrip.checklist.length : 0;

  const cards = [
    { title: 'Khu vực Núi', val: String(store.mountains.length), sub: 'Nhấn để quản lý Trail Hub', tab: 'trails' as const },
    { title: 'Tuyến đường (GPX/KML)', val: String(store.trails.length), sub: activeTrail ? `${(activeTrail.distance2dMeters / 1000).toFixed(2)} km đang chọn` : 'Chưa chọn tuyến', tab: 'trails' as const },
    { title: 'Chuyến đi', val: String(store.trips.length), sub: activeTrip ? `Checklist ${checkedItems}/${totalItems} • ${(totalPackGrams / 1000).toFixed(2)}kg` : 'Chưa có chuyến đi', tab: 'trips' as const },
    { title: 'Lịch sử Track đã ghi', val: String(store.completedTracks.length), sub: store.completedTracks[0] ? `Gần nhất: ${(store.completedTracks[0].distanceMeters / 1000).toFixed(2)} km (${formatDurationMs(store.completedTracks[0].movingTimeMs)})` : 'Chưa có lịch sử', tab: 'data' as const }
  ];

  for (const c of cards) {
    const card = createEl(
      'button',
      'surface-card text-left rounded-2xl bg-white dark:bg-slate-900 p-4 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-emerald-500 transition'
    );
    card.type = 'button';
    card.appendChild(createEl('div', 'text-xs font-semibold muted-text text-slate-500 dark:text-slate-400', c.title));
    card.appendChild(createEl('div', 'font-mono text-2xl font-extrabold mt-1 tabular-nums', c.val));
    card.appendChild(createEl('div', 'text-[11px] muted-text text-slate-500 dark:text-slate-400 mt-1 truncate', c.sub));
    card.onclick = () => store.setTab(c.tab);
    grid.appendChild(card);
  }
  container.appendChild(grid);

  // Active Mountain Safety & Access notice (honest verification status)
  if (activeMountain) {
    const infoCard = createEl(
      'div',
      'surface-card rounded-2xl bg-white dark:bg-slate-900 p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2'
    );
    infoCard.appendChild(createEl('h3', 'font-bold text-sm sm:text-base', `Thông tin thực địa: ${activeMountain.name}`));
    infoCard.appendChild(createEl('p', 'text-xs muted-text text-slate-600 dark:text-slate-300', `Tiếp cận / Đăng ký: ${activeMountain.accessInfo || 'Chưa xác minh'}`));
    if (activeMountain.emergencyNotes) {
      infoCard.appendChild(createEl('p', 'text-xs font-semibold text-amber-700 dark:text-amber-300', activeMountain.emergencyNotes));
    }
    infoCard.appendChild(
      createEl(
        'p',
        'text-[11px] muted-text text-slate-500',
        `Nguồn: ${activeMountain.source || 'Chưa xác minh'} • Xác minh: ${activeMountain.verifiedAt || 'Chưa xác minh'}`
      )
    );
    container.appendChild(infoCard);
  }
}

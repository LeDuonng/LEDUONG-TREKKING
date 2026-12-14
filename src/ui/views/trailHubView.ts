import type { AppStore } from '../../core/appStore';
import { createEl } from '../../core/sanitize';
import type { Mountain, Trail } from '../../core/types';
import { buildGeoJson, buildGpxXml, buildKmlXml } from '../../geo/parsers';
import { drawDecimatedElevationChart, renderOfflineRoutePreviewSvg } from '../charts';
import { pickLocalFile } from '../../native/androidIntentBridge';
import { downloadTextFile, openModal, showToast } from '../feedback';
import { createIconSvg } from '../icons';

function openMountainModal(store: AppStore, existing?: Mountain): void {
  let nameIn!: HTMLInputElement;
  let locIn!: HTMLInputElement;
  let provIn!: HTMLInputElement;
  let eleIn!: HTMLInputElement;
  let accessIn!: HTMLInputElement;
  let srcIn!: HTMLInputElement;
  let descIn!: HTMLTextAreaElement;

  openModal({
    title: existing ? `Chỉnh sửa: ${existing.name}` : 'Thêm Khu vực / Núi mới',
    buildBody: (body) => {
      const wrap = createEl('div', 'space-y-3 text-xs');
      const makeField = (label: string, val: string, placeholder = '', type = 'text') => {
        const g = createEl('div');
        g.appendChild(createEl('label', 'block font-bold mb-1', label));
        const input = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm');
        input.type = type;
        input.value = val;
        input.placeholder = placeholder;
        g.appendChild(input);
        wrap.appendChild(g);
        return input;
      };
      nameIn = makeField('Tên núi / khu vực *', existing?.name ?? '', 'VD: Núi Dinh, Núi Chứa Chan, Tà Năng – Phan Dũng');
      locIn = makeField('Địa điểm đầy đủ', existing?.location ?? '', 'VD: Tân Thành, Bà Rịa – Vũng Tàu');
      provIn = makeField('Tỉnh / Thành phố', existing?.province ?? '', 'VD: Bà Rịa – Vũng Tàu');
      eleIn = makeField('Độ cao đỉnh (m) – để trống nếu chưa rõ', existing?.elevationM != null ? String(existing.elevationM) : '', 'VD: 504', 'number');
      accessIn = makeField('Thông tin chốt kiểm soát / tiếp cận', existing?.accessInfo ?? '', 'Chưa xác minh');
      srcIn = makeField('Nguồn dữ liệu', existing?.source ?? 'Người dùng tự nhập');

      const dg = createEl('div');
      dg.appendChild(createEl('label', 'block font-bold mb-1', 'Mô tả / Ghi chú an toàn'));
      descIn = createEl('textarea', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs');
      descIn.rows = 3;
      descIn.value = existing?.description ?? '';
      dg.appendChild(descIn);
      wrap.appendChild(dg);

      body.appendChild(wrap);
    },
    buttons: [
      { text: 'Hủy' },
      {
        text: existing ? 'Lưu thay đổi' : 'Tạo khu vực núi',
        className: 'px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white',
        closeAfter: false,
        onClick: async () => {
          const name = nameIn.value.trim();
          if (!name) {
            showToast('Vui lòng nhập tên núi / khu vực.', 'warning');
            return;
          }
          const eleVal = eleIn.value.trim() !== '' ? Number(eleIn.value) : null;
          await store.upsertMountain({
            id: existing?.id,
            name,
            location: locIn.value.trim() || name,
            province: provIn.value.trim() || 'Chưa xác minh',
            elevationM: eleVal !== null && Number.isFinite(eleVal) ? eleVal : null,
            lat: existing?.lat ?? null,
            lon: existing?.lon ?? null,
            difficulty: existing?.difficulty ?? 'Chưa xác minh',
            season: existing?.season ?? 'Chưa xác minh',
            accessInfo: accessIn.value.trim() || 'Chưa xác minh',
            description: descIn.value.trim(),
            safetyNotes: existing?.safetyNotes ?? '',
            emergencyNotes: existing?.emergencyNotes ?? '',
            source: srcIn.value.trim() || 'Người dùng tự nhập'
          });
          showToast(`Đã lưu khu vực "${name}".`, 'success');
          document.getElementById('app-modal')?.classList.add('hidden');
        }
      }
    ]
  });
}

function renderTrailDetail(host: HTMLElement, store: AppStore, trail: Trail | null): void {
  host.innerHTML = '';
  if (!trail) {
    host.appendChild(createEl('p', 'text-xs muted-text text-center py-8', 'Chọn một tuyến đường hoặc nhập tệp GPX / KML / KMZ / GeoJSON để xem chi tiết.'));
    return;
  }

  const head = createEl('div', 'flex flex-wrap items-start justify-between gap-2');
  const titleWrap = createEl('div', 'min-w-0');
  titleWrap.appendChild(createEl('h3', 'font-extrabold text-base sm:text-lg', trail.name));
  const ptCount = trail.segments.reduce((s, seg) => s + seg.length, 0);
  titleWrap.appendChild(
    createEl(
      'p',
      'text-xs font-mono muted-text text-slate-500 mt-0.5',
      `${(trail.distance2dMeters / 1000).toFixed(2)} km (2D) • ${(trail.distance3dMeters / 1000).toFixed(2)} km (3D) • ${trail.segments.length} đoạn • ${ptCount.toLocaleString('vi-VN')} điểm • ${trail.waypoints.length} waypoint`
    )
  );
  head.appendChild(titleWrap);

  const exportBar = createEl('div', 'flex flex-wrap gap-1.5');
  const expBtns: Array<{ label: string; fn: () => void }> = [
    { label: 'Xuất GPX', fn: () => downloadTextFile(buildGpxXml(trail), `${trail.name.replace(/[^\w-]+/g, '_')}.gpx`, 'application/gpx+xml') },
    { label: 'Xuất KML', fn: () => downloadTextFile(buildKmlXml(trail), `${trail.name.replace(/[^\w-]+/g, '_')}.kml`, 'application/vnd.google-earth.kml+xml') },
    { label: 'Xuất GeoJSON', fn: () => downloadTextFile(buildGeoJson(trail), `${trail.name.replace(/[^\w-]+/g, '_')}.geojson`, 'application/geo+json') }
  ];
  for (const eb of expBtns) {
    const b = createEl('button', 'px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold hover:bg-slate-200 dark:hover:bg-slate-700', eb.label);
    b.type = 'button';
    b.onclick = eb.fn;
    exportBar.appendChild(b);
  }
  const delBtn = createEl('button', 'px-2.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] font-bold', 'Xóa tuyến');
  delBtn.type = 'button';
  delBtn.onclick = async () => {
    await store.deleteTrail(trail.id);
    showToast(`Đã xóa tuyến "${trail.name}".`, 'info');
  };
  exportBar.appendChild(delBtn);
  head.appendChild(exportBar);
  host.appendChild(head);

  // SVG preview (works 100% offline)
  const svgBox = createEl('div', 'mt-3');
  renderOfflineRoutePreviewSvg(svgBox, trail);
  host.appendChild(svgBox);

  // Elevation stats + decimated canvas chart
  const eleMeta = createEl(
    'div',
    'mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs space-y-2'
  );
  if (trail.hasElevation) {
    eleMeta.appendChild(
      createEl(
        'div',
        'font-semibold',
        `Cao độ: ${trail.minEle}m → ${trail.maxEle}m • Tổng lên +${trail.eleGain ?? 0}m / xuống -${trail.eleLoss ?? 0}m`
      )
    );
    eleMeta.appendChild(createEl('div', 'text-[11px] muted-text text-slate-500', trail.elevationSource));
    const canvasWrap = createEl('div', 'w-full');
    const canvas = createEl('canvas', 'w-full');
    canvasWrap.appendChild(canvas);
    eleMeta.appendChild(canvasWrap);
    const eleValues = trail.segments.flat().map((p) => p.ele).filter((e): e is number => e !== null && Number.isFinite(e));
    requestAnimationFrame(() => drawDecimatedElevationChart(canvas, eleValues, '#ea580c'));
  } else {
    eleMeta.appendChild(createEl('div', 'text-amber-700 dark:text-amber-300 font-semibold', 'Tuyến không có dữ liệu độ cao; ứng dụng không tự suy đoán cao độ.'));
  }
  host.appendChild(eleMeta);

  // Source & verification footer
  host.appendChild(
    createEl(
      'div',
      'mt-3 text-[11px] muted-text text-slate-500',
      `Độ khó: ${trail.difficulty} • Nguồn: ${trail.source} • Xác minh: ${trail.verifiedAt ?? 'Chưa xác minh'}`
    )
  );
}

export function renderTrailHubView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const header = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
  const hLeft = createEl('div');
  hLeft.appendChild(createEl('p', 'text-xs font-bold text-emerald-700 dark:text-emerald-400', 'MULTI-MOUNTAIN TRAIL HUB'));
  hLeft.appendChild(createEl('h2', 'text-xl font-extrabold', 'Kho Khu vực Núi & Tuyến đường'));
  header.appendChild(hLeft);

  const hBtns = createEl('div', 'flex flex-wrap gap-2');
  const addMtnBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5');
  addMtnBtn.type = 'button';
  addMtnBtn.appendChild(createIconSvg('plus', 'w-4 h-4'));
  addMtnBtn.appendChild(createEl('span', '', 'Thêm Khu vực / Núi'));
  addMtnBtn.onclick = () => openMountainModal(store);

  const fileIn = createEl('input', 'hidden');
  fileIn.type = 'file';
  fileIn.accept = '*/*';
  fileIn.onchange = async () => {
    const f = fileIn.files?.[0];
    if (!f) return;
    try {
      const trail = await store.importRouteIntoMountain(f, store.getActiveMountain()?.id ?? null);
      const count = trail.segments.reduce((s, seg) => s + seg.length, 0);
      showToast(`Đã nhập tuyến "${trail.name}" (${count.toLocaleString('vi-VN')} điểm, ${trail.segments.length} đoạn).`, 'success');
    } catch (err) {
      showToast((err as Error).message || 'Không thể đọc tệp tuyến.', 'error');
    } finally {
      fileIn.value = '';
    }
  };

  const impBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-extrabold flex items-center gap-1.5');
  impBtn.type = 'button';
  impBtn.appendChild(createIconSvg('upload', 'w-4 h-4'));
  impBtn.appendChild(createEl('span', '', 'Nhập GPX / KML / KMZ / GeoJSON'));
  impBtn.onclick = async () => {
    try {
      const f = await pickLocalFile(['.gpx', '.kml', '.kmz', '.geojson', '.json']);
      if (!f) return;
      const trail = await store.importRouteIntoMountain(f, store.getActiveMountain()?.id ?? null);
      const count = trail.segments.reduce((s, seg) => s + seg.length, 0);
      showToast(`Đã nhập tuyến "${trail.name}" (${count.toLocaleString('vi-VN')} điểm, ${trail.segments.length} đoạn).`, 'success');
    } catch (err) {
      showToast((err as Error).message || 'Không thể đọc tệp tuyến.', 'error');
    }
  };

  hBtns.append(addMtnBtn, impBtn, fileIn);
  header.appendChild(hBtns);
  container.appendChild(header);

  const layout = createEl('div', 'grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-4');

  // Left: Mountains & Trails list
  const leftCol = createEl('div', 'space-y-3');
  const mtnCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5');
  mtnCard.appendChild(createEl('h3', 'font-bold text-sm', `Khu vực Núi (${store.mountains.length})`));

  const activeMtn = store.getActiveMountain();
  if (!store.mountains.length) {
    mtnCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Chưa có khu vực nào. Nhấn "Thêm Khu vực / Núi" hoặc nhập GPX để tạo mới.'));
  } else {
    for (const m of store.mountains) {
      const isSelected = m.id === activeMtn?.id;
      const row = createEl(
        'div',
        `p-3 rounded-xl border transition flex items-center justify-between gap-2 ${
          isSelected
            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500'
            : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
        }`
      );
      const selBtn = createEl('button', 'text-left min-w-0 flex-1');
      selBtn.type = 'button';
      selBtn.appendChild(createEl('div', 'font-bold text-xs sm:text-sm truncate', m.name));
      selBtn.appendChild(
        createEl(
          'div',
          'text-[11px] muted-text text-slate-500 truncate',
          `${m.province}${m.elevationM != null ? ` • ${m.elevationM}m` : ' • Cao độ: Chưa xác minh'}`
        )
      );
      selBtn.onclick = () => void store.selectMountain(m.id);

      const actWrap = createEl('div', 'flex items-center gap-1 shrink-0');
      const editBtn = createEl('button', 'px-2 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700', 'Sửa');
      editBtn.type = 'button';
      editBtn.onclick = () => openMountainModal(store, m);
      const delMtnBtn = createEl('button', 'p-1.5 text-slate-400 hover:text-red-500');
      delMtnBtn.type = 'button';
      delMtnBtn.title = 'Xóa khu vực';
      delMtnBtn.appendChild(createIconSvg('trash', 'w-4 h-4'));
      delMtnBtn.onclick = () => void store.deleteMountain(m.id);
      actWrap.append(editBtn, delMtnBtn);

      row.append(selBtn, actWrap);
      mtnCard.appendChild(row);
    }
  }
  leftCol.appendChild(mtnCard);

  // Trails under active Mountain
  const trlCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5');
  const mtnTrails = activeMtn ? store.trails.filter((t) => t.mountainId === activeMtn.id) : store.trails;
  trlCard.appendChild(createEl('h3', 'font-bold text-sm', `Tuyến đường (${mtnTrails.length})`));

  const activeTrail = store.getActiveTrail();
  if (!mtnTrails.length) {
    trlCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Khu vực này chưa có tuyến đường. Hãy nhập GPX/KML/KMZ/GeoJSON.'));
  } else {
    for (const t of mtnTrails) {
      const isSelected = t.id === activeTrail?.id;
      const btn = createEl(
        'button',
        `w-full text-left p-3 rounded-xl border transition ${
          isSelected
            ? 'bg-orange-50/70 dark:bg-orange-950/30 border-orange-500'
            : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
        }`
      );
      btn.type = 'button';
      btn.appendChild(createEl('div', 'font-bold text-xs sm:text-sm truncate', t.name));
      btn.appendChild(
        createEl(
          'div',
          'font-mono text-[11px] muted-text text-slate-500 mt-0.5',
          `${(t.distance2dMeters / 1000).toFixed(2)} km • ${t.sourceFormat.toUpperCase()} • ${t.segments.length} đoạn`
        )
      );
      btn.onclick = () => void store.selectTrail(t.id);
      trlCard.appendChild(btn);
    }
  }
  leftCol.appendChild(trlCard);

  // Right: Trail detail + preview
  const rightCol = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5');
  renderTrailDetail(rightCol, store, activeTrail);

  layout.append(leftCol, rightCol);
  container.appendChild(layout);
}

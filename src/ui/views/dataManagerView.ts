import type { AppStore } from '../../core/appStore';
import { createEl } from '../../core/sanitize';
import { pickLocalFile } from '../../native/androidIntentBridge';
import { downloadTextFile, showToast } from '../feedback';
import { createIconSvg } from '../icons';

export function renderDataManagerView(container: HTMLElement, store: AppStore): void {
  container.innerHTML = '';

  const header = createEl('div');
  header.appendChild(createEl('p', 'text-xs font-bold text-emerald-700 dark:text-emerald-400', 'DATA MANAGER & V2.6.3 MIGRATION'));
  header.appendChild(createEl('h2', 'text-xl font-extrabold', 'Quản lý Dữ liệu, Backup & Nhập tuyến'));
  header.appendChild(
    createEl(
      'p',
      'text-xs muted-text text-slate-500 mt-1',
      'Hỗ trợ nhập GPX / KML / KMZ / GeoJSON (tối đa 150.000 điểm) và khôi phục nguyên vẹn bản sao lưu JSON từ V2.6.3 hoặc V3.'
    )
  );
  container.appendChild(header);

  const cards = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

  // Card 1: Backup Export / Import (V2.6.3 + V3)
  const backupCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3');
  backupCard.appendChild(createEl('h3', 'font-bold text-base', 'Sao lưu & Khôi phục JSON (V2.6.3 / V3)'));
  backupCard.appendChild(
    createEl(
      'p',
      'text-xs muted-text text-slate-500 leading-relaxed',
      'Khi nhập bản sao lưu, hệ thống tự động tạo snapshot rollback dữ liệu hiện tại trước khi ghi đè.'
    )
  );

  const replaceCheckWrap = createEl('label', 'flex items-center gap-2 text-xs font-semibold cursor-pointer');
  const replaceCheck = createEl('input', 'w-4 h-4 accent-emerald-600');
  replaceCheck.type = 'checkbox';
  replaceCheck.checked = false;
  replaceCheckWrap.append(replaceCheck, createEl('span', '', 'Thay thế toàn bộ dữ liệu hiện có (bỏ chọn để gộp thêm)'));
  backupCard.appendChild(replaceCheckWrap);

  const jsonInput = createEl('input', 'hidden');
  jsonInput.type = 'file';
  jsonInput.accept = '*/*';
  jsonInput.onchange = async () => {
    const file = jsonInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await store.importBackupJsonText(text, replaceCheck.checked);
      showToast(
        `Đã nhập backup ${res.format.toUpperCase()}: ${res.trailsCount} tuyến, ${res.tripsCount} chuyến, ${res.tracksCount} lịch sử.`,
        'success'
      );
    } catch (err) {
      showToast((err as Error).message || 'Không thể nhập tệp sao lưu JSON.', 'error');
    } finally {
      jsonInput.value = '';
    }
  };

  const btnRow = createEl('div', 'flex flex-wrap gap-2 pt-1');
  const exportBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5');
  exportBtn.type = 'button';
  exportBtn.appendChild(createIconSvg('download', 'w-4 h-4'));
  exportBtn.appendChild(createEl('span', '', 'Xuất Backup V3 (.JSON)'));
  exportBtn.onclick = () => {
    const json = store.exportBackupJson();
    downloadTextFile(json, `LeDuongTrekking_V3_Backup_${Date.now()}.json`, 'application/json');
    showToast('Đã xuất bản sao lưu JSON V3!', 'success');
  };

  const importBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5');
  importBtn.type = 'button';
  importBtn.appendChild(createIconSvg('upload', 'w-4 h-4'));
  importBtn.appendChild(createEl('span', '', 'Nhập Backup V2.6.3 / V3'));
  importBtn.onclick = async () => {
    try {
      const file = await pickLocalFile(['.json']);
      if (!file) return;
      const text = await file.text();
      const res = await store.importBackupJsonText(text, replaceCheck.checked);
      showToast(
        `Đã nhập backup ${res.format.toUpperCase()}: ${res.trailsCount} tuyến, ${res.tripsCount} chuyến, ${res.tracksCount} lịch sử.`,
        'success'
      );
    } catch (err) {
      showToast((err as Error).message || 'Không thể nhập tệp sao lưu JSON.', 'error');
    }
  };

  const rollbackBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5');
  rollbackBtn.type = 'button';
  rollbackBtn.appendChild(createIconSvg('rollback', 'w-4 h-4'));
  rollbackBtn.appendChild(createEl('span', '', 'Rollback trước lần nhập gần nhất'));
  rollbackBtn.onclick = async () => {
    const ok = await store.restoreLastRollback();
    showToast(ok ? 'Đã khôi phục dữ liệu về trạng thái trước lần nhập gần nhất.' : 'Chưa có snapshot rollback nào.', ok ? 'success' : 'warning');
  };

  btnRow.append(exportBtn, importBtn, rollbackBtn, jsonInput);
  backupCard.appendChild(btnRow);

  // Card 2: Route Import & Data Packs + DB Stats
  const packCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3');
  packCard.appendChild(createEl('h3', 'font-bold text-base', 'Nhập tuyến đường & Gói dữ liệu khu vực'));

  const routeIn = createEl('input', 'hidden');
  routeIn.type = 'file';
  routeIn.accept = '*/*';
  routeIn.onchange = async () => {
    const file = routeIn.files?.[0];
    if (!file) return;
    try {
      const trail = await store.importRouteIntoMountain(file, store.getActiveMountain()?.id ?? null);
      showToast(`Đã nhập "${trail.name}" (${trail.sourceFormat.toUpperCase()}).`, 'success');
    } catch (err) {
      showToast((err as Error).message || 'Lỗi nhập tệp tuyến.', 'error');
    } finally {
      routeIn.value = '';
    }
  };

  const routeBtn = createEl('button', 'w-full py-2.5 px-3 rounded-xl bg-orange-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5');
  routeBtn.type = 'button';
  routeBtn.appendChild(createIconSvg('fileUp', 'w-4 h-4'));
  routeBtn.appendChild(createEl('span', '', 'Nhập tệp GPX / KML / KMZ / GeoJSON'));
  routeBtn.onclick = async () => {
    try {
      const file = await pickLocalFile(['.gpx', '.kml', '.kmz', '.geojson', '.json']);
      if (!file) return;
      const trail = await store.importRouteIntoMountain(file, store.getActiveMountain()?.id ?? null);
      showToast(`Đã nhập "${trail.name}" (${trail.sourceFormat.toUpperCase()}).`, 'success');
    } catch (err) {
      showToast((err as Error).message || 'Lỗi nhập tệp tuyến.', 'error');
    }
  };

  const dataNote = createEl('p', 'rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 text-[11px] leading-relaxed text-slate-500', 'Không đính kèm GPX hoặc dữ liệu địa điểm chưa xác minh. Hãy tạo Mountain mới hoặc nhập tuyến GPX/KML/KMZ/GeoJSON do bạn có nguồn tin cậy.');

  const statsBox = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono text-[11px] space-y-1', 'Đang thống kê cơ sở dữ liệu...');
  void store.getStorageStats().then((st) => {
    statsBox.textContent = '';
    const rows = [
      `DB Schema Version: v${st.dbVersion} (${st.migrationsCount} migration đã áp dụng)`,
      `Khu vực Núi: ${st.mountainsCount} • Tuyến đường: ${st.trailsCount} • Chuyến đi: ${st.tripsCount}`,
      `Track đã hoàn thành: ${st.completedTracksCount} • Mẫu GPS thô: ${st.gpsRawSamplesCount}`,
      `Dung lượng sử dụng ước tính: ${st.estimatedBytes != null ? `${(st.estimatedBytes / 1048576).toFixed(2)} MB` : 'Không xác định'}`
    ];
    for (const r of rows) statsBox.appendChild(createEl('div', '', r));
  });

  packCard.append(routeIn, routeBtn, dataNote, statsBox);
  cards.append(backupCard, packCard);
  container.appendChild(cards);
}

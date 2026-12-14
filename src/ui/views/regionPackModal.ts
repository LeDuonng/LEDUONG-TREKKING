import type { AppStore } from '../../core/appStore';
import { createEl } from '../../core/sanitize';
import type { UnifiedMapEngine } from '../../map/mapEngine';
import type { RegionPackManager } from '../../map/regionPackManager';
import type { RegionPackFileEntry, RegionPackManifest } from '../../map/regionPackTypes';
import { computeCorridorBbox, estimatePackTilesAndSize } from '../../map/terrainMath';
import { pickLocalFile } from '../../native/androidIntentBridge';
import { openModal, showToast } from '../feedback';

export function openRegionPackManagerModal(
  store: AppStore,
  packManager: RegionPackManager,
  mapEngine: UnifiedMapEngine,
  onChanged: () => void
): void {
  const renderModalBody = async (body: HTMLElement) => {
    body.innerHTML = '';
    const packs = await packManager.listInstalledPacks();

    // 1. Installed Packs List
    const listWrap = createEl('div', 'space-y-2');
    listWrap.appendChild(createEl('h4', 'font-bold text-xs uppercase tracking-wide text-slate-500', `Region Pack đã cài (${packs.length})`));

    if (!packs.length) {
      listWrap.appendChild(
        createEl(
          'p',
          'text-xs text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60',
          'Chưa có Region Pack offline nào. Bạn có thể nạp tệp .pmtiles cục bộ hoặc tải từ URL manifest tự host (Cloudflare R2 / Netlify).'
        )
      );
    } else {
      for (const p of packs) {
        const card = createEl('div', 'p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 space-y-1.5 text-xs');
        const head = createEl('div', 'flex items-center justify-between gap-2');
        head.appendChild(createEl('strong', 'truncate', `${p.manifest.name} (v${p.manifest.version})`));
        const badge = createEl(
          'span',
          `px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
            p.status === 'complete' && p.verifiedSha256
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
          }`,
          p.status === 'complete' ? 'SHA-256 OK' : p.status.toUpperCase()
        );
        head.appendChild(badge);
        card.appendChild(head);

        card.appendChild(
          createEl(
            'div',
            'font-mono text-[11px] text-slate-500',
            `${(p.bytesOnDisk / 1024).toFixed(1)} KB • ${p.storageBackend.toUpperCase()} • BBox [${p.manifest.bbox.join(', ')}]`
          )
        );
        card.appendChild(
          createEl(
            'div',
            'text-[11px] text-slate-500',
            `Nguồn: ${p.manifest.source} • Giấy phép: ${p.manifest.license} • Ngày: ${p.manifest.dataDate}`
          )
        );

        const acts = createEl('div', 'flex gap-2 pt-1');
        const verifyBtn = createEl('button', 'px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold', 'Kiểm tra toàn vẹn');
        verifyBtn.type = 'button';
        verifyBtn.onclick = async () => {
          const updated = await packManager.verifyPackIntegrity(p.manifest.id);
          showToast(
            updated?.verifiedSha256 ? 'Kiểm tra SHA-256 & tệp hợp lệ.' : `Phát hiện thiếu/lỗi tệp: ${updated?.missingFiles.join(', ') || 'SHA-256 mismatch'}`,
            updated?.verifiedSha256 ? 'success' : 'error'
          );
          await renderModalBody(body);
        };

        const delBtn = createEl('button', 'px-2.5 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold', 'Xóa gói');
        delBtn.type = 'button';
        delBtn.onclick = async () => {
          await packManager.deletePack(p.manifest.id);
          await mapEngine.refreshPacksAndLayers();
          onChanged();
          showToast(`Đã xóa Region Pack "${p.manifest.name}".`, 'info');
          await renderModalBody(body);
        };
        acts.append(verifyBtn, delBtn);
        card.appendChild(acts);
        listWrap.appendChild(card);
      }
    }
    body.appendChild(listWrap);

    // 2. Import Local PMTiles File
    const impBox = createEl('div', 'p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs');
    impBox.appendChild(createEl('h4', 'font-bold text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-400', 'Nạp tệp PMTiles cục bộ'));

    const nameIn = createEl('input', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5');
    nameIn.placeholder = 'Tên Region Pack (VD: Vietnam Offline Topo)';
    const kindSel = createEl('select', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5');
    for (const [val, lbl] of [['raster', 'Raster Base Map (.pmtiles)'], ['dem', 'DEM Terrarium 3D (.pmtiles)'], ['vector', 'Vector Tiles (.pmtiles)'], ['contour', 'Contour Lines (.pmtiles)']] as const) {
      const o = createEl('option', '', lbl);
      o.value = val;
      kindSel.appendChild(o);
    }
    const srcIn = createEl('input', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5');
    srcIn.placeholder = 'Nguồn & Giấy phép (VD: nguồn dữ liệu / giấy phép)';
    const trailForBbox = store.getActiveTrail();
    const requiredCoverageBbox = trailForBbox ? computeCorridorBbox(trailForBbox.segments, 2500) : null;
    const coverageHint = createEl('p', 'text-[11px] text-slate-500', requiredCoverageBbox
      ? `Phạm vi thực tế sẽ đọc từ PMTiles header; cần bao phủ tuyến GPX đang chọn (${requiredCoverageBbox.map((value) => value.toFixed(5)).join(', ')}).`
      : 'Phạm vi địa lý được đọc trực tiếp từ PMTiles header, không nhập thủ công.');
    const demEncodingSel = createEl('select', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5');
    for (const [value, label] of [['terrarium', 'DEM encoding: Terrarium RGB'], ['mapbox', 'DEM encoding: Mapbox RGB']] as const) {
      const option = createEl('option', '', label); option.value = value; demEncodingSel.appendChild(option);
    }

    const pmInput = createEl('input', 'hidden');
    pmInput.type = 'file';
    pmInput.accept = '*/*';
    pmInput.onchange = async () => {
      const file = pmInput.files?.[0];
      if (!file) return;
      try {
        const installed = await packManager.installLocalPmtilesFile({
          file,
          name: nameIn.value.trim() || file.name,
          kind: kindSel.value as RegionPackFileEntry['kind'],
          coverageBbox: requiredCoverageBbox ?? undefined,
          source: srcIn.value.trim() || 'Tệp PMTiles cục bộ',
          license: srcIn.value.trim() || 'Người dùng tự cung cấp',
          attribution: srcIn.value.trim() || 'Local PMTiles',
          demEncoding: demEncodingSel.value as 'terrarium' | 'mapbox'
        });
        await mapEngine.refreshPacksAndLayers();
        onChanged();
        showToast(`Đã cài Region Pack "${installed.manifest.name}" (${(installed.bytesOnDisk / 1024).toFixed(1)} KB).`, 'success');
        await renderModalBody(body);
      } catch (err) {
        showToast((err as Error).message || 'Không thể cài đặt tệp PMTiles.', 'error');
      } finally {
        pmInput.value = '';
      }
    };

    const pmBtn = createEl('button', 'w-full py-2 rounded-xl bg-emerald-600 text-white font-bold', 'Chọn tệp .pmtiles từ máy');
    pmBtn.type = 'button';
    pmBtn.onclick = async () => {
      try {
        const file = await pickLocalFile(['.pmtiles']);
        if (!file) return;
        const installed = await packManager.installLocalPmtilesFile({
          file,
          name: nameIn.value.trim() || file.name,
          kind: kindSel.value as RegionPackFileEntry['kind'],
          coverageBbox: requiredCoverageBbox ?? undefined,
          source: srcIn.value.trim() || 'Tệp PMTiles cục bộ',
          license: srcIn.value.trim() || 'Người dùng tự cung cấp',
          attribution: srcIn.value.trim() || 'Local PMTiles',
          demEncoding: demEncodingSel.value as 'terrarium' | 'mapbox'
        });
        await mapEngine.refreshPacksAndLayers();
        onChanged();
        showToast(`Đã cài Region Pack "${installed.manifest.name}" (${(installed.bytesOnDisk / 1024).toFixed(1)} KB).`, 'success');
        await renderModalBody(body);
      } catch (err) {
        showToast((err as Error).message || 'Không thể cài đặt tệp PMTiles.', 'error');
      }
    };
    kindSel.onchange = () => { demEncodingSel.hidden = kindSel.value !== 'dem'; };
    demEncodingSel.hidden = kindSel.value !== 'dem';
    impBox.append(nameIn, kindSel, demEncodingSel, srcIn, coverageHint, pmInput, pmBtn);
    body.appendChild(impBox);

    // 3. Download from Self-hosted Manifest URL + Estimator
    const dlBox = createEl('div', 'p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs');
    dlBox.appendChild(createEl('h4', 'font-bold text-xs uppercase tracking-wide text-blue-700 dark:text-blue-400', 'Tải Region Pack từ Host riêng (R2 / Netlify)'));

    const estimateBboxIn = createEl('input', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-[11px]');
    estimateBboxIn.placeholder = 'BBox: minLon, minLat, maxLon, maxLat';
    const selectedTrailForEstimate = store.getActiveTrail();
    const routeBboxForEstimate = selectedTrailForEstimate ? computeCorridorBbox(selectedTrailForEstimate.segments, 2000) : null;
    if (routeBboxForEstimate) estimateBboxIn.value = routeBboxForEstimate.join(', ');
    const estimateText = createEl('div', 'font-mono text-[11px] text-slate-500', 'Chọn tuyến GPX hoặc nhập BBox để tính ước lượng.');
    const updateEstimate = () => {
      const values = estimateBboxIn.value.split(',').map((part) => Number(part.trim()));
      if (values.length !== 4 || !values.every(Number.isFinite)) { estimateText.textContent = 'Chọn tuyến GPX hoặc nhập BBox hợp lệ để ước lượng.'; return; }
      const [minLon, minLat, maxLon, maxLat] = values;
      if (minLon! < -180 || maxLon! > 180 || minLat! < -90 || maxLat! > 90 || minLon! >= maxLon! || minLat! >= maxLat!) { estimateText.textContent = 'BBox không hợp lệ.'; return; }
      const estimate = estimatePackTilesAndSize([minLon!, minLat!, maxLon!, maxLat!], 12, 15, 28);
      estimateText.textContent = `Ước tính z12–15: ~${estimate.tileCount} tile (~${(estimate.estimatedBytes / 1048576).toFixed(1)} MB). Đây là ước lượng, không phải dữ liệu đã tải.`;
    };
    estimateBboxIn.addEventListener('input', updateEstimate);
    updateEstimate();
    dlBox.append(estimateBboxIn, estimateText);

    const urlIn = createEl('input', 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-[11px]');
    urlIn.placeholder = 'https://your-r2-or-netlify-host/pack_manifest.json';
    const progText = createEl('div', 'font-mono text-[11px] text-slate-500', '');
    let activeDownloadingPackId: string | null = null;

    const dlBtns = createEl('div', 'flex gap-2');
    const startDlBtn = createEl('button', 'flex-1 py-2 rounded-xl bg-blue-600 text-white font-bold', 'Tải / Tiếp tục');
    startDlBtn.type = 'button';
    const pauseDlBtn = createEl('button', 'px-3 py-2 rounded-xl bg-amber-500 text-white font-bold', 'Tạm dừng');
    pauseDlBtn.type = 'button';

    startDlBtn.onclick = async () => {
      const url = urlIn.value.trim();
      if (!url) {
        showToast('Nhập URL manifest JSON tự host để tải.', 'warning');
        return;
      }
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = (await res.json()) as RegionPackManifest;
        activeDownloadingPackId = manifest.id;
        await packManager.downloadPackFromManifest(manifest, (st) => {
          progText.textContent = `${st.status}: ${st.currentFile} (${(st.bytesDownloaded / 1024).toFixed(1)} / ${(st.totalBytes / 1024).toFixed(1)} KB)`;
        });
        await mapEngine.refreshPacksAndLayers();
        onChanged();
        showToast(`Đã tải & xác minh SHA-256 cho gói "${manifest.name}".`, 'success');
        await renderModalBody(body);
      } catch (err) {
        if ((err as Error).message === 'DOWNLOAD_PAUSED') {
          showToast('Đã tạm dừng tải gói bản đồ (có thể bấm Tải / Tiếp tục sau).', 'info');
        } else {
          showToast((err as Error).message || 'Tải Region Pack thất bại.', 'error');
        }
      }
    };
    pauseDlBtn.onclick = () => {
      if (activeDownloadingPackId) packManager.pauseDownload(activeDownloadingPackId);
    };

    dlBtns.append(startDlBtn, pauseDlBtn);
    dlBox.append(urlIn, progText, dlBtns);
    body.appendChild(dlBox);
  };

  openModal({
    title: 'Quản lý Region Pack Offline',
    buildBody: (body) => {
      void renderModalBody(body);
    },
    buttons: [{ text: 'Đóng' }]
  });
}

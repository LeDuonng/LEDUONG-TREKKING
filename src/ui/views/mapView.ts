import type { AppStore } from '../../core/appStore';
import { createEl, formatDurationMs } from '../../core/sanitize';
import { parseGeoJsonText } from '../../geo/parsers';
import { UnifiedMapEngine, type FlythroughHudState, type TerrainInspectReport } from '../../map/mapEngine';
import { RegionPackManager } from '../../map/regionPackManager';
import type { CameraFollowMode, FlythroughCameraMode, QualityMode } from '../../map/regionPackTypes';
import { pickLocalFile } from '../../native/androidIntentBridge';
import { openModal, showToast } from '../feedback';
import { createIconSvg } from '../icons';
import { openRegionPackManagerModal } from './regionPackModal';

export class MapWorkspaceController {
  readonly packManager: RegionPackManager;
  readonly engine: UnifiedMapEngine;

  private mountedHost: HTMLElement | null = null;
  private isFullscreen = false;
  private hudVisibleInFullscreen = true;
  private showLayerDrawer = false;
  private showTerrainPanel = false;
  private gpsWatchId: number | null = null;
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private keepAwake = false;

  // Live HUD elements updated at <=5Hz without full view teardown
  private flyStatusEl: HTMLElement | null = null;
  private flyScrubberEl: HTMLInputElement | null = null;
  private flyEleEl: HTMLElement | null = null;
  private terrainInfoEl: HTMLElement | null = null;
  private measureInfoEl: HTMLElement | null = null;
  private fsHudOverlayEl: HTMLElement | null = null;
  private fsHudStatsEl: HTMLElement | null = null;
  private gpsStatusBadgeEl: HTMLElement | null = null;

  constructor(private readonly store: AppStore) {
    this.packManager = new RegionPackManager(store.db);
    this.engine = new UnifiedMapEngine(this.packManager);

    this.engine.perf.bindCallbacks({
      onLowBatteryRecommend: (pct) => {
        showToast(`Pin còn ${pct}%. Đề nghị chuyển chất lượng 3D sang "Smooth" hoặc tắt 3D để tiết kiệm pin.`, 'warning');
      },
      onAdaptiveDownshift: () => {
        showToast('Adaptive Auto đã hạ chất lượng 3D xuống Smooth để giữ FPS ổn định.', 'info');
      }
    });

    this.engine.setCallbacks({
      onFlyHud: (st) => this.updateFlyHud(st),
      onTerrainTap: (rep) => this.updateTerrainInfo(rep),
      onMeasureChange: () => this.updateMeasureInfo(),
      onContextEvent: (lost) => {
        showToast(lost ? 'WebGL Context bị mất; đang tạm dừng 3D để khôi phục.' : 'WebGL Context đã khôi phục.', lost ? 'warning' : 'success');
      }
    });
  }

  private updateFlyHud(st: FlythroughHudState): void {
    if (this.flyStatusEl) {
      this.flyStatusEl.textContent = `${st.status.toUpperCase()} • ${Math.round(st.progress * 100)}% • Đoạn ${st.segmentIndex + 1}/${Math.max(1, st.totalSegments)} (${(st.distanceTraveledM / 1000).toFixed(2)}/${(st.totalDistanceM / 1000).toFixed(2)} km)`;
    }
    if (this.flyScrubberEl) {
      this.flyScrubberEl.value = String(Math.round(st.progress * 1000));
    }
    if (this.flyEleEl) {
      this.flyEleEl.textContent = st.eleM !== null ? `${Math.round(st.eleM)}m (GPX)` : '--m';
    }
  }

  private updateTerrainInfo(rep: TerrainInspectReport): void {
    if (!this.terrainInfoEl) return;
    this.terrainInfoEl.textContent = '';
    this.terrainInfoEl.appendChild(createEl('div', 'font-mono font-bold', `Tọa độ: ${rep.lat.toFixed(6)}, ${rep.lon.toFixed(6)}`));
    this.terrainInfoEl.appendChild(
      createEl(
        'div',
        '',
        rep.demEleM !== null
          ? `Độ cao DEM local: ${rep.demEleM} m (${rep.demSource})`
          : `Độ cao DEM local: Chưa có dữ liệu (${rep.demSource})`
      )
    );
    this.terrainInfoEl.appendChild(
      createEl(
        'div',
        '',
        rep.slopeDegrees !== null
          ? `Độ dốc: ${rep.slopeDegrees}° (${rep.slopePercent}%) • Hướng sườn: ${rep.aspectCardinal} (${rep.aspectDegrees}°)`
          : 'Độ dốc / Hướng sườn: Cần Region Pack DEM local để tính.'
      )
    );
  }

  private updateMeasureInfo(): void {
    if (!this.measureInfoEl) return;
    const sum = this.engine.getMeasurementSummary();
    this.measureInfoEl.textContent =
      sum.pointsCount < 2
        ? `Chạm bản đồ để đo khoảng cách (${sum.pointsCount} điểm đã chọn).`
        : `${sum.pointsCount} điểm • ${(sum.distance2dMeters / 1000).toFixed(2)} km (2D) • ${(sum.distance3dMeters / 1000).toFixed(2)} km (3D)${sum.eleGainM != null ? ` • DEM +${sum.eleGainM}m / -${sum.eleLossM}m` : ''}`;
  }

  private async updateFullscreenHud(): Promise<void> {
    if (!this.fsHudStatsEl) return;
    const trail = this.store.getActiveTrail();
    const remaining = this.engine.getRemainingDistanceFromGpsMeters();
    const gps = this.engine.liveGps;
    const bat = await this.engine.perf.checkBatteryStatus();

    const speedKmh = gps?.speedMs != null && gps.speedMs >= 0 ? gps.speedMs * 3.6 : null;
    const paceMinKm = speedKmh && speedKmh > 0.5 ? 60 / speedKmh : null;
    const etaMs = remaining !== null && speedKmh && speedKmh > 0.5 ? (remaining / 1000 / speedKmh) * 3600000 : null;

    this.fsHudStatsEl.textContent = '';
    const items: Array<[string, string]> = [
      ['Tuyến', trail ? `${(trail.distance2dMeters / 1000).toFixed(2)} km` : '--'],
      ['Còn lại', remaining !== null ? `${(remaining / 1000).toFixed(2)} km` : '--'],
      ['Cao độ GPS', gps?.altitude != null ? `${Math.round(gps.altitude)}m` : '--'],
      ['Tốc độ', speedKmh !== null ? `${speedKmh.toFixed(1)} km/h` : '--'],
      ['Pace', paceMinKm !== null ? `${paceMinKm.toFixed(1)} p/km` : '--'],
      ['ETA ước tính', etaMs !== null ? formatDurationMs(etaMs) : '--'],
      ['Sai số GPS', gps?.accuracy != null ? `±${Math.round(gps.accuracy)}m` : 'Chưa có GPS'],
      ['Pin', bat.levelPct !== null ? `${bat.levelPct}%` : '--']
    ];
    for (const [k, v] of items) {
      const box = createEl('div', 'px-2.5 py-1.5 rounded-xl bg-slate-900/80 text-white');
      box.appendChild(createEl('div', 'text-[10px] text-slate-300', k));
      box.appendChild(createEl('div', 'font-mono text-xs font-extrabold tabular-nums', v));
      this.fsHudStatsEl.appendChild(box);
    }
  }

  private locateRealGps(): void {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !window.isSecureContext) {
      showToast('Trình duyệt không hỗ trợ GPS hoặc đang chạy ở ngữ cảnh không bảo mật.', 'warning');
      return;
    }
    showToast('Đang dò tín hiệu GPS thật...', 'info');
    if (this.gpsWatchId === null) {
      this.gpsWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.engine.updateRealGps({
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            altitude: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            heading: pos.coords.heading,
            speedMs: pos.coords.speed,
            timestamp: pos.timestamp || Date.now(),
            sourceLabel: 'gnss'
          });
          if (this.gpsStatusBadgeEl) {
            this.gpsStatusBadgeEl.textContent = `GPS ±${Math.round(pos.coords.accuracy)}m`;
          }
          void this.updateFullscreenHud();
        },
        (err) => {
          if (this.gpsStatusBadgeEl) this.gpsStatusBadgeEl.textContent = err.code === 1 ? 'GPS Bị chặn' : 'GPS Chưa có tín hiệu';
          showToast('Chưa lấy được tín hiệu vệ tinh GPS.', 'warning');
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 }
      );
    }
  }

  private async toggleWakeLock(): Promise<void> {
    if (!('wakeLock' in navigator)) {
      showToast('Thiết bị không hỗ trợ Wake Lock.', 'warning');
      return;
    }
    if (this.keepAwake && this.wakeLockSentinel) {
      this.keepAwake = false;
      await this.wakeLockSentinel.release();
      this.wakeLockSentinel = null;
      showToast('Đã tắt giữ sáng màn hình.', 'info');
      return;
    }
    try {
      this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      this.keepAwake = true;
      showToast('Đã bật giữ sáng màn hình.', 'success');
    } catch {
      showToast('Không thể giữ sáng màn hình lúc này.', 'warning');
    }
  }

  render(container: HTMLElement): void {
    container.innerHTML = '';

    // 1. Top Control Bar
    const bar = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2');
    const leftBtns = createEl('div', 'flex flex-wrap items-center gap-1.5');

    const btn2d3d = createEl(
      'button',
      `px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
        this.engine.is3D ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
      }`,
      this.engine.is3D ? '3D Địa hình (Bật)' : '2D Chuẩn'
    );
    btn2d3d.type = 'button';
    btn2d3d.onclick = () => {
      this.engine.toggle3D(!this.engine.is3D);
      btn2d3d.textContent = this.engine.is3D ? '3D Địa hình (Bật)' : '2D Chuẩn';
      btn2d3d.className = `px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 ${
        this.engine.is3D ? 'bg-indigo-600 text-white' : 'bg-slate-100 dark:bg-slate-800'
      }`;
    };

    const camSel = createEl('select', 'px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold');
    for (const [val, lbl] of [
      ['free', 'Camera Tự do'],
      ['followMe', 'Follow Me'],
      ['followDirection', 'Follow Direction'],
      ['headingUp', 'Heading Up'],
      ['northUp', 'North Up'],
      ['lookAhead', 'Look Ahead']
    ] as const) {
      const o = createEl('option', '', lbl);
      o.value = val;
      if (this.engine.cameraMode === val) o.selected = true;
      camSel.appendChild(o);
    }
    camSel.onchange = () => this.engine.setCameraMode(camSel.value as CameraFollowMode);

    const recenterBtn = createEl('button', 'px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold', 'Về tâm');
    recenterBtn.type = 'button';
    recenterBtn.onclick = () => this.engine.recenter();

    const gpsBtn = createEl('button', 'px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1');
    gpsBtn.type = 'button';
    gpsBtn.appendChild(createIconSvg('crosshair', 'w-3.5 h-3.5'));
    this.gpsStatusBadgeEl = createEl('span', '', this.engine.liveGps ? `GPS ±${Math.round(this.engine.liveGps.accuracy ?? 0)}m` : 'Định vị GPS');
    gpsBtn.appendChild(this.gpsStatusBadgeEl);
    gpsBtn.onclick = () => this.locateRealGps();

    leftBtns.append(btn2d3d, camSel, recenterBtn, gpsBtn);

    const rightBtns = createEl('div', 'flex flex-wrap items-center gap-1.5');
    const packBtn = createEl('button', 'px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold flex items-center gap-1');
    packBtn.type = 'button';
    packBtn.appendChild(createIconSvg('pack', 'w-3.5 h-3.5'));
    packBtn.appendChild(createEl('span', '', 'Region Packs'));
    packBtn.onclick = () => openRegionPackManagerModal(this.store, this.packManager, this.engine, () => this.render(container));

    const layerBtn = createEl('button', 'px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1');
    layerBtn.type = 'button';
    layerBtn.appendChild(createIconSvg('layers', 'w-3.5 h-3.5'));
    layerBtn.appendChild(createEl('span', '', 'Lớp (16)'));
    layerBtn.onclick = () => {
      this.showLayerDrawer = !this.showLayerDrawer;
      this.renderSidePanels(sideHost);
    };

    const toolBtn = createEl('button', 'px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1');
    toolBtn.type = 'button';
    toolBtn.appendChild(createIconSvg('ruler', 'w-3.5 h-3.5'));
    toolBtn.appendChild(createEl('span', '', 'Địa hình'));
    toolBtn.onclick = () => {
      this.showTerrainPanel = !this.showTerrainPanel;
      this.renderSidePanels(sideHost);
    };

    const qualSel = createEl('select', 'px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold');
    for (const [val, lbl] of [
      ['smooth', '3D: Smooth'],
      ['balanced', '3D: Balanced'],
      ['high', '3D: High'],
      ['adaptive', '3D: Adaptive']
    ] as const) {
      const o = createEl('option', '', lbl);
      o.value = val;
      if (this.engine.perf.getMode() === val) o.selected = true;
      qualSel.appendChild(o);
    }
    qualSel.onchange = () => void this.engine.setQualityMode(qualSel.value as QualityMode);

    const fsBtn = createEl('button', 'px-3 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold flex items-center gap-1');
    fsBtn.type = 'button';
    fsBtn.appendChild(createIconSvg('maximize', 'w-3.5 h-3.5'));
    fsBtn.appendChild(createEl('span', '', 'Toàn màn hình'));
    fsBtn.onclick = () => this.toggleFullscreen(mapShell);

    rightBtns.append(packBtn, layerBtn, toolBtn, qualSel, fsBtn);
    bar.append(leftBtns, rightBtns);
    container.appendChild(bar);

    // 2. Map Viewport Shell (supports Fullscreen 2D & 3D)
    const mapShell = createEl('div', 'relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900');
    mapShell.style.height = 'min(62vh, 560px)';
    mapShell.style.minHeight = '380px';

    const mapCanvasHost = createEl('div', 'w-full h-full');
    mapCanvasHost.id = 'v3-map-canvas';
    mapShell.appendChild(mapCanvasHost);

    // Fullscreen Floating HUD
    const fsHud = createEl('div', 'hidden absolute inset-x-3 bottom-3 z-20 space-y-2 pointer-events-none');
    this.fsHudOverlayEl = fsHud;
    const fsTopRow = createEl('div', 'flex justify-between items-center pointer-events-auto');
    const toggleHudBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-slate-950/85 text-white text-xs font-bold', 'Ẩn/Hiện HUD');
    toggleHudBtn.type = 'button';
    toggleHudBtn.onclick = () => {
      this.hudVisibleInFullscreen = !this.hudVisibleInFullscreen;
      this.fsHudStatsEl?.classList.toggle('hidden', !this.hudVisibleInFullscreen);
    };
    const wakeBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-amber-600/90 text-white text-xs font-bold', 'Giữ sáng màn hình');
    wakeBtn.type = 'button';
    wakeBtn.onclick = () => void this.toggleWakeLock();
    const exitFsBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold', 'Thoát Toàn màn hình');
    exitFsBtn.type = 'button';
    exitFsBtn.onclick = () => this.toggleFullscreen(mapShell);
    fsTopRow.append(toggleHudBtn, wakeBtn, exitFsBtn);

    const fsStats = createEl('div', 'grid grid-cols-2 sm:grid-cols-4 gap-1.5 pointer-events-auto');
    this.fsHudStatsEl = fsStats;
    fsHud.append(fsTopRow, fsStats);
    mapShell.appendChild(fsHud);
    container.appendChild(mapShell);

    // 3. Flythrough 3D Control Bar
    const flyCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5');
    const flyTop = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
    const flyBtns = createEl('div', 'flex flex-wrap items-center gap-1.5');

    const playBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-orange-600 text-white text-xs font-extrabold', 'Phát Flythrough');
    playBtn.type = 'button';
    playBtn.onclick = () => this.engine.startFlythrough();
    const pauseBtn = createEl('button', 'px-2.5 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-bold', 'Tạm dừng');
    pauseBtn.type = 'button';
    pauseBtn.onclick = () => this.engine.pauseFlythrough();
    const stopBtn = createEl('button', 'px-2.5 py-1.5 rounded-xl bg-slate-700 text-white text-xs font-bold', 'Dừng');
    stopBtn.type = 'button';
    stopBtn.onclick = () => this.engine.stopFlythrough();
    const backBtn = createEl('button', 'px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold', '-10%');
    backBtn.type = 'button';
    backBtn.onclick = () => this.engine.seekDelta(-0.1);
    const fwdBtn = createEl('button', 'px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold', '+10%');
    fwdBtn.type = 'button';
    fwdBtn.onclick = () => this.engine.seekDelta(0.1);

    const speedSel = createEl('select', 'px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-mono font-bold');
    for (const sp of [0.25, 0.5, 1, 2, 4, 8]) {
      const o = createEl('option', '', `${sp}x`);
      o.value = String(sp);
      if (sp === 1) o.selected = true;
      speedSel.appendChild(o);
    }
    const custOpt = createEl('option', '', 'Tùy chỉnh...');
    custOpt.value = 'custom';
    speedSel.appendChild(custOpt);
    speedSel.onchange = () => {
      if (speedSel.value === 'custom') {
        let mpsIn!: HTMLInputElement;
        openModal({
          title: 'Tốc độ bay tùy chỉnh (m/giây)',
          buildBody: (b) => {
            mpsIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
            mpsIn.type = 'number';
            mpsIn.value = '150';
            b.appendChild(mpsIn);
          },
          buttons: [
            { text: 'Hủy' },
            {
              text: 'Áp dụng',
              className: 'px-4 py-2 rounded-xl text-xs font-bold bg-orange-600 text-white',
              onClick: () => this.engine.setFlythroughSpeed(1, Math.max(10, Number(mpsIn.value) || 100))
            }
          ]
        });
      } else {
        this.engine.setFlythroughSpeed(Number(speedSel.value));
      }
    };

    const flyCamSel = createEl('select', 'px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold');
    for (const [v, l] of [
      ['trail', 'Trail Following'],
      ['aerial', 'Aerial Overview'],
      ['topdown', 'Top Down'],
      ['orbit', 'Summit Orbit'],
      ['low', 'Low Altitude']
    ] as const) {
      const o = createEl('option', '', l);
      o.value = v;
      flyCamSel.appendChild(o);
    }
    flyCamSel.onchange = () => this.engine.setFlythroughCameraMode(flyCamSel.value as FlythroughCameraMode);

    const segSel = createEl('select', 'px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold');
    const allSegOpt = createEl('option', '', 'Tất cả đoạn GPX');
    allSegOpt.value = 'all';
    segSel.appendChild(allSegOpt);
    const trail = this.store.getActiveTrail();
    (trail?.segments ?? []).forEach((_, idx) => {
      const o = createEl('option', '', `Đoạn #${idx + 1}`);
      o.value = String(idx);
      segSel.appendChild(o);
    });
    segSel.onchange = () => this.engine.setFlythroughSegmentFilter(segSel.value === 'all' ? null : Number(segSel.value));

    flyBtns.append(playBtn, pauseBtn, stopBtn, backBtn, fwdBtn, speedSel, flyCamSel, segSel);
    this.flyEleEl = createEl('span', 'font-mono text-xs font-bold text-orange-600', '--m');
    flyTop.append(flyBtns, this.flyEleEl);

    const scrubber = createEl('input', 'w-full accent-orange-600');
    scrubber.type = 'range';
    scrubber.min = '0';
    scrubber.max = '1000';
    scrubber.value = '0';
    scrubber.oninput = () => this.engine.seekFlythrough(Number(scrubber.value) / 1000);
    this.flyScrubberEl = scrubber;

    this.flyStatusEl = createEl('div', 'font-mono text-[11px] text-slate-500', 'Sẵn sàng bay dọc tuyến (hỗ trợ đa đoạn GPX).');
    flyCard.append(flyTop, scrubber, this.flyStatusEl);
    container.appendChild(flyCard);

    // 4. Side Panels (Layer Drawer + Terrain Tools)
    const sideHost = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');
    container.appendChild(sideHost);
    this.renderSidePanels(sideHost);

    // Mount MapLibre GL JS
    this.mountedHost = mapCanvasHost;
    this.engine.setActiveData(this.store.getActiveTrail(), this.store.getActiveMountain());
    void this.engine.mount(mapCanvasHost, this.engine.perf.getMode()).then(() => {
      this.engine.setActiveData(this.store.getActiveTrail(), this.store.getActiveMountain());
      this.engine.fitActiveTrail();
      void this.engine.perf.checkBatteryStatus();
    });
  }

  private renderSidePanels(host: HTMLElement): void {
    host.innerHTML = '';

    if (this.showLayerDrawer) {
      const lCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5');
      const lHead = createEl('div', 'flex items-center justify-between');
      lHead.appendChild(createEl('h3', 'font-bold text-sm', '16 Lớp bản đồ & Trạng thái Offline'));

      const customIn = createEl('input', 'hidden');
      customIn.type = 'file';
      customIn.accept = '*/*';
      customIn.onchange = async () => {
        const f = customIn.files?.[0];
        if (!f) return;
        try {
          const text = await f.text();
          parseGeoJsonText(text, f.name);
          const parsedJson = JSON.parse(text) as unknown;
          await this.store.db.saveCustomLayer({
            id: `custom-${Date.now()}`,
            name: f.name,
            geojson: parsedJson,
            color: '#14b8a6',
            createdAt: new Date().toISOString()
          });
          this.engine.setCustomLayers(await this.store.db.getAllCustomLayers());
          showToast(`Đã thêm Custom Layer "${f.name}".`, 'success');
        } catch (err) {
          showToast((err as Error).message || 'Custom GeoJSON không hợp lệ.', 'error');
        } finally {
          customIn.value = '';
        }
      };
      const addCustomBtn = createEl('button', 'px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-bold', '+ Custom GeoJSON');
      addCustomBtn.type = 'button';
      addCustomBtn.onclick = async () => {
        try {
          const f = await pickLocalFile(['.geojson', '.json']);
          if (!f) return;
          const text = await f.text();
          parseGeoJsonText(text, f.name);
          const parsedJson = JSON.parse(text) as unknown;
          await this.store.db.saveCustomLayer({
            id: `custom-${Date.now()}`,
            name: f.name,
            geojson: parsedJson,
            color: '#14b8a6',
            createdAt: new Date().toISOString()
          });
          this.engine.setCustomLayers(await this.store.db.getAllCustomLayers());
          showToast(`Đã thêm Custom Layer "${f.name}".`, 'success');
        } catch (err) {
          showToast((err as Error).message || 'Custom GeoJSON không hợp lệ.', 'error');
        }
      };
      lHead.append(customIn, addCustomBtn);
      lCard.appendChild(lHead);

      const list = createEl('div', 'space-y-2 max-h-80 overflow-y-auto pr-1');
      for (const lyr of this.engine.layers) {
        const row = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1');
        const top = createEl('div', 'flex items-center justify-between gap-2');
        const lbl = createEl('label', 'flex items-center gap-2 font-bold cursor-pointer');
        const cb = createEl('input', 'w-4 h-4 accent-emerald-600');
        cb.type = 'checkbox';
        cb.checked = lyr.visible;
        cb.onchange = () => this.engine.setLayerVisibility(lyr.id, cb.checked);
        lbl.append(cb, createEl('span', '', lyr.name));

        const statusBadge = createEl(
          'span',
          `px-1.5 py-0.5 rounded text-[10px] font-bold ${
            lyr.offlineReady
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
              : lyr.onlineOnly
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
          }`,
          lyr.offlineReady ? 'Offline OK' : lyr.onlineOnly ? 'Online-only' : 'Chưa tải'
        );
        top.append(lbl, statusBadge);

        const opRow = createEl('div', 'flex items-center gap-2 text-[10px] text-slate-500');
        opRow.appendChild(createEl('span', '', `Nguồn: ${lyr.source}`));
        const opSlider = createEl('input', 'w-20 ml-auto accent-emerald-600');
        opSlider.type = 'range';
        opSlider.min = '0.1';
        opSlider.max = '1';
        opSlider.step = '0.05';
        opSlider.value = String(lyr.opacity);
        opSlider.oninput = () => this.engine.setLayerOpacity(lyr.id, Number(opSlider.value));
        opRow.appendChild(opSlider);

        row.append(top, createEl('div', 'text-[10px] text-slate-500', `${lyr.legend} • ${lyr.attribution}`), opRow);
        list.appendChild(row);
      }
      lCard.appendChild(list);
      host.appendChild(lCard);
    }

    if (this.showTerrainPanel) {
      const tCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
      tCard.appendChild(createEl('h3', 'font-bold text-sm', 'Công cụ Địa hình (Terrain Tools)'));

      const exRow = createEl('div', 'flex items-center gap-2');
      exRow.appendChild(createEl('span', 'font-bold', 'Độ phóng đại độ cao (0.8x–2.0x):'));
      const exVal = createEl('span', 'font-mono font-bold text-indigo-600', `${this.engine.exaggeration.toFixed(1)}x`);
      const exSlider = createEl('input', 'flex-1 accent-indigo-600');
      exSlider.type = 'range';
      exSlider.min = '0.8';
      exSlider.max = '2.0';
      exSlider.step = '0.1';
      exSlider.value = String(this.engine.exaggeration);
      exSlider.oninput = () => {
        const v = Number(exSlider.value);
        this.engine.setVerticalExaggeration(v);
        exVal.textContent = `${v.toFixed(1)}x`;
      };
      exRow.append(exSlider, exVal);
      tCard.appendChild(exRow);

      const toolBtns = createEl('div', 'flex flex-wrap gap-2');
      const measBtn = createEl(
        'button',
        `px-3 py-1.5 rounded-xl font-bold ${this.engine.measureActive ? 'bg-violet-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`,
        this.engine.measureActive ? 'Đang đo khoảng cách (Tắt)' : 'Bật đo khoảng cách'
      );
      measBtn.type = 'button';
      measBtn.onclick = () => {
        this.engine.measureActive = !this.engine.measureActive;
        this.renderSidePanels(host);
      };
      const clrBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold', 'Xóa đường đo');
      clrBtn.type = 'button';
      clrBtn.onclick = () => this.engine.clearMeasurement();

      const dangerBtn = createEl('button', 'px-3 py-1.5 rounded-xl bg-red-600 text-white font-bold', 'Đánh dấu điểm nguy hiểm');
      dangerBtn.type = 'button';
      dangerBtn.onclick = async () => {
        const map = this.engine.getMapInstance();
        const c = this.engine.liveGps ? { lat: this.engine.liveGps.lat, lon: this.engine.liveGps.lon } : map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : null;
        if (!c) return;
        this.engine.addDangerZone(c.lat, c.lon, 'Điểm nguy hiểm');
        await this.store.addWaypointToActiveTrail(c.lat, c.lon, null, 'Điểm nguy hiểm', 'danger');
        showToast('Đã đánh dấu điểm nguy hiểm trên bản đồ.', 'warning');
      };
      toolBtns.append(measBtn, clrBtn, dangerBtn);
      tCard.appendChild(toolBtns);

      this.terrainInfoEl = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-0.5', 'Chạm vào bản đồ để đọc tọa độ, độ cao DEM, độ dốc và hướng sườn.');
      this.measureInfoEl = createEl('div', 'p-2.5 rounded-xl bg-violet-50 dark:bg-violet-950/30 font-mono text-[11px]', '');
      this.updateMeasureInfo();
      tCard.append(this.terrainInfoEl, this.measureInfoEl);
      host.appendChild(tCard);
    }
  }

  private toggleFullscreen(shell: HTMLElement): void {
    this.isFullscreen = !this.isFullscreen;
    if (this.isFullscreen) {
      shell.className = 'fixed inset-0 z-50 bg-slate-950';
      shell.style.height = '100vh';
      this.fsHudOverlayEl?.classList.remove('hidden');
      void this.updateFullscreenHud();
    } else {
      shell.className = 'relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900';
      shell.style.height = 'min(62vh, 560px)';
      this.fsHudOverlayEl?.classList.add('hidden');
    }
    this.engine.getMapInstance()?.resize();
  }

  onLeaveMapTab(): void {
    if (this.gpsWatchId !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(this.gpsWatchId);
      this.gpsWatchId = null;
    }
    this.engine.destroy();
    this.mountedHost = null;
  }

  isMountedOn(el: HTMLElement): boolean {
    return this.mountedHost === el;
  }
}

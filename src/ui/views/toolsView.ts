import type { AppStore } from '../../core/appStore';
import { createEl } from '../../core/sanitize';
import {
  decodePlusCode,
  encodePlusCode,
  formatDmsPair,
  latLonToUtm,
  utmToLatLon
} from '../../safety/coordConverter';
import { calculateSunAndTurnaround } from '../../safety/sunCalculator';
import type { TrackerController } from '../../tracker/trackerEngine';

export class OutdoorToolsController {
  private compassHeadingEl: HTMLElement | null = null;
  private orientationListener: ((ev: DeviceOrientationEvent) => void) | null = null;
  private sensorSupported = false;

  constructor(
    private readonly store: AppStore,
    private readonly tracker: TrackerController
  ) {}

  unmount(): void {
    if (this.orientationListener && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientationabsolute', this.orientationListener as EventListener);
      window.removeEventListener('deviceorientation', this.orientationListener);
      this.orientationListener = null;
    }
  }

  render(container: HTMLElement): void {
    container.innerHTML = '';
    const snap = this.tracker.getSnapshot();
    const mtn = this.store.getActiveMountain();
    const trail = this.store.getActiveTrail();

    const defaultLat = snap.lastFix?.lat ?? mtn?.lat ?? trail?.segments[0]?.[0]?.lat ?? null;
    const defaultLon = snap.lastFix?.lon ?? mtn?.lon ?? trail?.segments[0]?.[0]?.lon ?? null;
    const hasDefaultCoords = Number.isFinite(defaultLat) && Number.isFinite(defaultLon);

    const head = createEl('div');
    head.appendChild(createEl('p', 'text-xs font-bold text-emerald-700 dark:text-emerald-400', 'OUTDOOR TOOLKIT'));
    head.appendChild(createEl('h2', 'text-xl font-extrabold', 'La bàn, Cao độ, Tọa độ & Mặt trời (Offline)'));
    container.appendChild(head);

    const grid = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

    // 1. Compass + Altimeter + Barometer + GPS Monitor
    const sensorCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    sensorCard.appendChild(createEl('h3', 'font-bold text-sm', 'Cảm biến Phần cứng & Giám sát GPS'));

    this.compassHeadingEl = createEl(
      'div',
      'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono font-bold',
      'La bàn: Nhấn "Bật cảm biến la bàn" để kiểm tra phần cứng từ kế.'
    );

    const compBtn = createEl('button', 'px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold', 'Bật cảm biến la bàn');
    compBtn.type = 'button';
    compBtn.onclick = async () => {
      const DOE = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
      if (typeof DOE?.requestPermission === 'function') {
        try { await DOE.requestPermission(); } catch {}
      }
      if (!('DeviceOrientationEvent' in window)) {
        if (this.compassHeadingEl) this.compassHeadingEl.textContent = 'La bàn: Thiết bị không hỗ trợ cảm biến phần cứng.';
        return;
      }
      this.unmount();
      this.sensorSupported = false;
      this.orientationListener = (ev: DeviceOrientationEvent) => {
        const webkitHeading = (ev as unknown as { webkitCompassHeading?: number }).webkitCompassHeading;
        const heading =
          typeof webkitHeading === 'number'
            ? webkitHeading
            : ev.alpha !== null
              ? (360 - ev.alpha) % 360
              : null;
        if (heading !== null && Number.isFinite(heading)) {
          this.sensorSupported = true;
          const dirs = ['Bắc (N)', 'Đông Bắc (NE)', 'Đông (E)', 'Đông Nam (SE)', 'Nam (S)', 'Tây Nam (SW)', 'Tây (W)', 'Tây Bắc (NW)'];
          const d = dirs[Math.round(heading / 45) % 8];
          if (this.compassHeadingEl) {
            this.compassHeadingEl.textContent = `La bàn phần cứng: ${Math.round(heading)}° (${d})`;
          }
        }
      };
      window.addEventListener('deviceorientationabsolute', this.orientationListener as EventListener);
      window.addEventListener('deviceorientation', this.orientationListener);
      setTimeout(() => {
        if (!this.sensorSupported && this.compassHeadingEl) {
          this.compassHeadingEl.textContent = 'La bàn: Không nhận được tín hiệu từ kế (thiết bị thiếu cảm biến hoặc chưa cấp quyền). Không mô phỏng giả.';
        }
      }, 1500);
    };

    const baroSupported = typeof (window as unknown as { Barometer?: unknown }).Barometer === 'function';
    const altBox = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono space-y-1');
    altBox.appendChild(createEl('div', '', `Độ cao GPS thật: ${snap.lastFix?.ele != null ? `${Math.round(snap.lastFix.ele)} m` : 'Chưa có GPS'}`));
    altBox.appendChild(createEl('div', '', `Áp kế (Barometer): ${baroSupported ? 'Có API phần cứng' : 'Trình duyệt/Thiết bị không hỗ trợ cảm biến áp suất'}`));
    altBox.appendChild(
      createEl(
        'div',
        '',
        `GPS Monitor: ${snap.lastFix ? `${snap.lastFix.lat.toFixed(6)}, ${snap.lastFix.lon.toFixed(6)} • ±${snap.lastFix.accuracy ? Math.round(snap.lastFix.accuracy) : '?'}m` : 'Chưa có fix GPS'}`
      )
    );

    sensorCard.append(this.compassHeadingEl, compBtn, altBox);
    grid.appendChild(sensorCard);

    // 2. Sun & Turnaround Calculator
    const sunCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    sunCard.appendChild(createEl('h3', 'font-bold text-sm', 'Mặt trời & Giờ Quay Đầu (Offline NOAA)'));
    const sunGrid = createEl('div', 'grid grid-cols-2 gap-2 font-mono');
    const sun = hasDefaultCoords ? calculateSunAndTurnaround(Number(defaultLat), Number(defaultLon), new Date()) : null;
    for (const [k, v] of [
      ['Mặt trời mọc', sun?.sunriseText ?? 'Nhập/chọn tọa độ'],
      ['Mặt trời lặn', sun?.sunsetText ?? 'Nhập/chọn tọa độ'],
      ['Giờ vàng (Golden Hour)', sun?.goldenHourStartText ?? '--'],
      ['Ánh sáng còn lại', sun?.remainingDaylightMin != null ? `${sun.remainingDaylightMin} phút` : '--'],
      ['Giờ quay đầu khuyến nghị', sun?.suggestedTurnaroundText ?? '--'],
      ['Tọa độ tính toán', hasDefaultCoords ? `${Number(defaultLat).toFixed(4)}, ${Number(defaultLon).toFixed(4)}` : 'Chưa có tọa độ']
    ] as const) {
      const b = createEl('div', 'p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50');
      b.appendChild(createEl('div', 'text-[10px] font-sans text-slate-500', k));
      b.appendChild(createEl('div', 'font-extrabold text-sm mt-0.5', v));
      sunGrid.appendChild(b);
    }
    sunCard.appendChild(sunGrid);
    sunCard.appendChild(createEl('p', 'text-[11px] text-slate-500', 'Kết quả chỉ dùng tọa độ GPS, núi hoặc tuyến đường đã chọn. Khi chưa có tọa độ, không sử dụng vị trí mẫu.'));
    grid.appendChild(sunCard);
    container.appendChild(grid);

    // 3. Coordinate Converter (DD / DMS / UTM / Plus Code)
    const convCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    convCard.appendChild(createEl('h3', 'font-bold text-sm', 'Chuyển đổi Hệ tọa độ (DD ↔ DMS ↔ UTM ↔ Plus Code)'));

    const row = createEl('div', 'grid grid-cols-1 sm:grid-cols-3 gap-2');
    const latIn = createEl('input', 'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
    latIn.type = 'number'; latIn.step = '0.000001'; latIn.value = hasDefaultCoords ? Number(defaultLat).toFixed(6) : ''; latIn.placeholder = 'Vĩ độ';
    const lonIn = createEl('input', 'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
    lonIn.type = 'number'; lonIn.step = '0.000001'; lonIn.value = hasDefaultCoords ? Number(defaultLon).toFixed(6) : ''; lonIn.placeholder = 'Kinh độ';
    const plusIn = createEl('input', 'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono uppercase');
    plusIn.placeholder = 'Hoặc nhập Plus Code...';
    row.append(latIn, lonIn, plusIn);

    const outBox = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono space-y-1');
    const refreshConv = () => {
      const lat = Number(latIn.value);
      const lon = Number(lonIn.value);
      if (!latIn.value.trim() || !lonIn.value.trim()) {
        outBox.textContent = 'Nhập vĩ độ và kinh độ, hoặc chọn GPS / núi / cung đường để hiển thị kết quả.';
        return;
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -80 || lat > 84 || lon < -180 || lon > 180) {
        outBox.textContent = 'Tọa độ nằm ngoài vùng hợp lệ.';
        return;
      }
      const dms = formatDmsPair(lat, lon);
      const utm = latLonToUtm(lat, lon);
      const utmBack = utmToLatLon(utm.zone, utm.hemisphere, utm.easting, utm.northing);
      const plus = encodePlusCode(lat, lon);
      outBox.textContent = '';
      outBox.appendChild(createEl('div', '', `DD: ${lat.toFixed(6)}, ${lon.toFixed(6)}`));
      outBox.appendChild(createEl('div', '', `DMS: ${dms}`));
      outBox.appendChild(createEl('div', '', `UTM (WGS84): ${utm.zone}${utm.band} (${utm.hemisphere}) E ${utm.easting} • N ${utm.northing}`));
      outBox.appendChild(createEl('div', '', `Plus Code: ${plus} (Kiểm tra ngược UTM: ${utmBack.lat}, ${utmBack.lon})`));
    };
    latIn.oninput = refreshConv;
    lonIn.oninput = refreshConv;
    plusIn.onchange = () => {
      const decoded = decodePlusCode(plusIn.value);
      if (decoded) {
        latIn.value = String(decoded.lat);
        lonIn.value = String(decoded.lon);
        refreshConv();
      }
    };
    refreshConv();

    convCard.append(row, outBox);
    container.appendChild(convCard);
  }
}

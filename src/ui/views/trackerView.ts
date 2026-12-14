import type { AppStore } from '../../core/appStore';
import { createEl, formatDurationMs } from '../../core/sanitize';
import { buildGpxXml, parseGpxText } from '../../geo/parsers';
import { isAndroidNative, NativeTracking } from '../../native/nativeTrackingBridge';
import { buildRetraceBacktrack, buildWaypointBearingGuidance } from '../../tracker/navigationEngine';
import type { GpsMode, TrackerController, TrackerUiSnapshot } from '../../tracker/trackerEngine';
import { downloadTextFile, openModal, showToast } from '../feedback';

export class TrackerViewRenderer {
  private host: HTMLElement | null = null;
  private unsub: (() => void) | null = null;

  constructor(
    private readonly store: AppStore,
    private readonly tracker: TrackerController
  ) {}

  mount(container: HTMLElement): void {
    this.host = container;
    if (!this.unsub) {
      this.unsub = this.tracker.subscribe((snap) => {
        if (this.host && document.body.contains(this.host)) {
          this.renderSnapshot(this.host, snap);
        }
      });
    }
    this.renderSnapshot(container, this.tracker.getSnapshot());
  }

  unmount(): void {
    this.unsub?.();
    this.unsub = null;
    this.host = null;
  }

  private renderSnapshot(container: HTMLElement, snap: TrackerUiSnapshot): void {
    container.innerHTML = '';
    const { session, stats, routeProgress, offRoute } = snap;

    // 1. Hero Tracker Control Card
    const hero = createEl('div', 'rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 text-white p-5 space-y-3 shadow-lg');
    const topRow = createEl('div', 'flex flex-wrap items-center justify-between gap-2');
    const titleBox = createEl('div');
    titleBox.appendChild(
      createEl(
        'p',
        'text-[11px] font-bold text-emerald-300 uppercase tracking-wider',
        snap.isNativeAndroidService ? 'Android Native Foreground GPS + SQLite WAL' : 'PWA GPS Tracker (Chịu giới hạn trình duyệt khi khóa màn hình)'
      )
    );
    titleBox.appendChild(createEl('h2', 'text-xl font-extrabold', session.isRecording ? (session.isPaused ? (session.autoPaused ? 'Đang tự động tạm dừng (Auto-Pause)' : 'Đang tạm dừng ghi GPS') : 'Đang ghi hành trình GPS') : 'Máy đo hành trình & Điều hướng'));

    const dot = createEl('span', `w-3.5 h-3.5 rounded-full ${session.isRecording && !session.isPaused ? 'bg-emerald-400 animate-ping' : session.isPaused ? 'bg-amber-400' : 'bg-slate-500'}`);
    topRow.append(titleBox, dot);
    hero.appendChild(topRow);

    const timeDisplay = createEl('div', 'font-mono text-4xl font-extrabold tabular-nums', formatDurationMs(stats.movingTimeMs));
    hero.appendChild(timeDisplay);
    hero.appendChild(
      createEl(
        'div',
        'text-xs text-slate-300 font-mono',
        `Tổng trôi qua: ${formatDurationMs(stats.elapsedTimeMs)} • Nghỉ: ${formatDurationMs(stats.restTimeMs)} • Mất GPS: ${formatDurationMs(stats.gpsGapTimeMs)}`
      )
    );

    const ctrlRow = createEl('div', 'flex flex-wrap items-center gap-2 pt-1');
    if (!session.isRecording) {
      const modeSel = createEl('select', 'px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold text-white');
      for (const [val, lbl] of [
        ['HIGH_ACCURACY', 'Chính xác cao (1Hz)'],
        ['BALANCED', 'Cân bằng (3s)'],
        ['BATTERY_SAVER', 'Tiết kiệm pin (8s)']
      ] as const) {
        const o = createEl('option', '', lbl);
        o.value = val;
        modeSel.appendChild(o);
      }

      const startBtn = createEl('button', 'px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold', 'BẮT ĐẦU GHI GPS');
      startBtn.type = 'button';
      startBtn.onclick = () => {
        openModal({
          title: 'Bắt đầu ghi hành trình GPS?',
          buildBody: (body) => {
            body.appendChild(createEl('p', 'text-sm leading-relaxed text-slate-700 dark:text-slate-200', 'LE DUONG TREKKING sẽ dùng vị trí thiết bị để hiển thị vị trí của bạn và ghi lại tuyến đường sau khi bạn xác nhận bắt đầu.'));
            const notes = createEl('ul', 'mt-3 space-y-2 list-disc pl-5 text-xs leading-relaxed text-slate-600 dark:text-slate-300');
            [
              'Android sẽ hỏi quyền Vị trí. Hãy chọn vị trí chính xác để có kết quả trekking tốt hơn; quyền gần đúng vẫn được hỗ trợ nhưng độ chính xác có thể thấp.',
              'Trên Android, dịch vụ GPS nền và thông báo thường trực chỉ chạy trong khi phiên ghi đang hoạt động. Hãy bắt đầu khi ứng dụng đang mở.',
              'Tọa độ thô được lưu cục bộ trên thiết bị để khôi phục phiên và đồng bộ vào nhật ký. Không gửi tự động lên máy chủ.',
              'Trên Web/PWA, trình duyệt có thể tạm dừng GPS khi khóa màn hình hoặc đưa ứng dụng xuống nền.'
            ].forEach((text) => notes.appendChild(createEl('li', '', text)));
            body.appendChild(notes);
          },
          buttons: [
            { text: 'Để sau' },
            {
              text: 'Đồng ý & bắt đầu',
              className: 'px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white',
              onClick: async () => {
                startBtn.disabled = true;
                startBtn.textContent = 'ĐANG KHỞI ĐỘNG…';
                try {
                  await this.tracker.startTracking(modeSel.value as GpsMode);
                  showToast('GPS đã khởi động. Hãy kiểm tra biểu tượng GPS và thông báo đang ghi.', 'success');
                } catch (error) {
                  showToast((error as Error)?.message || 'Không thể khởi động GPS. Hãy kiểm tra quyền Vị trí và GPS hệ thống.', 'error');
                } finally {
                  startBtn.disabled = false;
                  startBtn.textContent = 'BẮT ĐẦU GHI GPS';
                }
              }
            }
          ]
        });
      };
      const simBtn = createEl('button', 'px-3.5 py-2.5 rounded-xl bg-[#D95D1E] hover:bg-[#c24f16] text-white text-xs font-extrabold', 'Chạy giả lập tại nhà');
      simBtn.type = 'button';
      simBtn.onclick = async () => {
        try {
          const activeTrail = this.store.getActiveTrail();
          let pts = activeTrail ? activeTrail.segments.flat() : [];
          if (pts.length < 2) {
            const resp = await fetch('./data/baden_cot_dien.gpx');
            if (resp.ok) {
              const gpxText = await resp.text();
              const parsed = parseGpxText(gpxText, 'Núi Bà Đen - Đường Cột Điện (Mẫu)');
              pts = parsed.segments.flat();
            }
          }
          if (pts.length < 2) {
            showToast('Cần ít nhất 1 tuyến GPX để chạy giả lập. Hãy nhập GPX ở Cung đường.', 'warning');
            return;
          }
          await this.tracker.startVirtualTrek(pts, 5);
          showToast('Đang chạy giả lập hành trình tại nhà (tốc độ 5x). Mở Bản đồ 2D/3D để xem GPS di chuyển!', 'success');
        } catch (err) {
          showToast((err as Error).message || 'Không thể khởi động giả lập.', 'error');
        }
      };
      ctrlRow.append(modeSel, startBtn, simBtn);
    } else {
      const pauseBtn = createEl(
        'button',
        'px-4 py-2.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold',
        session.isPaused ? 'TIẾP TỤC' : 'TẠM DỪNG'
      );
      pauseBtn.type = 'button';
      pauseBtn.onclick = () => void (session.isPaused ? this.tracker.resumeTracking() : this.tracker.pauseTracking(false));

      const stopBtn = createEl('button', 'px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-extrabold', 'KẾT THÚC & LƯU BÁO CÁO');
      stopBtn.type = 'button';
      stopBtn.onclick = () => {
        openModal({
          title: 'Hoàn tất & Lưu hành trình?',
          buildBody: (b) => {
            b.appendChild(
              createEl(
                'p',
                'text-xs text-slate-600 dark:text-slate-300',
                `Quãng đường: ${(stats.totalDistanceM / 1000).toFixed(2)} km • Thời gian di chuyển: ${formatDurationMs(stats.movingTimeMs)}. Thao tác lưu báo cáo là nguyên tử (atomic).`
              )
            );
          },
          buttons: [
            { text: 'Tiếp tục leo' },
            {
              text: 'Kết thúc & Lưu',
              className: 'px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white',
              onClick: async () => {
                try {
                  const rep = await this.tracker.finishTracking();
                  showToast(`Đã lưu báo cáo "${rep.tripName}" (${(rep.distanceMeters / 1000).toFixed(2)} km).`, 'success');
                } catch (err) {
                  showToast((err as Error).message || 'Lưu báo cáo thất bại; phiên ghi vẫn được giữ nguyên.', 'error');
                }
              }
            }
          ]
        });
      };

      const wpBtn = createEl('button', 'px-3 py-2.5 rounded-xl bg-orange-600 text-white text-xs font-bold', '+ Quick Waypoint');
      wpBtn.type = 'button';
      wpBtn.onclick = async () => {
        const cp = await this.tracker.addQuickCheckpoint('waypoint', `Điểm mốc #${session.checkpoints.length + 1}`);
        showToast(`Đã đánh dấu "${cp.label}".`, 'success');
      };

      if (session.isSimulated) {
        for (const spd of [1, 5, 20]) {
          const spBtn = createEl(
            'button',
            `px-2.5 py-2 rounded-xl text-xs font-bold ${this.tracker.virtualSpeedMultiplier === spd ? 'bg-[#D95D1E] text-white' : 'bg-white/15 text-white'}`,
            `${spd}x`
          );
          spBtn.type = 'button';
          spBtn.onclick = () => this.tracker.setVirtualSpeed(spd);
          ctrlRow.appendChild(spBtn);
        }
        const offBtn = createEl(
          'button',
          `px-3 py-2 rounded-xl text-xs font-bold ${this.tracker.virtualOffRouteEnabled ? 'bg-red-600 text-white' : 'bg-white/15 text-white'}`,
          this.tracker.virtualOffRouteEnabled ? 'Đang lệch tuyến' : 'Thử lệch tuyến'
        );
        offBtn.type = 'button';
        offBtn.onclick = () => this.tracker.toggleVirtualOffRoute(!this.tracker.virtualOffRouteEnabled);

        const discardSimBtn = createEl('button', 'px-3 py-2 rounded-xl bg-slate-700 text-white text-xs font-bold', 'Dừng giả lập');
        discardSimBtn.type = 'button';
        discardSimBtn.onclick = () => void this.tracker.stopVirtualTrek(false);

        ctrlRow.append(pauseBtn, wpBtn, offBtn, discardSimBtn);
      } else {
        ctrlRow.append(pauseBtn, stopBtn, wpBtn);
      }
    }

    const apLabel = createEl('label', 'flex items-center gap-1.5 text-xs ml-auto cursor-pointer');
    const apCb = createEl('input', 'w-4 h-4 accent-emerald-500');
    apCb.type = 'checkbox';
    apCb.checked = this.tracker.autoPauseEnabled;
    apCb.onchange = () => { this.tracker.autoPauseEnabled = apCb.checked; };
    apLabel.append(apCb, createEl('span', '', 'Auto-Pause'));
    ctrlRow.appendChild(apLabel);

    if (isAndroidNative()) {
      const syncBtn = createEl('button', 'px-3 py-2 rounded-xl bg-white/10 text-xs font-bold', 'Đồng bộ SQLite');
      syncBtn.type = 'button';
      syncBtn.onclick = async () => {
        const n = await this.tracker.syncFromNativeSqlite();
        showToast(`Đã đồng bộ ${n} mẫu GPS từ Native Foreground Service.`, 'info');
      };
      ctrlRow.appendChild(syncBtn);

      const batOptBtn = createEl('button', 'px-3 py-2 rounded-xl bg-white/10 text-xs font-bold', 'Kiểm tra Tối ưu pin');
      batOptBtn.type = 'button';
      batOptBtn.onclick = async () => {
        try {
          const st = await NativeTracking.isIgnoringBatteryOptimizations();
          if (st.ignoring) showToast('App đã được miễn tối ưu pin Android.', 'success');
          else await NativeTracking.openBatteryOptimizationSettings();
        } catch {
          showToast('Chỉ hỗ trợ trên thiết bị Android thật.', 'info');
        }
      };
      ctrlRow.appendChild(batOptBtn);
    }
    hero.appendChild(ctrlRow);
    container.appendChild(hero);

    // 2. Off-route Alert Bar (with hysteresis & mute)
    if (offRoute) {
      const barColor =
        offRoute.status === 'offroute'
          ? 'bg-red-600 text-white'
          : offRoute.status === 'muted'
            ? 'bg-amber-600 text-white'
            : offRoute.status === 'uncertain'
              ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200'
              : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200';
      const alertBar = createEl('div', `rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs font-bold ${barColor}`);
      alertBar.appendChild(createEl('span', '', offRoute.message));
      if (offRoute.status === 'offroute') {
        const muteBtn = createEl('button', 'px-3 py-1 rounded-lg bg-white text-red-700 font-extrabold', 'Tắt âm cảnh báo');
        muteBtn.type = 'button';
        muteBtn.onclick = () => this.tracker.muteOffRoute();
        alertBar.appendChild(muteBtn);
      }
      container.appendChild(alertBar);
    }

    // 3. Detailed Statistics Grid
    const statGrid = createEl('div', 'grid grid-cols-2 lg:grid-cols-4 gap-3');
    const cards: Array<[string, string, string]> = [
      ['Quãng đường', `${(stats.totalDistanceM / 1000).toFixed(2)} km`, `${snap.segments.length} đoạn`],
      ['Tốc độ hiện tại / TB', `${snap.currentSpeedKmh.toFixed(1)} / ${stats.avgSpeedKmh.toFixed(1)} km/h`, `Max ${stats.maxSpeedKmh.toFixed(1)} km/h`],
      ['Pace TB / GAP (Strava)', stats.avgPaceMinKm ? `${stats.avgPaceMinKm} / ${stats.gradeAdjustedPaceMinKm ?? stats.avgPaceMinKm} p/km` : '--', stats.vamMetersPerHour != null ? `VAM ${stats.vamMetersPerHour} m/h` : 'VAM --'],
      ['Leo lên / Xuống', stats.totalAscentM != null ? `+${stats.totalAscentM}m / -${stats.totalDescentM ?? 0}m` : '--', stats.elevationSourceLabel],
      ['Độ cao Min / Max', stats.minEleM != null ? `${stats.minEleM}m / ${stats.maxEleM}m` : '--', `Độ dốc TB ${stats.avgGradePct ?? '--'}% (Max ${stats.maxGradePct ?? '--'}%)`],
      ['Tiến độ tuyến GPX', routeProgress ? `${routeProgress.progressPct}%` : 'Chưa nạp GPX', routeProgress ? `Còn ${(routeProgress.distanceRemainingM / 1000).toFixed(2)} km` : '--'],
      ['ETA (ước tính địa hình)', routeProgress ? formatDurationMs(routeProgress.etaMs) : '--', routeProgress?.elevationRemainingM != null ? `Còn leo +${routeProgress.elevationRemainingM}m` : 'Theo tốc độ thực & dốc'],
      ['Waypoint kế tiếp', routeProgress?.nextWaypoint ? `${routeProgress.nextWaypoint.waypoint.name}` : '--', routeProgress?.nextWaypoint ? `${routeProgress.nextWaypoint.distanceM}m • Hướng ${routeProgress.nextWaypoint.bearingDeg}°` : 'Không có']
    ];
    for (const [title, val, sub] of cards) {
      const c = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5');
      c.appendChild(createEl('div', 'text-[11px] muted-text text-slate-500 font-semibold', title));
      c.appendChild(createEl('div', 'font-mono text-lg font-extrabold mt-1 tabular-nums truncate', val));
      c.appendChild(createEl('div', 'text-[10px] muted-text text-slate-500 mt-0.5 truncate', sub));
      statGrid.appendChild(c);
    }
    container.appendChild(statGrid);

    // 4. Splits per km & Backtrack 2 modes
    const twoCol = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

    const splitCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2');
    splitCard.appendChild(createEl('h3', 'font-bold text-sm', `Splits mỗi km (${stats.splits.length})`));
    if (!stats.splits.length) {
      splitCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Chưa đủ dữ liệu quãng đường để chia km.'));
    } else {
      for (const sp of stats.splits) {
        const row = createEl('div', 'p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex justify-between font-mono text-xs');
        row.appendChild(createEl('span', 'font-bold', `Km ${sp.kmIndex} (${sp.distanceM}m)`));
        row.appendChild(createEl('span', '', `${formatDurationMs(sp.durationMs)} • ${sp.paceMinKm ?? '--'} p/km • +${sp.ascentM}m/-${sp.descentM}m`));
        splitCard.appendChild(row);
      }
    }
    twoCol.appendChild(splitCard);

    const backCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    backCard.appendChild(createEl('h3', 'font-bold text-sm', 'Backtrack (2 chế độ ngoại tuyến)'));
    const backOut = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1', 'Chọn chế độ quay lại hoặc hướng tới waypoint.');

    const backBtns = createEl('div', 'flex flex-wrap gap-2');
    const retraceBtn = createEl('button', 'px-3 py-2 rounded-xl bg-blue-600 text-white font-bold', '1. Retrace My Track (Theo vết đã ghi)');
    retraceBtn.type = 'button';
    retraceBtn.onclick = () => {
      if (!snap.lastFix) {
        showToast('Cần tọa độ GPS hiện tại để tính Backtrack.', 'warning');
        return;
      }
      const res = buildRetraceBacktrack(snap.lastFix.lat, snap.lastFix.lon, snap.segments);
      if (!res) {
        backOut.textContent = 'Chưa có vết track đã ghi để quay lại.';
        return;
      }
      backOut.textContent = `Mục tiêu: ${res.targetLabel} • Khoảng cách về điểm đầu: ${res.distanceM}m • Hướng: ${res.bearingDeg}°. ${res.safetyDisclaimer}`;
    };

    const wpGuideBtn = createEl('button', 'px-3 py-2 rounded-xl bg-amber-600 text-white font-bold', '2. Hướng chim bay tới Waypoint');
    wpGuideBtn.type = 'button';
    wpGuideBtn.onclick = () => {
      const trail = this.store.getActiveTrail();
      const wp = trail?.waypoints[0];
      if (!snap.lastFix || !wp) {
        backOut.textContent = 'Cần có tọa độ GPS và ít nhất 1 Waypoint trên tuyến.';
        return;
      }
      const g = buildWaypointBearingGuidance(snap.lastFix.lat, snap.lastFix.lon, wp);
      backOut.textContent = `Waypoint: ${g.targetLabel} • Chim bay: ${g.distanceM}m • Phương vị: ${g.bearingDeg}°. ${g.safetyDisclaimer}`;
    };

    backBtns.append(retraceBtn, wpGuideBtn);
    backCard.append(backBtns, backOut);
    twoCol.appendChild(backCard);
    container.appendChild(twoCol);

    // 5. Completed Tracks History
    const histCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2');
    histCard.appendChild(createEl('h3', 'font-bold text-sm', `Lịch sử hành trình đã hoàn thành (${this.store.completedTracks.length})`));
    if (!this.store.completedTracks.length) {
      histCard.appendChild(createEl('p', 'text-xs muted-text text-slate-500', 'Chưa có hành trình nào được hoàn thành.'));
    } else {
      for (const rep of this.store.completedTracks.slice(0, 20)) {
        const r = createEl('div', 'p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2 text-xs');
        const left = createEl('div', 'min-w-0');
        left.appendChild(createEl('div', 'font-bold truncate', rep.tripName));
        left.appendChild(
          createEl(
            'div',
            'font-mono text-[11px] muted-text text-slate-500',
            `${new Date(rep.finishedAt).toLocaleDateString('vi-VN')} • ${(rep.distanceMeters / 1000).toFixed(2)} km • ${formatDurationMs(rep.movingTimeMs)} • ${rep.eleGain != null ? `+${rep.eleGain}m` : 'Không có ele'}`
          )
        );
        const exp = createEl('button', 'px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shrink-0', 'Xuất GPX');
        exp.type = 'button';
        exp.onclick = () => {
          const xml = buildGpxXml({ name: rep.tripName, segments: rep.segments, waypoints: [] });
          downloadTextFile(xml, `Track_${rep.id}.gpx`, 'application/gpx+xml');
        };
        r.append(left, exp);
        histCard.appendChild(r);
      }
    }
    container.appendChild(histCard);
  }
}

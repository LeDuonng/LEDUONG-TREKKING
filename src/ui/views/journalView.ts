import type { AppStore } from '../../core/appStore';
import { cleanText, createEl, formatDurationMs } from '../../core/sanitize';
import { computePersonalRecords, searchOfflineCatalog } from '../../journal/analytics';
import type { CompletedTrack, GeoPoint } from '../../core/types';
import { showToast } from '../feedback';

export class JournalAndStoryController {
  private bgImage: HTMLImageElement | null = null;
  private ratio: '9:16' | '1:1' | '16:9' = '9:16';
  private transparentBg = true;
  private template: 'gps_overlay' | 'minimal' | 'summit' | 'badge' = 'gps_overlay';
  private titleText = '';
  private accentColor = '#f97316';
  private textColor = '#ffffff';
  private positions = {
    header: { x: 0.5, y: 0.14 },
    route: { x: 0.5, y: 0.44 },
    stats: { x: 0.5, y: 0.76 },
    badge: { x: 0.5, y: 0.91 }
  };
  private history: string[] = [];
  private historyIdx = -1;
  private canvasEl: HTMLCanvasElement | null = null;
  private hitBoxes: Record<string, { x: number; y: number; w: number; h: number }> = {};
  private draggingKey: keyof typeof this.positions | null = null;
  private dragOffset = { x: 0, y: 0 };

  constructor(
    private readonly store: AppStore,
    private readonly getMapSnapshot?: () => Promise<string | null>
  ) {}

  private undoLayout(): void {
    if (this.historyIdx <= 0) return;
    this.historyIdx -= 1;
    const raw = this.history[this.historyIdx];
    if (!raw) return;
    try {
      const snap = JSON.parse(raw) as {
        ratio: '9:16' | '1:1' | '16:9';
        template: 'gps_overlay' | 'minimal' | 'summit' | 'badge';
        titleText: string;
        accentColor: string;
        positions: Record<'header' | 'route' | 'stats' | 'badge', { x: number; y: number }>;
      };
      this.ratio = snap.ratio;
      this.template = snap.template;
      this.titleText = snap.titleText;
      this.accentColor = snap.accentColor;
      this.positions = snap.positions;
      this.renderStoryCanvas();
    } catch {
      // Ignore malformed undo snapshot
    }
  }

  private pushHistory(): void {
    const snap = JSON.stringify({ ratio: this.ratio, template: this.template, titleText: this.titleText, accentColor: this.accentColor, positions: this.positions });
    if (this.history[this.historyIdx] === snap) return;
    this.history = this.history.slice(0, this.historyIdx + 1);
    this.history.push(snap);
    this.historyIdx = this.history.length - 1;
  }

  private getCanvasSize(): { w: number; h: number } {
    if (this.ratio === '1:1') return { w: 1080, h: 1080 };
    if (this.ratio === '16:9') return { w: 1920, h: 1080 };
    return { w: 1080, h: 1920 };
  }

  private getActivityStats(): {
    title: string;
    dateStr: string;
    distStr: string | null;
    timeStr: string | null;
    paceStr: string | null;
    eleStr: string | null;
    cpCountStr: string | null;
    segments: GeoPoint[][];
  } {
    const latestTrack: CompletedTrack | undefined = this.store.completedTracks[0];
    const activeTrail = this.store.getActiveTrail();
    const activeTrip = this.store.getActiveTrip();

    if (latestTrack) {
      const distKm = latestTrack.distanceMeters / 1000;
      const pace = latestTrack.distanceMeters >= 500 && latestTrack.movingTimeMs >= 60_000
        ? (latestTrack.movingTimeMs / 60000 / distKm).toFixed(1) + ' p/km'
        : null;
      return {
        title: this.titleText || latestTrack.tripName,
        dateStr: new Date(latestTrack.finishedAt).toLocaleDateString('vi-VN'),
        distStr: `${distKm.toFixed(2)} km`,
        timeStr: formatDurationMs(latestTrack.movingTimeMs),
        paceStr: pace,
        eleStr: latestTrack.maxEle != null ? `${Math.round(latestTrack.maxEle)}m (+${Math.round(latestTrack.eleGain ?? 0)}m)` : null,
        cpCountStr: String(latestTrack.checkpoints.length),
        segments: latestTrack.segments
      };
    }

    return {
      title: this.titleText || activeTrip?.name || activeTrail?.name || 'Hành trình Trekking',
      dateStr: new Date().toLocaleDateString('vi-VN'),
      distStr: activeTrail ? `${(activeTrail.distance2dMeters / 1000).toFixed(2)} km` : null,
      timeStr: null,
      paceStr: null,
      eleStr: activeTrail?.hasElevation ? `${activeTrail.maxEle}m (+${activeTrail.eleGain ?? 0}m)` : null,
      cpCountStr: activeTrail ? String(activeTrail.waypoints.length) : null,
      segments: activeTrail?.segments ?? []
    };
  }

  renderStoryCanvas(forceTransparent?: boolean): void {
    const canvas = this.canvasEl;
    if (!canvas) return;
    const { w: W, h: H } = this.getCanvasSize();
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    if (!c) return;

    c.clearRect(0, 0, W, H);
    const isAlpha = forceTransparent ?? this.transparentBg;

    if (!isAlpha) {
      if (this.bgImage) {
        const r = Math.max(W / this.bgImage.width, H / this.bgImage.height);
        const dw = this.bgImage.width * r;
        const dh = this.bgImage.height * r;
        c.drawImage(this.bgImage, (W - dw) / 2, (H - dh) / 2, dw, dh);
        c.fillStyle = 'rgba(2, 6, 23, 0.35)';
        c.fillRect(0, 0, W, H);
      } else {
        const g = c.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#064e3b');
        g.addColorStop(1, '#020617');
        c.fillStyle = g;
        c.fillRect(0, 0, W, H);
      }
    }

    const data = this.getActivityStats();
    const scale = Math.min(W, H) / 1080;
    this.hitBoxes = {};

    // 1. Header
    const hx = this.positions.header.x * W;
    const hy = this.positions.header.y * H;
    c.textAlign = 'center';
    c.fillStyle = this.accentColor;
    c.font = `700 ${Math.round(28 * scale)}px system-ui, sans-serif`;
    c.fillText(this.template === 'summit' ? 'SUMMIT CHECK-IN' : this.template === 'badge' ? 'TRAIL BADGE' : '▲ LE DUONG TREKKING', hx, hy);
    c.fillStyle = this.textColor;
    c.font = `800 ${Math.round(48 * scale)}px system-ui, sans-serif`;
    c.fillText(data.title, hx, hy + 54 * scale);
    c.font = `500 ${Math.round(24 * scale)}px system-ui, sans-serif`;
    c.fillText(data.dateStr, hx, hy + 92 * scale);
    this.hitBoxes.header = { x: hx - 220 * scale, y: hy - 35 * scale, w: 440 * scale, h: 140 * scale };

    // 2. Route Overlay
    const pts = data.segments.flat();
    if (this.template !== 'minimal' && pts.length >= 2) {
      const rx = this.positions.route.x * W;
      const ry = this.positions.route.y * H;
      const boxW = W * 0.58;
      const boxH = H * 0.28;
      const ox = rx - boxW / 2;
      const oy = ry - boxH / 2;
      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      for (const p of pts) {
        if (p.lat < minLat) minLat = p.lat;
        if (p.lat > maxLat) maxLat = p.lat;
        if (p.lon < minLon) minLon = p.lon;
        if (p.lon > maxLon) maxLon = p.lon;
      }
      const dx = Math.max(1e-9, maxLon - minLon);
      const dy = Math.max(1e-9, maxLat - minLat);
      const toXY = (p: GeoPoint) => ({ x: ox + ((p.lon - minLon) / dx) * boxW, y: oy + boxH - ((p.lat - minLat) / dy) * boxH });

      c.strokeStyle = this.accentColor;
      c.lineWidth = 10 * scale;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      const stride = Math.max(1, Math.ceil(pts.length / 5000));
      for (const seg of data.segments) {
        if (seg.length < 2) continue;
        c.beginPath();
        seg.forEach((p, i) => {
          if (i % stride !== 0 && i !== seg.length - 1) return;
          const xy = toXY(p);
          if (i === 0) c.moveTo(xy.x, xy.y);
          else c.lineTo(xy.x, xy.y);
        });
        c.stroke();
      }
      this.hitBoxes.route = { x: ox, y: oy, w: boxW, h: boxH };
    }

    // 3. Stats
    const sx = this.positions.stats.x * W;
    const sy = this.positions.stats.y * H;
    const items: Array<[string, string]> = [];
    if (data.distStr) items.push(['QUÃNG ĐƯỜNG', data.distStr]);
    if (data.eleStr) items.push(['ĐỘ CAO', data.eleStr]);
    if (data.timeStr) items.push(['THỜI GIAN', data.timeStr]);
    if (data.paceStr) items.push(['PACE', data.paceStr]);
    if (data.cpCountStr) items.push(['CHECKPOINT', data.cpCountStr]);

    if (items.length) {
      const cols = Math.min(3, items.length);
      const gapX = 280 * scale;
      const gapY = 105 * scale;
      items.slice(0, 6).forEach(([k, v], i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const cx = sx + (col - (cols - 1) / 2) * gapX;
        const cy = sy + row * gapY;
        c.fillStyle = this.accentColor;
        c.font = `700 ${Math.round(22 * scale)}px system-ui, sans-serif`;
        c.fillText(k, cx, cy);
        c.fillStyle = this.textColor;
        c.font = `800 ${Math.round(42 * scale)}px monospace`;
        c.fillText(v, cx, cy + 46 * scale);
      });
      this.hitBoxes.stats = { x: sx - (cols * gapX) / 2, y: sy - 28 * scale, w: cols * gapX, h: Math.ceil(items.length / cols) * gapY };
    }

    // 4. Logo Badge
    const bx = this.positions.badge.x * W;
    const by = this.positions.badge.y * H;
    c.fillStyle = this.textColor;
    c.font = `700 ${Math.round(22 * scale)}px system-ui, sans-serif`;
    c.fillText('▲ LE DUONG TREKKING • OFFLINE NAVIGATION', bx, by);
    this.hitBoxes.badge = { x: bx - 260 * scale, y: by - 28 * scale, w: 520 * scale, h: 48 * scale };
  }

  private bindCanvasDrag(canvas: HTMLCanvasElement): void {
    const getPt = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height };
    };
    canvas.onpointerdown = (e) => {
      const pt = getPt(e);
      for (const k of ['header', 'route', 'stats', 'badge'] as const) {
        const b = this.hitBoxes[k];
        if (b && pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          this.draggingKey = k;
          this.dragOffset = { x: pt.x - this.positions[k].x * canvas.width, y: pt.y - this.positions[k].y * canvas.height };
          canvas.setPointerCapture(e.pointerId);
          break;
        }
      }
    };
    canvas.onpointermove = (e) => {
      if (!this.draggingKey) return;
      const pt = getPt(e);
      this.positions[this.draggingKey] = {
        x: Math.max(0.1, Math.min(0.9, (pt.x - this.dragOffset.x) / canvas.width)),
        y: Math.max(0.08, Math.min(0.95, (pt.y - this.dragOffset.y) / canvas.height))
      };
      this.renderStoryCanvas();
    };
    canvas.onpointerup = () => {
      if (this.draggingKey) {
        this.draggingKey = null;
        this.pushHistory();
      }
    };
  }

  async render(container: HTMLElement): Promise<void> {
    container.innerHTML = '';

    // 1. Offline Search & Personal Records Analytics
    const pr = computePersonalRecords(this.store.completedTracks);
    const analyticsCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3');
    analyticsCard.appendChild(createEl('h2', 'font-extrabold text-lg', 'Thống kê Kỷ lục Cá nhân & Tìm kiếm Offline'));

    const prGrid = createEl('div', 'grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs');
    for (const [k, v] of [
      ['Tổng chuyến hoàn thành', `${pr.totalCompletedTrips} chuyến`],
      ['Tổng quãng đường / Thời gian', `${(pr.totalDistanceM / 1000).toFixed(2)} km • ${formatDurationMs(pr.totalMovingTimeMs)}`],
      ['Cung dài nhất / Leo cao nhất', `${pr.longestTrack ? `${(pr.longestTrack.distanceM / 1000).toFixed(2)} km` : '--'} / ${pr.biggestClimbTrack ? `+${pr.biggestClimbTrack.eleGainM}m` : '--'}`],
      ['Đỉnh cao nhất / Pace nhanh nhất', `${pr.highestEleTrack ? `${pr.highestEleTrack.maxEleM}m` : '--'} / ${pr.fastestPaceTrack ? `${pr.fastestPaceTrack.paceMinKm} p/km` : '--'}`]
    ] as const) {
      const box = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60');
      box.appendChild(createEl('div', 'text-[11px] text-slate-500', k));
      box.appendChild(createEl('div', 'font-mono font-extrabold text-sm mt-0.5', v));
      prGrid.appendChild(box);
    }
    analyticsCard.appendChild(prGrid);

    // Offline Trail & POI Search
    const searchIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs');
    searchIn.placeholder = 'Tìm kiếm Offline: tên núi, tuyến đường, waypoint, POI...';
    const searchOut = createEl('div', 'space-y-1 text-xs');
    searchIn.oninput = () => {
      searchOut.innerHTML = '';
      const hits = searchOfflineCatalog(searchIn.value, this.store.mountains, this.store.trails);
      for (const h of hits.slice(0, 8)) {
        const b = createEl('button', 'w-full text-left p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-emerald-50 flex justify-between');
        b.type = 'button';
        b.append(createEl('span', 'font-bold', h.title), createEl('span', 'text-slate-500', h.subtitle));
        b.onclick = async () => {
          if (h.trailId) await this.store.selectTrail(h.trailId);
          else if (h.mountainId) await this.store.selectMountain(h.mountainId);
          this.store.setTab('trails');
        };
        searchOut.appendChild(b);
      }
    };
    analyticsCard.append(searchIn, searchOut);
    container.appendChild(analyticsCard);

    // 2. Story Maker V3 (9:16, 1:1, 16:9, Alpha PNG / Photo / 3D Snapshot)
    const smCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3');
    smCard.appendChild(createEl('h3', 'font-extrabold text-base', 'TREKKING STORY MAKER V3'));

    const smGrid = createEl('div', 'grid grid-cols-1 xl:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start');
    const ctrls = createEl('div', 'space-y-2.5 text-xs');

    const ratioSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold');
    for (const [r, l] of [['9:16', '9:16 (1080×1920 Story/Reels)'], ['1:1', '1:1 (1080×1080 Vuông)'], ['16:9', '16:9 (1920×1080 Ngang)']] as const) {
      const o = createEl('option', '', l); o.value = r; if (r === this.ratio) o.selected = true; ratioSel.appendChild(o);
    }
    ratioSel.onchange = () => { this.ratio = ratioSel.value as '9:16' | '1:1' | '16:9'; this.renderStoryCanvas(); };

    const tplSel = createEl('select', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold');
    for (const [v, l] of [['gps_overlay', 'GPS Route Overlay'], ['minimal', 'Minimal Statistics'], ['summit', 'Summit Check-in'], ['badge', 'Trail Badge']] as const) {
      const o = createEl('option', '', l); o.value = v; if (v === this.template) o.selected = true; tplSel.appendChild(o);
    }
    tplSel.onchange = () => { this.template = tplSel.value as typeof this.template; this.renderStoryCanvas(); };

    const titleIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
    titleIn.placeholder = 'Tiêu đề hành trình (để trống dùng tên chuyến)';
    titleIn.value = this.titleText;
    titleIn.oninput = () => { this.titleText = titleIn.value; this.renderStoryCanvas(); };

    const alphaLabel = createEl('label', 'flex items-center gap-2 font-bold cursor-pointer');
    const alphaCb = createEl('input', 'w-4 h-4 accent-orange-600');
    alphaCb.type = 'checkbox'; alphaCb.checked = this.transparentBg;
    alphaCb.onchange = () => { this.transparentBg = alphaCb.checked; this.renderStoryCanvas(); };
    alphaLabel.append(alphaCb, createEl('span', '', 'Xuất nền Alpha trong suốt'));

    const bgIn = createEl('input', 'w-full text-xs');
    bgIn.type = 'file'; bgIn.accept = 'image/*';
    bgIn.onchange = () => {
      const f = bgIn.files?.[0];
      if (!f) return;
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        this.bgImage = img;
        this.transparentBg = false;
        alphaCb.checked = false;
        URL.revokeObjectURL(url);
        this.renderStoryCanvas();
      };
      img.src = url;
    };

    const btnRow = createEl('div', 'grid grid-cols-2 gap-2');
    const dlAlphaBtn = createEl('button', 'py-2 px-3 rounded-xl bg-orange-600 text-white font-extrabold', 'Tải PNG Alpha');
    dlAlphaBtn.type = 'button';
    dlAlphaBtn.onclick = () => {
      this.renderStoryCanvas(true);
      this.canvasEl?.toBlob((blob) => {
        if (!blob) return;
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = u; a.download = `ldt-story-alpha-${Date.now()}.png`; a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
        this.renderStoryCanvas();
      }, 'image/png');
    };

    const dlBgBtn = createEl('button', 'py-2 px-3 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white font-extrabold', 'Tải PNG có nền');
    dlBgBtn.type = 'button';
    dlBgBtn.onclick = () => {
      this.renderStoryCanvas(false);
      this.canvasEl?.toBlob((blob) => {
        if (!blob) return;
        const u = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = u; a.download = `ldt-story-${Date.now()}.png`; a.click();
        setTimeout(() => URL.revokeObjectURL(u), 1000);
        this.renderStoryCanvas();
      }, 'image/png');
    };

    const snap3dBtn = createEl('button', 'col-span-2 py-2 px-3 rounded-xl bg-sky-700 text-white font-bold', 'Chụp nền từ Bản đồ 2D/3D');
    snap3dBtn.type = 'button';
    snap3dBtn.onclick = async () => {
      const dataUrl = await this.getMapSnapshot?.();
      if (!dataUrl) {
        showToast('Hãy mở tab Bản đồ 2D/3D (và chọn góc nhìn 3D) trước khi chụp nền.', 'warning');
        return;
      }
      const img = new Image();
      img.onload = () => {
        this.bgImage = img;
        this.transparentBg = false;
        alphaCb.checked = false;
        this.renderStoryCanvas();
        showToast('Đã chèn ảnh chụp địa hình 2D/3D làm nền Story.', 'success');
      };
      img.src = dataUrl;
    };

    const undoBtn = createEl('button', 'py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold', 'Hoàn tác vị trí');
    undoBtn.type = 'button';
    undoBtn.onclick = () => this.undoLayout();

    const saveTplBtn = createEl('button', 'py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 font-bold', 'Lưu Template');
    saveTplBtn.type = 'button';
    saveTplBtn.onclick = async () => {
      await this.store.db.saveStoryTemplate({
        id: `tpl-${Date.now()}`,
        name: this.titleText || this.template,
        snapshotJson: JSON.stringify({ ratio: this.ratio, template: this.template, positions: this.positions }),
        createdAt: new Date().toISOString()
      });
      showToast('Đã lưu mẫu Story Template.', 'success');
    };

    btnRow.append(dlAlphaBtn, dlBgBtn, snap3dBtn, undoBtn, saveTplBtn);
    ctrls.append(ratioSel, tplSel, titleIn, alphaLabel, createEl('div', 'font-bold', 'Ảnh nền thực tế (tùy chọn):'), bgIn, btnRow);

    const previewWrap = createEl('div', 'rounded-2xl p-4 bg-slate-800 flex items-center justify-center min-h-[320px]');
    const canvas = createEl('canvas', 'max-w-full max-h-[460px] rounded-lg shadow-xl cursor-grab touch-none');
    this.canvasEl = canvas;
    this.bindCanvasDrag(canvas);
    previewWrap.appendChild(canvas);
    smGrid.append(ctrls, previewWrap);
    smCard.appendChild(smGrid);
    container.appendChild(smCard);
    this.pushHistory();
    this.renderStoryCanvas();

    // 3. Trip Journal Entries (with original photo DataURL preservation)
    const jCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    jCard.appendChild(createEl('h3', 'font-bold text-sm', `Nhật ký Chuyến đi (${this.store.journalEntries.length} bài viết)`));

    const jTitle = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
    jTitle.placeholder = 'Tiêu đề nhật ký (VD: Nghỉ trưa cột 54...)';
    const jNote = createEl('textarea', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2');
    jNote.rows = 2; jNote.placeholder = 'Trải nghiệm, thời tiết thực tế, sự cố...';
    const jPhotoIn = createEl('input', 'w-full text-xs');
    jPhotoIn.type = 'file'; jPhotoIn.accept = 'image/*';
    let attachedPhotoDataUrl: string | null = null;
    jPhotoIn.onchange = () => {
      const f = jPhotoIn.files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => { attachedPhotoDataUrl = typeof reader.result === 'string' ? reader.result : null; };
      reader.readAsDataURL(f);
    };

    const jSaveBtn = createEl('button', 'px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold', 'Lưu Nhật ký');
    jSaveBtn.type = 'button';
    jSaveBtn.onclick = async () => {
      if (!jTitle.value.trim() && !jNote.value.trim()) return;
      await this.store.addJournalEntry({
        tripId: this.store.getActiveTrip()?.id ?? null,
        title: cleanText(jTitle.value, 140) || 'Nhật ký thực địa',
        notes: cleanText(jNote.value, 2000),
        photoRefs: attachedPhotoDataUrl ? [attachedPhotoDataUrl] : [],
        videoRefs: [],
        incidents: ''
      });
      showToast('Đã lưu nhật ký chuyến đi.', 'success');
    };
    jCard.append(jTitle, jNote, jPhotoIn, jSaveBtn);

    for (const entry of this.store.journalEntries.slice().reverse()) {
      const row = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1');
      row.appendChild(createEl('div', 'font-bold', `${entry.title} • ${new Date(entry.createdAt).toLocaleString('vi-VN')}`));
      if (entry.notes) row.appendChild(createEl('div', 'text-slate-600 dark:text-slate-300', entry.notes));
      if (entry.photoRefs.length) {
        const img = createEl('img', 'mt-1 max-h-40 rounded-lg border border-slate-200');
        img.src = entry.photoRefs[0]!;
        img.alt = entry.title;
        row.appendChild(img);
      }
      jCard.appendChild(row);
    }
    container.appendChild(jCard);

    // 4. Route & Track Comparison (Offline)
    const cmpCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    cmpCard.appendChild(createEl('h3', 'font-bold text-sm', 'So sánh Tuyến & Hành trình đã ghi (Route Comparison)'));
    const cmpCandidates = [
      ...this.store.trails.map((t) => ({
        id: `trail:${t.id}`,
        label: `[Tuyến] ${t.name}`,
        distKm: (t.distance2dMeters / 1000).toFixed(2),
        eleGain: t.eleGain !== null ? `+${Math.round(t.eleGain)}m` : '--',
        maxEle: t.maxEle !== null ? `${Math.round(t.maxEle)}m` : '--',
        duration: t.estimatedDurationMin ? `${formatDurationMs(t.estimatedDurationMin * 60_000)} (ước tính)` : '--',
        source: t.source
      })),
      ...this.store.completedTracks.map((tr) => ({
        id: `track:${tr.id}`,
        label: `[Track] ${tr.tripName}`,
        distKm: (tr.distanceMeters / 1000).toFixed(2),
        eleGain: tr.eleGain !== null ? `+${Math.round(tr.eleGain)}m` : '--',
        maxEle: tr.maxEle !== null ? `${Math.round(tr.maxEle)}m` : '--',
        duration: formatDurationMs(tr.movingTimeMs),
        source: new Date(tr.finishedAt).toLocaleDateString('vi-VN')
      }))
    ];
    if (cmpCandidates.length < 2) {
      cmpCard.appendChild(createEl('div', 'text-slate-500', 'Cần ít nhất 2 tuyến đường hoặc track đã ghi để so sánh song song.'));
    } else {
      const selRow = createEl('div', 'grid grid-cols-1 sm:grid-cols-2 gap-2');
      const selA = createEl('select', 'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold');
      const selB = createEl('select', 'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-bold');
      cmpCandidates.forEach((c, idx) => {
        const o1 = createEl('option', '', c.label); o1.value = c.id; if (idx === 0) o1.selected = true; selA.appendChild(o1);
        const o2 = createEl('option', '', c.label); o2.value = c.id; if (idx === 1) o2.selected = true; selB.appendChild(o2);
      });
      const cmpTable = createEl('div', 'grid grid-cols-3 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 font-mono text-[11px]');
      const renderCmp = () => {
        cmpTable.innerHTML = '';
        const a = cmpCandidates.find((x) => x.id === selA.value) ?? cmpCandidates[0]!;
        const b = cmpCandidates.find((x) => x.id === selB.value) ?? cmpCandidates[1]!;
        for (const [metric, va, vb] of [
          ['Chỉ số', 'Mục A', 'Mục B'],
          ['Quãng đường', `${a.distKm} km`, `${b.distKm} km`],
          ['Tổng leo', a.eleGain, b.eleGain],
          ['Độ cao tối đa', a.maxEle, b.maxEle],
          ['Thời gian', a.duration, b.duration],
          ['Nguồn / Ngày', a.source, b.source]
        ] as const) {
          cmpTable.append(
            createEl('div', 'font-bold text-slate-500', metric),
            createEl('div', 'font-bold truncate', va),
            createEl('div', 'font-bold truncate', vb)
          );
        }
      };
      selA.onchange = renderCmp;
      selB.onchange = renderCmp;
      renderCmp();
      selRow.append(selA, selB);
      cmpCard.append(selRow, cmpTable);
    }
    container.appendChild(cmpCard);
  }
}

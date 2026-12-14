import type { AppStore } from '../../core/appStore';
import { cleanPhone, cleanText, createEl } from '../../core/sanitize';
import { ANDROID_BACKGROUND_LIMIT_NOTE, MANUFACTURER_BATTERY_GUIDES } from '../../safety/batteryGuide';
import { evaluateTripReadiness } from '../../safety/readinessCheck';
import {
  buildSmsHref,
  buildSosMessage,
  EMERGENCY_GUIDE_PROTOCOLS,
  SosAudioAndStrobeController,
  type EmergencyMedicalCard,
  type IncidentLogEntry,
  type SafetyTimerState
} from '../../safety/safetyTools';
import { isAndroidNative, NativeTracking } from '../../native/nativeTrackingBridge';
import { NativeTorch } from '../../native/nativeTorchBridge';
import type { TrackerController } from '../../tracker/trackerEngine';
import { openModal, showToast } from '../feedback';

export class SafetyViewController {
  private readonly sosAudio = new SosAudioAndStrobeController();
  private timerTick: ReturnType<typeof setInterval> | null = null;
  private timerCountdownEl: HTMLElement | null = null;
  private flashlightStream: MediaStream | null = null;
  private flashlightOn = false;

  constructor(
    private readonly store: AppStore,
    private readonly tracker: TrackerController
  ) {}

  unmount(): void {
    if (this.timerTick) { clearInterval(this.timerTick); this.timerTick = null; }
    this.timerCountdownEl = null;
    this.sosAudio.stopAll((flash) => document.body.classList.toggle('invert', flash));
    if (this.flashlightOn) {
      this.flashlightOn = false;
      if (isAndroidNative()) void NativeTorch.setTorch({ enabled: false }).catch(() => undefined);
      this.flashlightStream?.getTracks().forEach((track) => track.stop());
      this.flashlightStream = null;
    }
    document.body.classList.remove('bg-white', 'invert');
  }

  private async getBatteryPct(): Promise<number | null> {
    if (typeof navigator === 'undefined' || !('getBattery' in navigator)) return null;
    try {
      const nav = navigator as Navigator & { getBattery: () => Promise<{ level: number }> };
      const b = await nav.getBattery();
      return Math.round(b.level * 100);
    } catch {
      return null;
    }
  }

  private async toggleFlashlight(): Promise<void> {
    if (this.flashlightOn) {
      this.flashlightOn = false;
      if (isAndroidNative()) {
        try { await NativeTorch.setTorch({ enabled: false }); } catch (err) { console.warn('Native torch off failed:', err); }
      }
      this.flashlightStream?.getTracks().forEach((t) => t.stop());
      this.flashlightStream = null;
      document.body.classList.remove('bg-white');
      showToast('Đã tắt đèn pin.', 'info');
      return;
    }
    try {
      if (isAndroidNative()) {
        await NativeTorch.setTorch({ enabled: true });
        this.flashlightOn = true;
        showToast('Đã bật đèn LED Flash.', 'success');
        return;
      }
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        const track = stream.getVideoTracks()[0];
        if (track) {
          await track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] });
          this.flashlightStream = stream;
          this.flashlightOn = true;
          showToast('Đã bật đèn LED Flash.', 'success');
          return;
        }
      }
    } catch {
      // Fallback honestly to screen brightness modal
    }
    openModal({
      title: 'Đèn sáng màn hình (Thiết bị không cấp quyền LED Flash)',
      buildBody: (b) => {
        const box = createEl('div', 'h-64 rounded-2xl bg-white border-2 border-slate-900 flex items-center justify-center text-slate-900 font-extrabold text-sm', 'MÀN HÌNH SÁNG KHẨN CẤP');
        b.appendChild(box);
      },
      buttons: [{ text: 'Đóng' }]
    });
  }

  async render(container: HTMLElement): Promise<void> {
    container.innerHTML = '';

    const snap = this.tracker.getSnapshot();
    const trip = this.store.getActiveTrip();
    const batPct = await this.getBatteryPct();
    const medical = (await this.store.db.getMedicalCard<EmergencyMedicalCard>()) ?? {
      fullName: '',
      bloodType: '',
      allergies: '',
      conditions: '',
      medications: '',
      emergencyContactName: '',
      emergencyContactPhone: ''
    };
    const incidents = await this.store.db.getAllIncidents<IncidentLogEntry>();
    const timerState = (await this.store.db.getSafetyTimer<SafetyTimerState>()) ?? {
      active: false,
      targetTimestampMs: null,
      emergencyPhone: medical.emergencyContactPhone || trip?.rangerPhone || '',
      note: '',
      alarmFired: false
    };

    // 1. SOS Banner Card
    const sosCard = createEl('div', 'rounded-3xl bg-gradient-to-br from-red-700 to-red-950 text-white p-5 space-y-3 shadow-lg');
    sosCard.appendChild(createEl('p', 'text-xs font-bold text-red-100', 'SAFETY CENTER • SOS THỰC ĐỊA'));
    sosCard.appendChild(createEl('h2', 'text-2xl font-extrabold', 'Trung tâm An toàn & Khẩn cấp'));
    sosCard.appendChild(
      createEl(
        'p',
        'text-xs text-red-100',
        'Ứng dụng KHÔNG tự gửi SMS hay gọi điện khi chưa có sự xác nhận của bạn, và KHÔNG hiển thị tọa độ cũ như vị trí hiện tại.'
      )
    );

    const pos = snap.lastFix
      ? { lat: snap.lastFix.lat, lon: snap.lastFix.lon, ele: snap.lastFix.ele, accuracy: snap.lastFix.accuracy, timestamp: snap.lastFix.timestamp }
      : null;
    const ageSec = pos ? Math.max(0, Math.round((Date.now() - pos.timestamp) / 1000)) : null;

    const posBox = createEl('div', 'p-3 rounded-2xl bg-black/25 font-mono text-xs space-y-1');
    posBox.appendChild(
      createEl(
        'div',
        '',
        pos
          ? `${ageSec !== null && ageSec > 60 ? 'VỊ TRÍ LẦN CUỐI' : 'Tọa độ GPS'}: ${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)} (${pos.accuracy ? `±${Math.round(pos.accuracy)}m` : 'độ chính xác không rõ'})`
          : 'Tọa độ GPS: CHƯA CÓ'
      )
    );
    posBox.appendChild(
      createEl(
        'div',
        'text-[11px] text-red-100',
        pos ? `Tuổi dữ liệu: ${ageSec} giây trước • Pin: ${batPct !== null ? `${batPct}%` : 'Không rõ'}` : `Pin: ${batPct !== null ? `${batPct}%` : 'Không rõ'}`
      )
    );
    sosCard.appendChild(posBox);

    const sosBtns = createEl('div', 'flex flex-wrap gap-2');
    const makeSosText = () =>
      buildSosMessage({
        tripName: trip?.name ?? 'Chuyến đi ngoài trời',
        location: trip?.location ?? 'Chưa xác minh',
        position: pos,
        batteryPct: batPct,
        teamCount: trip?.teamMembers.length ?? 0
      });

    const smsPrepBtn = createEl('button', 'px-4 py-2.5 rounded-xl bg-white text-red-700 text-xs font-extrabold', 'Chuẩn bị SMS SOS (Xác nhận tay)');
    smsPrepBtn.type = 'button';
    smsPrepBtn.onclick = () => {
      const txt = makeSosText();
      const targetPhone = medical.emergencyContactPhone || trip?.rangerPhone || '';
      openModal({
        title: 'Xác nhận mở ứng dụng SMS?',
        buildBody: (b) => {
          b.appendChild(createEl('p', 'text-xs text-slate-600 dark:text-slate-300', 'Kiểm tra nội dung và chọn gửi thủ công trong ứng dụng SMS. Việc gửi thành công hay không phụ thuộc sóng di động.'));
          const pre = createEl('pre', 'p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] whitespace-pre-wrap font-mono', txt);
          b.appendChild(pre);
        },
        buttons: [
          { text: 'Hủy' },
          {
            text: targetPhone ? `Mở SMS tới ${targetPhone}` : 'Mở ứng dụng SMS',
            className: 'px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white',
            onClick: () => {
              const href = targetPhone ? buildSmsHref(targetPhone, txt) : `sms:?body=${encodeURIComponent(txt)}`;
              if (href) window.location.href = href;
            }
          }
        ]
      });
    };

    const copyBtn = createEl('button', 'px-3 py-2.5 rounded-xl bg-red-900/70 border border-white/20 text-xs font-bold', 'Sao chép SOS');
    copyBtn.type = 'button';
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(makeSosText());
        showToast('Đã sao chép tin nhắn SOS!', 'success');
      } catch {
        showToast('Không sao chép tự động được.', 'warning');
      }
    };

    const whistleBtn = createEl('button', 'px-3 py-2.5 rounded-xl bg-amber-500 text-white text-xs font-bold', this.sosAudio.isWhistleRunning() ? 'Tắt còi SOS' : 'Còi SOS 3000Hz');
    whistleBtn.type = 'button';
    whistleBtn.onclick = () => {
      const on = this.sosAudio.toggleWhistle();
      whistleBtn.textContent = on ? 'Tắt còi SOS' : 'Còi SOS 3000Hz';
    };

    const strobeBtn = createEl('button', 'px-3 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold', this.sosAudio.isStrobeRunning() ? 'Tắt nháy' : 'SOS Strobe');
    strobeBtn.type = 'button';
    strobeBtn.onclick = () => {
      const on = this.sosAudio.toggleStrobe((flash) => document.body.classList.toggle('invert', flash));
      strobeBtn.textContent = on ? 'Tắt nháy' : 'SOS Strobe';
    };

    const flashBtn = createEl('button', 'px-3 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold', 'Đèn pin');
    flashBtn.type = 'button';
    flashBtn.onclick = () => void this.toggleFlashlight();

    sosBtns.append(smsPrepBtn, copyBtn, whistleBtn, strobeBtn, flashBtn);
    sosCard.appendChild(sosBtns);

    // Call Shortcuts
    const callGrid = createEl('div', 'grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1');
    const hotlines: Array<[string, string, string]> = [
      ['112', 'Cứu nạn tổng hợp (VN)', 'tel:112'],
      ['115', 'Cấp cứu y tế (VN)', 'tel:115'],
      ['114', 'PCCC & Cứu hộ (VN)', 'tel:114'],
      [
        trip?.rangerPhone || medical.emergencyContactPhone || 'Chưa nhập',
        trip?.rangerPhone ? 'Chốt / BQL chuyến đi' : 'Liên hệ khẩn cấp',
        trip?.rangerPhone ? `tel:${cleanPhone(trip.rangerPhone)}` : (medical.emergencyContactPhone ? `tel:${cleanPhone(medical.emergencyContactPhone)}` : '')
      ]
    ];
    for (const [num, lbl, href] of hotlines) {
      const a = createEl(href ? 'a' : 'div', 'p-2.5 rounded-xl bg-black/25 text-center block');
      if (href && a instanceof HTMLAnchorElement) a.href = href;
      a.appendChild(createEl('div', 'font-mono text-lg font-extrabold', num));
      a.appendChild(createEl('div', 'text-[10px] text-red-100', lbl));
      callGrid.appendChild(a);
    }
    sosCard.appendChild(callGrid);
    container.appendChild(sosCard);

    // 2. Safety Timer + Trip Readiness Check
    const topGrid = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

    const timerCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    timerCard.appendChild(createEl('h3', 'font-bold text-sm', 'Safety Timer (Hẹn giờ báo an toàn)'));
    const minsIn = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono');
    minsIn.type = 'number';
    minsIn.value = '180';
    minsIn.placeholder = 'Số phút dự kiến hoàn thành (VD: 180)';

    this.timerCountdownEl = createEl('div', 'font-mono text-lg font-extrabold text-amber-600', timerState.active && timerState.targetTimestampMs ? 'Đang đếm ngược...' : 'Chưa kích hoạt');

    const timerBtnRow = createEl('div', 'flex gap-2');
    const setTimerBtn = createEl('button', 'px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold', timerState.active ? 'Đặt lại hẹn giờ' : 'Bật Safety Timer');
    setTimerBtn.type = 'button';
    setTimerBtn.onclick = async () => {
      // Ask for notifications only after the user explicitly enables the timer.
      try {
        if (isAndroidNative()) await NativeTracking.requestNotificationPermission();
        else if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
      } catch (err) {
        console.warn('Safety Timer notification permission unavailable:', err);
      }
      const mins = Math.max(1, Number(minsIn.value) || 60);
      const next: SafetyTimerState = {
        active: true,
        targetTimestampMs: Date.now() + mins * 60_000,
        emergencyPhone: medical.emergencyContactPhone || trip?.rangerPhone || '',
        note: 'Safety Timer hết giờ',
        alarmFired: false
      };
      await this.store.db.saveSafetyTimer(next);
      showToast(`Đã đặt Safety Timer ${mins} phút.`, 'success');
      void this.render(container);
    };

    const cancelTimerBtn = createEl('button', 'px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 font-bold', 'Hủy hẹn giờ');
    cancelTimerBtn.type = 'button';
    cancelTimerBtn.onclick = async () => {
      await this.store.db.saveSafetyTimer({ ...timerState, active: false, targetTimestampMs: null, alarmFired: false });
      if (this.timerTick) { clearInterval(this.timerTick); this.timerTick = null; }
      void this.render(container);
    };
    timerBtnRow.append(setTimerBtn, cancelTimerBtn);
    timerCard.append(createEl('div', 'font-semibold', 'Thời gian đếm ngược (phút):'), minsIn, this.timerCountdownEl, timerBtnRow);
    timerCard.appendChild(createEl('p', 'text-[11px] leading-relaxed text-amber-700 dark:text-amber-300', 'Lưu ý: Safety Timer của WebView/PWA cần ứng dụng còn được hệ thống duy trì. Android có thể trì hoãn khi tiến trình bị dừng; đây không phải báo thức hệ thống chính xác và không thay thế việc báo giờ quay đầu cho cả nhóm. Khi hết giờ, ứng dụng sẽ cảnh báo nhưng không tự gọi hay gửi SMS.'));

    if (this.timerTick) clearInterval(this.timerTick);
    if (timerState.active && timerState.targetTimestampMs) {
      const updateTick = () => {
        const rem = (timerState.targetTimestampMs ?? 0) - Date.now();
        if (!this.timerCountdownEl) return;
        if (rem <= 0) {
          this.timerCountdownEl.textContent = 'HẾT GIỜ SAFETY TIMER! Hãy xác nhận an toàn hoặc gửi SMS.';
          if (!timerState.alarmFired) {
            timerState.alarmFired = true;
            void this.store.db.saveSafetyTimer(timerState);
            if ('vibrate' in navigator) navigator.vibrate([500, 200, 500]);
            if ('Notification' in window && Notification.permission === 'granted') {
              new Notification('▲ LE DUONG TREKKING – Safety Timer', { body: 'Đã quá giờ dự kiến hoàn thành chuyến đi!' });
            }
            showToast('Safety Timer đã hết giờ. Mở Trung tâm An toàn và tự xác nhận liên hệ nếu cần.', 'warning');
          }
        } else {
          const m = Math.floor(rem / 60000);
          const s = Math.floor((rem % 60000) / 1000);
          this.timerCountdownEl.textContent = `Còn lại: ${m} phút ${s} giây`;
        }
      };
      updateTick();
      this.timerTick = setInterval(updateTick, 1000);
    }
    topGrid.appendChild(timerCard);

    // Trip Readiness Check
    const readyCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs');
    const readyHead = createEl('div', 'flex items-center justify-between');
    readyHead.appendChild(createEl('h3', 'font-bold text-sm', 'Kiểm tra Sẵn sàng Xuất phát'));

    const packs = await this.store.db.getAllRegionPacks();
    let gpsPerm: 'granted' | 'prompt' | 'denied' | 'unknown' = 'unknown';
    try {
      const st = await navigator.permissions?.query({ name: 'geolocation' });
      if (st) gpsPerm = st.state;
    } catch {}
    let isIgnoringBatOpt: boolean | null = null;
    if (isAndroidNative()) {
      try { isIgnoringBatOpt = (await NativeTracking.isIgnoringBatteryOptimizations()).ignoring; } catch {}
    }
    let availBytes: number | null = null;
    try {
      const est = await navigator.storage?.estimate();
      if (est?.quota && est?.usage !== undefined) availBytes = est.quota - est.usage;
    } catch {}

    const report = evaluateTripReadiness({
      hasRegionPack: packs.length > 0,
      hasTrail: Boolean(this.store.getActiveTrail()),
      hasDem: packs.some((p) => p.manifest.files.some((f) => f.kind === 'dem')),
      storageAvailableBytes: availBytes,
      gpsPermissionState: gpsPerm,
      notificationPermission: typeof Notification !== 'undefined' ? Notification.permission : 'unknown',
      batteryPct: batPct,
      isIgnoringBatteryOpt: isIgnoringBatOpt,
      checklistMandatoryMissingCount: (trip?.checklist ?? []).filter((c) => c.priority === 'Bắt buộc' && !c.checked).length,
      hasEmergencyContact: Boolean(cleanPhone(medical.emergencyContactPhone) || cleanPhone(trip?.rangerPhone)),
      weatherCacheUpdatedAt: null,
      lastBackupAt: this.store.settings.lastBackupAt
    });

    const ovBadge = createEl(
      'span',
      `px-2.5 py-1 rounded-full font-extrabold text-[11px] ${
        report.overall === 'READY'
          ? 'bg-emerald-100 text-emerald-800'
          : report.overall === 'NEEDS ATTENTION'
            ? 'bg-amber-100 text-amber-800'
            : 'bg-red-100 text-red-800'
      }`,
      report.overall
    );
    readyHead.appendChild(ovBadge);
    readyCard.appendChild(readyHead);

    for (const item of report.items) {
      const row = createEl('div', 'p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-start justify-between gap-2');
      const l = createEl('div', 'min-w-0');
      l.appendChild(createEl('div', 'font-bold', item.label));
      l.appendChild(createEl('div', 'text-[11px] muted-text text-slate-500', `${item.detail}${item.status !== 'ok' ? ` → ${item.fixHint}` : ''}`));
      const stBadge = createEl(
        'span',
        `px-1.5 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
          item.status === 'ok' ? 'bg-emerald-600 text-white' : item.status === 'warn' ? 'bg-amber-500 text-white' : 'bg-red-600 text-white'
        }`,
        item.status.toUpperCase()
      );
      row.append(l, stBadge);
      readyCard.appendChild(row);
    }
    topGrid.appendChild(readyCard);
    container.appendChild(topGrid);

    // 3. Medical Card + Incident Log + Offline Guide
    const midGrid = createEl('div', 'grid grid-cols-1 lg:grid-cols-2 gap-4');

    const medCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs');
    medCard.appendChild(createEl('h3', 'font-bold text-sm', 'Thẻ Y tế Khẩn cấp (Lưu cục bộ)'));
    const mName = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5');
    mName.placeholder = 'Họ và tên'; mName.value = medical.fullName;
    const mBlood = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5');
    mBlood.placeholder = 'Nhóm máu (VD: O+, A+...)'; mBlood.value = medical.bloodType;
    const mAllergy = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5');
    mAllergy.placeholder = 'Dị ứng / Bệnh nền'; mAllergy.value = medical.allergies;
    const mPhone = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 font-mono');
    mPhone.placeholder = 'SĐT Người thân khẩn cấp'; mPhone.value = medical.emergencyContactPhone;
    const saveMedBtn = createEl('button', 'px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold', 'Lưu Thẻ Y tế');
    saveMedBtn.type = 'button';
    saveMedBtn.onclick = async () => {
      await this.store.db.saveMedicalCard({
        ...medical,
        fullName: cleanText(mName.value, 100),
        bloodType: cleanText(mBlood.value, 20),
        allergies: cleanText(mAllergy.value, 200),
        emergencyContactPhone: cleanPhone(mPhone.value)
      });
      showToast('Đã lưu Thẻ Y tế Khẩn cấp vào bộ nhớ máy.', 'success');
    };
    medCard.append(mName, mBlood, mAllergy, mPhone, saveMedBtn);
    midGrid.appendChild(medCard);

    const incCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs');
    incCard.appendChild(createEl('h3', 'font-bold text-sm', `Nhật ký Sự cố (${incidents.length})`));
    const incTitle = createEl('input', 'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5');
    incTitle.placeholder = 'Tiêu đề sự cố (VD: Bong gân, sạt lở, hết nước...)';
    const incBtn = createEl('button', 'px-3.5 py-2 rounded-xl bg-red-600 text-white font-bold', 'Ghi nhật ký sự cố');
    incBtn.type = 'button';
    incBtn.onclick = async () => {
      if (!incTitle.value.trim()) return;
      await this.store.db.saveIncident({
        id: `inc-${Date.now()}`,
        timestamp: new Date().toISOString(),
        title: cleanText(incTitle.value, 140),
        detail: '',
        lat: pos?.lat ?? null,
        lon: pos?.lon ?? null
      });
      showToast('Đã ghi nhận sự cố.', 'info');
      void this.render(container);
    };
    incCard.append(incTitle, incBtn);
    for (const inc of incidents.slice(-5).reverse()) {
      incCard.appendChild(createEl('div', 'p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60', `${new Date(inc.timestamp).toLocaleString('vi-VN')} • ${inc.title}`));
    }
    midGrid.appendChild(incCard);
    container.appendChild(midGrid);

    // 4. Manufacturer Battery Optimization Guide + Emergency Protocols
    const batCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 text-xs');
    batCard.appendChild(createEl('h3', 'font-bold text-sm', 'Hướng dẫn Tối ưu Pin GPS nền theo Hãng Android'));
    batCard.appendChild(createEl('p', 'text-amber-700 dark:text-amber-300 font-semibold', ANDROID_BACKGROUND_LIMIT_NOTE));
    const bGrid = createEl('div', 'grid grid-cols-1 md:grid-cols-2 gap-2.5');
    for (const g of MANUFACTURER_BATTERY_GUIDES) {
      const box = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1');
      box.appendChild(createEl('div', 'font-extrabold text-emerald-700 dark:text-emerald-400', `${g.brand} (${g.osSkin})`));
      box.appendChild(createEl('div', '', `• Auto Start: ${g.autoStart}`));
      box.appendChild(createEl('div', '', `• Pin: ${g.batteryOpt}`));
      box.appendChild(createEl('div', '', `• Chạy nền: ${g.backgroundActivity}`));
      box.appendChild(createEl('div', '', `• Khóa Recents: ${g.lockRecents}`));
      bGrid.appendChild(box);
    }
    batCard.appendChild(bGrid);
    container.appendChild(batCard);

    const protoCard = createEl('div', 'surface-card rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-xs');
    protoCard.appendChild(createEl('h3', 'font-bold text-sm', 'Cẩm nang Xử lý Khẩn cấp Offline'));
    for (const p of EMERGENCY_GUIDE_PROTOCOLS) {
      const box = createEl('div', 'p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1');
      box.appendChild(createEl('div', 'font-bold', p.title));
      for (const s of p.steps) box.appendChild(createEl('div', 'text-slate-600 dark:text-slate-300', `– ${s}`));
      protoCard.appendChild(box);
    }
    container.appendChild(protoCard);
  }
}

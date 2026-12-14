import { cleanPhone, cleanText } from '../core/sanitize';

export interface SosPositionInput {
  lat: number;
  lon: number;
  ele: number | null;
  accuracy: number | null;
  timestamp: number;
}

export interface EmergencyMedicalCard {
  fullName: string;
  bloodType: string;
  allergies: string;
  conditions: string;
  medications: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
}

export interface IncidentLogEntry {
  id: string;
  timestamp: string;
  title: string;
  detail: string;
  lat: number | null;
  lon: number | null;
}

export interface SafetyTimerState {
  active: boolean;
  targetTimestampMs: number | null;
  emergencyPhone: string;
  note: string;
  alarmFired: boolean;
}

/**
 * Build honest SOS text clearly distinguishing live GPS vs aged Last Known Position
 * (never presents stale coordinates as current location).
 */
export function buildSosMessage(opts: {
  tripName: string;
  location: string;
  position: SosPositionInput | null;
  batteryPct: number | null;
  teamCount: number;
  nowMs?: number;
}): string {
  const now = opts.nowMs ?? Date.now();
  let coordBlock = 'Tọa độ GPS: KHÔNG CÓ (chưa khóa được tín hiệu vệ tinh).';

  if (opts.position) {
    const ageSec = Math.max(0, Math.round((now - opts.position.timestamp) / 1000));
    const ageLabel = ageSec < 90 ? `${ageSec} giây trước` : `${Math.round(ageSec / 60)} phút trước`;
    const isFresh = ageSec <= 60;
    const posTitle = isFresh
      ? `Tọa độ GPS hiện tại (${ageLabel})`
      : `VỊ TRÍ LẦN CUỐI ĐƯỢC GHI NHẬN (${ageLabel}, có thể đã cũ)`;
    const accLabel =
      opts.position.accuracy !== null && Number.isFinite(opts.position.accuracy) && opts.position.accuracy > 0
        ? `±${Math.round(opts.position.accuracy)}m`
        : 'độ chính xác không rõ';
    const eleLabel =
      opts.position.ele !== null && Number.isFinite(opts.position.ele)
        ? `${Math.round(opts.position.ele)}m`
        : 'Không rõ';

    coordBlock = [
      `${posTitle}: ${opts.position.lat.toFixed(6)}, ${opts.position.lon.toFixed(6)} (${accLabel})`,
      `Thời điểm tọa độ: ${new Date(opts.position.timestamp).toLocaleString('vi-VN')}`,
      `Độ cao: ${eleLabel}`,
      `Bản đồ: https://maps.google.com/?q=${opts.position.lat.toFixed(6)},${opts.position.lon.toFixed(6)}`
    ].join('\n');
  }

  return [
    '🆘 TÍN HIỆU CẦN HỖ TRỢ KHẨN CẤP (SOS)',
    `Chuyến đi: ${cleanText(opts.tripName, 120)}`,
    `Địa điểm: ${cleanText(opts.location, 160)}`,
    coordBlock,
    `Pin thiết bị: ${opts.batteryPct !== null ? `${opts.batteryPct}%` : 'Không rõ'}`,
    `Quân số đoàn: ${opts.teamCount} người`,
    `Thời điểm tạo tin: ${new Date(now).toLocaleString('vi-VN')}`
  ].join('\n');
}

export function buildSmsHref(phone: string, bodyText: string): string | null {
  const clean = cleanPhone(phone);
  if (!clean) return null;
  return `sms:${clean}?body=${encodeURIComponent(bodyText)}`;
}

export class SosAudioAndStrobeController {
  private audioCtx: AudioContext | null = null;
  private whistleTimer: ReturnType<typeof setInterval> | null = null;
  private strobeTimer: ReturnType<typeof setInterval> | null = null;

  isWhistleRunning(): boolean {
    return this.whistleTimer !== null;
  }

  isStrobeRunning(): boolean {
    return this.strobeTimer !== null;
  }

  toggleWhistle(): boolean {
    if (this.whistleTimer !== null) {
      clearInterval(this.whistleTimer);
      this.whistleTimer = null;
      return false;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.audioCtx && Ctx) this.audioCtx = new Ctx();
    if (!this.audioCtx) return false;

    const playSos = () => {
      if (!this.audioCtx) return;
      const timings = [
        { d: 0.15, g: 0.15 }, { d: 0.15, g: 0.15 }, { d: 0.15, g: 0.35 },
        { d: 0.45, g: 0.15 }, { d: 0.45, g: 0.15 }, { d: 0.45, g: 0.35 },
        { d: 0.15, g: 0.15 }, { d: 0.15, g: 0.15 }, { d: 0.15, g: 0.8 }
      ];
      let off = this.audioCtx.currentTime;
      for (const t of timings) {
        const osc = this.audioCtx.createOscillator();
        const gain = this.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(3000, off);
        gain.gain.setValueAtTime(0.45, off);
        osc.connect(gain);
        gain.connect(this.audioCtx.destination);
        osc.start(off);
        osc.stop(off + t.d);
        off += t.d + t.g;
      }
    };
    playSos();
    this.whistleTimer = setInterval(playSos, 4200);
    return true;
  }

  toggleStrobe(onToggleClass: (flashOn: boolean) => void): boolean {
    if (this.strobeTimer !== null) {
      clearInterval(this.strobeTimer);
      this.strobeTimer = null;
      onToggleClass(false);
      return false;
    }
    let state = false;
    this.strobeTimer = setInterval(() => {
      state = !state;
      onToggleClass(state);
    }, 320);
    return true;
  }

  stopAll(onToggleClass?: (flashOn: boolean) => void): void {
    if (this.whistleTimer !== null) {
      clearInterval(this.whistleTimer);
      this.whistleTimer = null;
    }
    if (this.strobeTimer !== null) {
      clearInterval(this.strobeTimer);
      this.strobeTimer = null;
      onToggleClass?.(false);
    }
  }
}

export const EMERGENCY_GUIDE_PROTOCOLS = [
  {
    title: '1. Lạc đường / Mất dấu lối mòn (Quy tắc S.T.O.P)',
    steps: [
      'S (Sit): Dừng lại ngay lập tức, không chạy tán loạn tìm đường.',
      'T (Think): Kiểm tra vết track GPS đã ghi và nhớ lại mốc cuối cùng vừa đi qua.',
      'O (Observe): Kiểm tra pin, tọa độ, sóng điện thoại và lắng nghe tiếng còi/gọi của đoàn.',
      'P (Plan): Không tự ý tụt xuống khe suối rậm. Phát còi SOS (3 ngắn – 3 dài – 3 ngắn) và dùng Backtrack theo vết đã ghi nếu có tín hiệu GPS an toàn.'
    ]
  },
  {
    title: '2. Bong gân cổ chân & Chuột rút',
    steps: [
      'Dừng di chuyển ngay, ngồi ở mặt phẳng an toàn.',
      'Áp dụng R.I.C.E cho bong gân: Rest (nghỉ) – Ice/Cold (chườm mát) – Compression (băng ép nhẹ) – Elevation (kê cao).',
      'Chuột rút: giãn cơ nhẹ và bổ sung nước điện giải.'
    ]
  },
  {
    title: '3. Sốc nhiệt & Hạ thân nhiệt',
    steps: [
      'Nghi sốc nhiệt nặng (lú lẫn, ngất): gọi cứu hộ ngay, làm mát tích cực, không ép người rối loạn ý thức uống nước.',
      'Hạ thân nhiệt: thay đồ khô, mặc áo khoác chắn gió và áo mưa giữ nhiệt.'
    ]
  }
];

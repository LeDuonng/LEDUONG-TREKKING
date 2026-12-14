import type { QualityMode } from './regionPackTypes';

export interface QualityPreset {
  mode: QualityMode;
  pixelRatio: number;
  antialias: boolean;
  demMaxZoom: number;
  maxTileCacheSize: number;
  maxPitch: number;
  hudIntervalMs: number; // >= 100ms (max 10Hz), default 200ms (5Hz)
}

export function resolveQualityPreset(mode: QualityMode, deviceDpr = 1): QualityPreset {
  const safeDpr = Math.max(1, deviceDpr || 1);
  switch (mode) {
    case 'smooth':
      return {
        mode,
        pixelRatio: 1.0,
        antialias: false,
        demMaxZoom: 13,
        maxTileCacheSize: 64,
        maxPitch: 68,
        hudIntervalMs: 250
      };
    case 'high':
      return {
        mode,
        pixelRatio: Math.min(1.5, safeDpr),
        antialias: true,
        demMaxZoom: 15,
        maxTileCacheSize: 160,
        maxPitch: 80,
        hudIntervalMs: 120
      };
    case 'balanced':
    case 'adaptive':
    default:
      return {
        mode,
        pixelRatio: Math.min(1.35, safeDpr),
        antialias: false,
        demMaxZoom: 14,
        maxTileCacheSize: 96,
        maxPitch: 75,
        hudIntervalMs: 200
      };
  }
}

export class PerformanceController {
  private mode: QualityMode = 'balanced';
  private frameTimesMs: number[] = [];
  private lowBatteryWarned = false;
  private onLowBatteryRecommend?: (pct: number) => void;
  private onAdaptiveDownshift?: (newPreset: QualityPreset) => void;

  setMode(mode: QualityMode): QualityPreset {
    this.mode = mode;
    this.frameTimesMs = [];
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    return resolveQualityPreset(mode, dpr);
  }

  getMode(): QualityMode {
    return this.mode;
  }

  recordFrameDelta(dtMs: number): void {
    if (dtMs <= 0 || dtMs > 500) return;
    this.frameTimesMs.push(dtMs);
    if (this.frameTimesMs.length > 90) this.frameTimesMs.shift();

    if (this.mode === 'adaptive' && this.frameTimesMs.length >= 60) {
      const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
      const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
      if (p95 > 33.5) {
        this.frameTimesMs = [];
        this.mode = 'smooth';
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        this.onAdaptiveDownshift?.(resolveQualityPreset('smooth', dpr));
      }
    }
  }

  getMetricsSummary(): { frames: number; avgMs: number | null; p95Ms: number | null; fps: number | null } {
    if (!this.frameTimesMs.length) return { frames: 0, avgMs: null, p95Ms: null, fps: null };
    const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
    const avg = this.frameTimesMs.reduce((a, b) => a + b, 0) / this.frameTimesMs.length;
    const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? avg;
    return {
      frames: this.frameTimesMs.length,
      avgMs: Number(avg.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      fps: avg > 0 ? Number((1000 / avg).toFixed(1)) : null
    };
  }

  bindCallbacks(opts: {
    onLowBatteryRecommend?: (pct: number) => void;
    onAdaptiveDownshift?: (newPreset: QualityPreset) => void;
  }): void {
    this.onLowBatteryRecommend = opts.onLowBatteryRecommend;
    this.onAdaptiveDownshift = opts.onAdaptiveDownshift;
  }

  async checkBatteryStatus(): Promise<{ levelPct: number | null; charging: boolean | null }> {
    if (typeof navigator === 'undefined' || !('getBattery' in navigator)) {
      return { levelPct: null, charging: null };
    }
    try {
      const nav = navigator as Navigator & { getBattery: () => Promise<{ level: number; charging: boolean }> };
      const bat = await nav.getBattery();
      const pct = Math.round(bat.level * 100);
      if (pct < 20 && !bat.charging && !this.lowBatteryWarned) {
        this.lowBatteryWarned = true;
        this.onLowBatteryRecommend?.(pct);
      }
      return { levelPct: pct, charging: bat.charging };
    } catch {
      return { levelPct: null, charging: null };
    }
  }
}

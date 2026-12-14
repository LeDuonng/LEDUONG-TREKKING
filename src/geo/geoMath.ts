import type { GeoPoint } from '../core/types';

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function distance3dMeters(
  lat1: number,
  lon1: number,
  ele1: number | null,
  lat2: number,
  lon2: number,
  ele2: number | null
): number {
  const d2d = haversineMeters(lat1, lon1, lat2, lon2);
  if (ele1 !== null && ele2 !== null && Number.isFinite(ele1) && Number.isFinite(ele2)) {
    return Math.hypot(d2d, ele2 - ele1);
  }
  return d2d;
}

export function pointToSegmentMeters(
  pLat: number,
  pLon: number,
  aLat: number,
  aLon: number,
  bLat: number,
  bLon: number
): number {
  const latScale = 111320;
  const lonScale = 111320 * Math.cos(toRad(pLat));

  const px = pLon * lonScale;
  const py = pLat * latScale;
  const ax = aLon * lonScale;
  const ay = aLat * latScale;
  const bx = bLon * lonScale;
  const by = bLat * latScale;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  if (lenSq === 0) return Math.hypot(px - ax, py - ay);

  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));

  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function distanceToPolylineMeters(lat: number, lon: number, segments: GeoPoint[][]): number | null {
  if (!segments.length) return null;
  let minDist = Infinity;
  for (const segment of segments) {
    if (!segment.length) continue;
    if (segment.length === 1) {
      const pt = segment[0]!;
      const d = haversineMeters(lat, lon, pt.lat, pt.lon);
      if (d < minDist) minDist = d;
      continue;
    }
    for (let i = 0; i < segment.length - 1; i++) {
      const a = segment[i]!;
      const b = segment[i + 1]!;
      const d = pointToSegmentMeters(lat, lon, a.lat, a.lon, b.lat, b.lon);
      if (d < minDist) minDist = d;
    }
  }
  return Number.isFinite(minDist) ? minDist : null;
}

export function computeSegmentsMetrics(segments: GeoPoint[][]): {
  distance2dMeters: number;
  distance3dMeters: number;
  hasElevation: boolean;
  eleGain: number | null;
  eleLoss: number | null;
  minEle: number | null;
  maxEle: number | null;
  pointCount: number;
} {
  let distance2dMeters = 0;
  let distance3d = 0;
  let eleGain = 0;
  let eleLoss = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let hasElevation = false;
  let pointCount = 0;

  for (const segment of segments) {
    pointCount += segment.length;
    for (let i = 0; i < segment.length; i++) {
      const pt = segment[i]!;
      if (pt.ele !== null && Number.isFinite(pt.ele)) {
        hasElevation = true;
        if (pt.ele < minEle) minEle = pt.ele;
        if (pt.ele > maxEle) maxEle = pt.ele;
      }
      if (i > 0) {
        const prev = segment[i - 1]!;
        distance2dMeters += haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
        distance3d += distance3dMeters(prev.lat, prev.lon, prev.ele, pt.lat, pt.lon, pt.ele);
        if (pt.ele !== null && prev.ele !== null && Number.isFinite(pt.ele) && Number.isFinite(prev.ele)) {
          const diff = pt.ele - prev.ele;
          if (diff > 1.5) eleGain += diff;
          else if (diff < -1.5) eleLoss += Math.abs(diff);
        }
      }
    }
  }

  return {
    distance2dMeters,
    distance3dMeters: distance3d,
    hasElevation,
    eleGain: hasElevation ? Math.round(eleGain) : null,
    eleLoss: hasElevation ? Math.round(eleLoss) : null,
    minEle: hasElevation ? Math.round(minEle) : null,
    maxEle: hasElevation ? Math.round(maxEle) : null,
    pointCount
  };
}

/**
 * Decimate numeric series without losing min/max envelope for canvas chart rendering.
 */
export function decimateChartValues(values: number[], maxPoints = 500): number[] {
  if (values.length <= maxPoints) return values;
  const bucketSize = Math.ceil(values.length / Math.floor(maxPoints / 2));
  const out: number[] = [];
  for (let i = 0; i < values.length; i += bucketSize) {
    let min = Infinity;
    let max = -Infinity;
    let minIdx = i;
    let maxIdx = i;
    const end = Math.min(values.length, i + bucketSize);
    for (let j = i; j < end; j++) {
      const v = values[j]!;
      if (!Number.isFinite(v)) continue;
      if (v < min) { min = v; minIdx = j; }
      if (v > max) { max = v; maxIdx = j; }
    }
    if (Number.isFinite(min)) {
      if (minIdx <= maxIdx) {
        out.push(min);
        if (maxIdx !== minIdx) out.push(max);
      } else {
        out.push(max, min);
      }
    }
  }
  return out;
}

export interface KalmanFilterState {
  originLat: number;
  originLon: number;
  lonScale: number;
  latScale: number;
  x: number;
  y: number;
  pX: number;
  pY: number;
  anchorX: number;
  anchorY: number;
  lastTimestamp: number;
  anchorTimestamp: number;
}

export interface UnifiedGpsSampleInput {
  lat: number;
  lon: number;
  ele?: number | null;
  accuracy?: number | null;
  speed?: number | null;
  timestampMs: number;
  segmentId?: number;
}

/**
 * Unified 2D Kalman GPS processor preserving V2.6.3 parameters:
 * - Process noise Q = 0.36 * dt
 * - Anchor threshold max(4m, 0.7 * accuracy)
 * - Segment split on gap > 30s or jump > 500m
 * Fixes V2.6.3 audit bugs: deduplicates dt <= 0 timestamps and avoids stationary nativeSpeed leaks.
 */
export class UnifiedKalmanTracker {
  distanceMeters = 0;
  movingTimeMs = 0;
  gpsGapTimeMs = 0;
  segments: GeoPoint[][] = [];
  lastRaw: UnifiedGpsSampleInput | null = null;
  lastNativeSegmentId: number | null = null;
  pendingBreak = false;
  filter: KalmanFilterState | null = null;

  private resetFilter(pt: UnifiedGpsSampleInput): void {
    const acc = pt.accuracy !== null && pt.accuracy !== undefined && Number.isFinite(pt.accuracy) && pt.accuracy > 0 ? pt.accuracy : 6;
    const r = Math.max(2, acc) ** 2;
    this.filter = {
      originLat: pt.lat,
      originLon: pt.lon,
      lonScale: 111320 * Math.max(0.05, Math.cos((pt.lat * Math.PI) / 180)),
      latScale: 110540,
      x: 0,
      y: 0,
      pX: r,
      pY: r,
      anchorX: 0,
      anchorY: 0,
      lastTimestamp: pt.timestampMs,
      anchorTimestamp: pt.timestampMs
    };
  }

  ingest(sample: UnifiedGpsSampleInput): { accepted: boolean; startNewSegment: boolean; point: GeoPoint | null } {
    const { lat, lon, timestampMs } = sample;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return { accepted: false, startNewSegment: false, point: null };
    }
    if (this.lastRaw && timestampMs <= this.lastRaw.timestampMs) {
      return { accepted: false, startNewSegment: false, point: null };
    }

    const accKnown = sample.accuracy !== null && sample.accuracy !== undefined && Number.isFinite(sample.accuracy) && sample.accuracy > 0;
    if (accKnown && sample.accuracy! > 45) {
      this.pendingBreak = true;
      return { accepted: false, startNewSegment: false, point: null };
    }

    const segId = sample.segmentId ?? 1;
    let startNewSegment = !this.segments.length || this.pendingBreak;
    if (this.lastNativeSegmentId !== null && segId !== this.lastNativeSegmentId) {
      startNewSegment = true;
    }

    let dtSec: number | null = null;
    if (this.lastRaw) {
      dtSec = (timestampMs - this.lastRaw.timestampMs) / 1000;
      const step = haversineMeters(this.lastRaw.lat, this.lastRaw.lon, lat, lon);
      if (dtSec > 30 || step > 500) {
        startNewSegment = true;
      }
    }

    let outLat = lat;
    let outLon = lon;
    let speedKmh = 0;

    if (startNewSegment) {
      if (this.lastRaw && dtSec !== null && dtSec > 0 && (this.lastNativeSegmentId === null || this.lastNativeSegmentId === segId)) {
        this.gpsGapTimeMs += Math.min(dtSec * 1000, 24 * 60 * 60 * 1000);
      }
      this.resetFilter(sample);
      this.segments.push([]);
      this.pendingBreak = false;
    } else if (this.lastRaw && dtSec !== null && dtSec > 0 && dtSec <= 30) {
      if (!this.filter) this.resetFilter(this.lastRaw);
      const f = this.filter!;
      const acc = accKnown ? sample.accuracy! : 6;
      const r = Math.max(2, acc) ** 2;
      const rawX = (lon - f.originLon) * f.lonScale;
      const rawY = (lat - f.originLat) * f.latScale;
      const dt = Math.max(0.2, Math.min(30, dtSec));
      const q = 0.36 * dt;
      const predPX = f.pX + q;
      const predPY = f.pY + q;
      const kX = predPX / (predPX + r);
      const kY = predPY / (predPY + r);
      const prevX = f.x;
      const prevY = f.y;
      f.x += kX * (rawX - f.x);
      f.y += kY * (rawY - f.y);
      f.pX = Math.max(0.01, (1 - kX) * predPX);
      f.pY = Math.max(0.01, (1 - kY) * predPY);

      const stepAnchor = Math.hypot(f.x - f.anchorX, f.y - f.anchorY);
      const anchorThreshold = Math.max(4, 0.7 * acc);
      if (stepAnchor >= anchorThreshold) {
        this.distanceMeters += stepAnchor;
        f.anchorX = f.x;
        f.anchorY = f.y;
        f.anchorTimestamp = timestampMs;
      }

      const filteredStep = Math.hypot(f.x - prevX, f.y - prevY);
      const rawFilteredSpeed = (filteredStep / dt) * 3.6;
      speedKmh = Number.isFinite(rawFilteredSpeed) && rawFilteredSpeed > 0.8 ? Math.min(35, rawFilteredSpeed) : 0;
      f.lastTimestamp = timestampMs;
      this.movingTimeMs += dtSec * 1000;
      outLat = f.originLat + f.y / f.latScale;
      outLon = f.originLon + f.x / f.lonScale;
    }

    const pt: GeoPoint = {
      lat: outLat,
      lon: outLon,
      ele: sample.ele !== undefined && sample.ele !== null && Number.isFinite(sample.ele) ? sample.ele : null,
      timestamp: timestampMs,
      accuracy: accKnown ? sample.accuracy! : null,
      speedKmh
    };
    this.segments[this.segments.length - 1]!.push(pt);
    this.lastRaw = sample;
    this.lastNativeSegmentId = segId;
    return { accepted: true, startNewSegment, point: pt };
  }
}

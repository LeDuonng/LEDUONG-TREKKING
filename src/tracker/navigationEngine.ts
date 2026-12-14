import type { GeoPoint, Trail, Waypoint } from '../core/types';
import { distanceToPolylineMeters, haversineMeters } from '../geo/geoMath';
import { estimateTerrainEtaMs } from './trackerStats';

export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLon = toR(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toR(lat2));
  const x = Math.cos(toR(lat1)) * Math.sin(toR(lat2)) - Math.sin(toR(lat1)) * Math.cos(toR(lat2)) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface RouteProgressSnapshot {
  progressPct: number;
  distanceRemainingM: number;
  elevationRemainingM: number | null;
  distanceToRouteM: number;
  etaMs: number;
  nextWaypoint: { waypoint: Waypoint; distanceM: number; bearingDeg: number } | null;
}

export function evaluateRouteProgress(
  lat: number,
  lon: number,
  trail: Trail,
  recentAvgSpeedKmh: number | null
): RouteProgressSnapshot | null {
  const segments = trail.segments.filter((s) => s.length > 0);
  if (!segments.length) return null;

  let nearestDist = Infinity;
  let nearestSeg = 0;
  let nearestIdx = 0;
  segments.forEach((seg, si) => {
    seg.forEach((pt, pi) => {
      const d = haversineMeters(lat, lon, pt.lat, pt.lon);
      if (d < nearestDist) {
        nearestDist = d;
        nearestSeg = si;
        nearestIdx = pi;
      }
    });
  });

  if (!Number.isFinite(nearestDist)) return null;

  let remainingM = 0;
  let remainingAscent = 0;
  let hasEle = false;
  for (let si = nearestSeg; si < segments.length; si++) {
    const seg = segments[si]!;
    const from = si === nearestSeg ? nearestIdx : 0;
    for (let i = from; i < seg.length - 1; i++) {
      const a = seg[i]!;
      const b = seg[i + 1]!;
      remainingM += haversineMeters(a.lat, a.lon, b.lat, b.lon);
      if (a.ele !== null && b.ele !== null) {
        hasEle = true;
        const diff = b.ele - a.ele;
        if (diff > 1.5) remainingAscent += diff;
      }
    }
  }

  const totalM = Math.max(1, trail.distance2dMeters);
  const progressPct = Math.max(0, Math.min(100, Math.round(((totalM - remainingM) / totalM) * 100)));
  const eta = estimateTerrainEtaMs(remainingM, hasEle ? remainingAscent : null, recentAvgSpeedKmh);

  let nextWp: RouteProgressSnapshot['nextWaypoint'] = null;
  for (const wp of trail.waypoints) {
    const d = haversineMeters(lat, lon, wp.lat, wp.lon);
    if (!nextWp || d < nextWp.distanceM) {
      nextWp = { waypoint: wp, distanceM: Math.round(d), bearingDeg: Math.round(bearingDegrees(lat, lon, wp.lat, wp.lon)) };
    }
  }

  return {
    progressPct,
    distanceRemainingM: Math.round(remainingM),
    elevationRemainingM: hasEle ? Math.round(remainingAscent) : null,
    distanceToRouteM: Math.round(nearestDist),
    etaMs: eta.etaMs,
    nextWaypoint: nextWp
  };
}

export interface OffRouteEvaluation {
  status: 'ok' | 'offroute' | 'uncertain' | 'muted';
  distanceM: number | null;
  effectiveThresholdM: number;
  shouldTriggerAlarm: boolean;
  message: string;
}

/**
 * Off-route detector with accuracy compensation, 3-sample debounce,
 * 0.8x hysteresis to clear alarm, and 15s alarm cooldown.
 */
export class OffRouteDetector {
  private consecutiveOutCount = 0;
  private isAlertActive = false;
  private muted = false;
  private lastAlarmAtMs = -Infinity;

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  reset(): void {
    this.consecutiveOutCount = 0;
    this.isAlertActive = false;
    this.muted = false;
  }

  evaluate(
    lat: number,
    lon: number,
    accuracyM: number | null,
    thresholdM: number,
    segments: GeoPoint[][],
    nowMs = Date.now()
  ): OffRouteEvaluation {
    if (!segments.some((s) => s.length >= 2)) {
      return { status: 'uncertain', distanceM: null, effectiveThresholdM: thresholdM, shouldTriggerAlarm: false, message: 'Chưa nạp tuyến GPX' };
    }
    if (accuracyM === null || !Number.isFinite(accuracyM) || accuracyM <= 0 || accuracyM > 45) {
      return {
        status: 'uncertain',
        distanceM: null,
        effectiveThresholdM: thresholdM,
        shouldTriggerAlarm: false,
        message: accuracyM && accuracyM > 45 ? `GPS yếu (±${Math.round(accuracyM)}m), tạm hoãn cảnh báo lệch tuyến` : 'Thiếu sai số GPS'
      };
    }

    const dist = distanceToPolylineMeters(lat, lon, segments);
    if (dist === null) {
      return { status: 'uncertain', distanceM: null, effectiveThresholdM: thresholdM, shouldTriggerAlarm: false, message: 'Không tính được khoảng cách' };
    }

    const effectiveThreshold = thresholdM + Math.min(accuracyM, 45);
    const clearThreshold = Math.max(15, thresholdM * 0.8);

    if (dist > effectiveThreshold) {
      this.consecutiveOutCount++;
      if (this.consecutiveOutCount >= 3) {
        this.isAlertActive = true;
      }
    } else if (dist <= clearThreshold) {
      // Hysteresis: must move clearly back inside 0.8x threshold to clear alarm
      this.consecutiveOutCount = 0;
      this.isAlertActive = false;
      this.muted = false;
    } else {
      // Between clearThreshold and effectiveThreshold: hold state without incrementing debounce
      if (!this.isAlertActive) this.consecutiveOutCount = Math.max(0, this.consecutiveOutCount - 1);
    }

    if (this.isAlertActive) {
      if (this.muted) {
        return {
          status: 'muted',
          distanceM: Math.round(dist),
          effectiveThresholdM: Math.round(effectiveThreshold),
          shouldTriggerAlarm: false,
          message: `Lệch tuyến ~${Math.round(dist)}m (đã tắt âm)`
        };
      }
      const cooldownPassed = nowMs - this.lastAlarmAtMs >= 15_000;
      if (cooldownPassed) this.lastAlarmAtMs = nowMs;
      return {
        status: 'offroute',
        distanceM: Math.round(dist),
        effectiveThresholdM: Math.round(effectiveThreshold),
        shouldTriggerAlarm: cooldownPassed,
        message: `Cảnh báo lệch tuyến ~${Math.round(dist)}m (ngưỡng ${thresholdM}m + ±${Math.round(accuracyM)}m)`
      };
    }

    return {
      status: 'ok',
      distanceM: Math.round(dist),
      effectiveThresholdM: Math.round(effectiveThreshold),
      shouldTriggerAlarm: false,
      message: `Đúng tuyến (cách track ~${Math.round(dist)}m)`
    };
  }
}

export interface BacktrackGuidance {
  mode: 'retrace' | 'waypoint-bearing';
  targetLabel: string;
  bearingDeg: number;
  distanceM: number;
  reversedSegments?: GeoPoint[][];
  safetyDisclaimer: string;
}

export function buildRetraceBacktrack(lat: number, lon: number, recordedSegments: GeoPoint[][]): BacktrackGuidance | null {
  const valid = recordedSegments.filter((s) => s.length > 0);
  if (!valid.length) return null;
  const reversedSegments = [...valid].reverse().map((seg) => [...seg].reverse());
  const flatReversed = reversedSegments.flat();
  const nextTarget =
    flatReversed.find((p) => haversineMeters(lat, lon, p.lat, p.lon) > 10) ?? valid[0]![0]!;
  return {
    mode: 'retrace',
    targetLabel: 'Điểm xuất phát (theo vết đã ghi)',
    bearingDeg: Math.round(bearingDegrees(lat, lon, nextTarget.lat, nextTarget.lon)),
    distanceM: Math.round(haversineMeters(lat, lon, valid[0]![0]!.lat, valid[0]![0]!.lon)),
    reversedSegments,
    safetyDisclaimer: 'Quay lại theo các đoạn track đã ghi (không nối qua đoạn mất GPS).'
  };
}

export function buildWaypointBearingGuidance(lat: number, lon: number, wp: Waypoint): BacktrackGuidance {
  return {
    mode: 'waypoint-bearing',
    targetLabel: wp.name,
    bearingDeg: Math.round(bearingDegrees(lat, lon, wp.lat, wp.lon)),
    distanceM: Math.round(haversineMeters(lat, lon, wp.lat, wp.lon)),
    safetyDisclaimer: 'CHÚ Ý: Đây là hướng đường chim bay tới điểm chọn, KHÔNG phải tuyến đường mòn an toàn!'
  };
}

import type { GeoPoint } from '../core/types';
import { haversineMeters } from '../geo/geoMath';

export interface KmSplit {
  kmIndex: number;
  distanceM: number;
  durationMs: number;
  paceMinKm: number | null;
  avgSpeedKmh: number | null;
  ascentM: number;
  descentM: number;
}

export interface TrackerDetailedStats {
  totalDistanceM: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  restTimeMs: number;
  gpsGapTimeMs: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  avgPaceMinKm: number | null;
  gradeAdjustedPaceMinKm: number | null;
  totalAscentM: number | null;
  totalDescentM: number | null;
  vamMetersPerHour: number | null;
  minEleM: number | null;
  maxEleM: number | null;
  avgGradePct: number | null;
  maxGradePct: number | null;
  splits: KmSplit[];
  elevationSourceLabel: string;
}

export function computeTrackerDetailedStats(input: {
  segments: GeoPoint[][];
  distanceMeters: number;
  movingTimeMs: number;
  elapsedTimeMs: number;
  restTimeMs: number;
  gpsGapTimeMs: number;
  elevationSourceLabel?: string;
}): TrackerDetailedStats {
  const { segments, distanceMeters, movingTimeMs, elapsedTimeMs, restTimeMs, gpsGapTimeMs } = input;

  let maxSpeedKmh = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let hasEle = false;
  let ascent = 0;
  let descent = 0;
  let maxGradePct = 0;

  // Moving-window elevation smoothing (5-point) + 3m hysteresis threshold so raw GPS noise isn't summed
  const eleBuf: number[] = [];
  let lastAcceptedEle: number | null = null;

  // Splits per km
  const splits: KmSplit[] = [];
  let splitDistAcc = 0;
  let splitTimeAcc = 0;
  let splitAscent = 0;
  let splitDescent = 0;
  let kmIndex = 1;

  for (const seg of segments) {
    let prevSmoothedEle: number | null = null;
    for (let i = 0; i < seg.length; i++) {
      const pt = seg[i]!;
      if (pt.speedKmh != null && Number.isFinite(pt.speedKmh) && pt.speedKmh > maxSpeedKmh) {
        maxSpeedKmh = pt.speedKmh;
      }
      let smoothedEle: number | null = null;
      if (pt.ele !== null && Number.isFinite(pt.ele)) {
        hasEle = true;
        eleBuf.push(pt.ele);
        if (eleBuf.length > 5) eleBuf.shift();
        smoothedEle = eleBuf.reduce((a, b) => a + b, 0) / eleBuf.length;
        if (smoothedEle < minEle) minEle = smoothedEle;
        if (smoothedEle > maxEle) maxEle = smoothedEle;

        if (lastAcceptedEle === null) {
          lastAcceptedEle = smoothedEle;
        } else {
          const dEle = smoothedEle - lastAcceptedEle;
          if (dEle >= 3.0) {
            ascent += dEle;
            splitAscent += dEle;
            lastAcceptedEle = smoothedEle;
          } else if (dEle <= -3.0) {
            descent += Math.abs(dEle);
            splitDescent += Math.abs(dEle);
            lastAcceptedEle = smoothedEle;
          }
        }
      }

      if (i > 0) {
        const prev = seg[i - 1]!;
        const stepDist = haversineMeters(prev.lat, prev.lon, pt.lat, pt.lon);
        const stepMs =
          pt.timestamp && prev.timestamp && pt.timestamp > prev.timestamp && pt.timestamp - prev.timestamp <= 30_000
            ? pt.timestamp - prev.timestamp
            : 0;

        if (stepDist >= 5 && smoothedEle !== null && prevSmoothedEle !== null) {
          const grade = (Math.abs(smoothedEle - prevSmoothedEle) / stepDist) * 100;
          if (grade <= 150 && grade > maxGradePct) maxGradePct = grade;
        }

        splitDistAcc += stepDist;
        splitTimeAcc += stepMs;
        while (splitDistAcc >= 1000) {
          const frac = 1000 / splitDistAcc;
          const dur = Math.round(splitTimeAcc * frac);
          const hrs = dur / 3600000;
          const spd = hrs > 0.0005 ? 1 / hrs : null;
          const pace = spd && spd > 0.2 ? 60 / spd : null;
          splits.push({
            kmIndex: kmIndex++,
            distanceM: 1000,
            durationMs: dur,
            paceMinKm: pace ? Number(pace.toFixed(2)) : null,
            avgSpeedKmh: spd ? Number(spd.toFixed(1)) : null,
            ascentM: Math.round(splitAscent * frac),
            descentM: Math.round(splitDescent * frac)
          });
          splitDistAcc -= 1000;
          splitTimeAcc = Math.round(splitTimeAcc * (1 - frac));
          splitAscent *= 1 - frac;
          splitDescent *= 1 - frac;
        }
      }
      prevSmoothedEle = smoothedEle;
    }
  }

  // Trailing partial split if > 100m
  if (splitDistAcc >= 100) {
    const hrs = splitTimeAcc / 3600000;
    const km = splitDistAcc / 1000;
    const spd = hrs > 0.0005 ? km / hrs : null;
    const pace = spd && spd > 0.2 ? 60 / spd : null;
    splits.push({
      kmIndex,
      distanceM: Math.round(splitDistAcc),
      durationMs: splitTimeAcc,
      paceMinKm: pace ? Number(pace.toFixed(2)) : null,
      avgSpeedKmh: spd ? Number(spd.toFixed(1)) : null,
      ascentM: Math.round(splitAscent),
      descentM: Math.round(splitDescent)
    });
  }

  const movingHours = movingTimeMs / 3600000;
  const distKm = distanceMeters / 1000;
  const avgSpeedKmh = movingHours > 0.001 ? distKm / movingHours : 0;
  const avgPaceMinKm = avgSpeedKmh > 0.3 ? 60 / avgSpeedKmh : null;
  const vamMetersPerHour = hasEle && movingHours > 0.01 ? Math.round(ascent / movingHours) : null;
  const avgGradePct = hasEle && distanceMeters > 20 ? Number((((ascent + descent) / distanceMeters) * 100).toFixed(1)) : null;
  const netGradePct = hasEle && distanceMeters > 20 ? ((ascent - descent * 0.4) / distanceMeters) * 100 : 0;
  const gapFactor = Math.max(0.78, Math.min(2.6, 1 + Math.max(-10, Math.min(40, netGradePct)) * 0.035));
  const gradeAdjustedPaceMinKm = avgPaceMinKm && hasEle ? Number((avgPaceMinKm / gapFactor).toFixed(2)) : avgPaceMinKm ? Number(avgPaceMinKm.toFixed(2)) : null;

  return {
    totalDistanceM: distanceMeters,
    movingTimeMs,
    elapsedTimeMs,
    restTimeMs,
    gpsGapTimeMs,
    avgSpeedKmh: Number(avgSpeedKmh.toFixed(1)),
    maxSpeedKmh: Number(maxSpeedKmh.toFixed(1)),
    avgPaceMinKm: avgPaceMinKm ? Number(avgPaceMinKm.toFixed(2)) : null,
    gradeAdjustedPaceMinKm,
    totalAscentM: hasEle ? Math.round(ascent) : null,
    totalDescentM: hasEle ? Math.round(descent) : null,
    vamMetersPerHour,
    minEleM: hasEle ? Math.round(minEle) : null,
    maxEleM: hasEle ? Math.round(maxEle) : null,
    avgGradePct,
    maxGradePct: hasEle ? Number(maxGradePct.toFixed(1)) : null,
    splits,
    elevationSourceLabel: input.elevationSourceLabel ?? (hasEle ? 'Độ cao GPS làm mịn (ước tính)' : 'Chưa có dữ liệu độ cao')
  };
}

/**
 * Terrain-adjusted ETA (Naismith/Tobler-inspired estimate):
 * Base walking speed calibrated from recent actual speed (default 3.2 km/h if unknown)
 * + ~10 min per 100m remaining ascent. Explicitly an estimate!
 */
export function estimateTerrainEtaMs(
  remainingDistanceM: number,
  remainingAscentM: number | null,
  recentAvgSpeedKmh: number | null
): { etaMs: number; isEstimate: true } {
  const effectiveSpeedKmh =
    recentAvgSpeedKmh !== null && recentAvgSpeedKmh >= 0.8 && recentAvgSpeedKmh <= 8
      ? recentAvgSpeedKmh
      : 3.2;
  const horizontalMs = (Math.max(0, remainingDistanceM) / 1000 / effectiveSpeedKmh) * 3600000;
  const climbPenaltyMs = remainingAscentM && remainingAscentM > 0 ? (remainingAscentM / 100) * 10 * 60000 : 0;
  return {
    etaMs: Math.round(horizontalMs + climbPenaltyMs),
    isEstimate: true
  };
}

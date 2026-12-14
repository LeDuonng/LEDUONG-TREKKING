import type { GeoPoint } from '../core/types';
import { haversineMeters } from '../geo/geoMath';
import type { FlythroughCameraMode } from './regionPackTypes';

export interface FlythroughTimelineSegment {
  segmentIndex: number;
  points: GeoPoint[];
  cumDistM: number[];
  lengthM: number;
}

export interface FlythroughTimeline {
  segments: FlythroughTimelineSegment[];
  totalDistanceM: number;
}

export interface FlythroughCameraPose {
  segmentIndex: number;
  totalSegments: number;
  lat: number;
  lon: number;
  ele: number | null;
  zoom: number;
  pitch: number;
  bearing: number;
  distanceTraveledM: number;
  totalDistanceM: number;
  progress: number;
}

export function buildFlythroughTimeline(
  rawSegments: GeoPoint[][],
  segmentFilter: number | null = null
): FlythroughTimeline {
  const segments: FlythroughTimelineSegment[] = [];
  let totalDistanceM = 0;

  rawSegments.forEach((pts, idx) => {
    if (segmentFilter !== null && idx !== segmentFilter) return;
    if (pts.length < 2) return;
    const cumDistM = [0];
    for (let i = 1; i < pts.length; i++) {
      cumDistM.push(cumDistM[i - 1]! + haversineMeters(pts[i - 1]!.lat, pts[i - 1]!.lon, pts[i]!.lat, pts[i]!.lon));
    }
    const lengthM = cumDistM[cumDistM.length - 1]!;
    if (lengthM > 0) {
      totalDistanceM += lengthM;
      segments.push({ segmentIndex: idx, points: pts, cumDistM, lengthM });
    }
  });

  return { segments, totalDistanceM };
}

export function computeFlythroughDurationMs(totalDistanceM: number, speedMultiplier: number, customBaseMetersPerSec = 100): number {
  const safeSpeed = Math.max(0.1, speedMultiplier);
  const baseMs = (Math.max(100, totalDistanceM) / Math.max(10, customBaseMetersPerSec)) * 1000;
  return Math.max(1500, baseMs / safeSpeed);
}

/**
 * Sample camera pose at normalized progress [0..1] using real arc-length interpolation.
 * Jumps cleanly across multi-segment gaps without inventing fake connecting tracks.
 */
export function sampleFlythroughPose(
  timeline: FlythroughTimeline,
  progress: number,
  cameraMode: FlythroughCameraMode
): FlythroughCameraPose | null {
  if (!timeline.segments.length || timeline.totalDistanceM <= 0) return null;
  const clamped = Math.max(0, Math.min(1, progress));
  const targetM = clamped * timeline.totalDistanceM;

  let acc = 0;
  for (let sIdx = 0; sIdx < timeline.segments.length; sIdx++) {
    const seg = timeline.segments[sIdx]!;
    const isLast = sIdx === timeline.segments.length - 1;
    if (targetM <= acc + seg.lengthM || isLast) {
      const localM = Math.max(0, Math.min(seg.lengthM, targetM - acc));
      let lo = 0;
      let hi = seg.cumDistM.length - 2;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (seg.cumDistM[mid]! <= localM) lo = mid;
        else hi = mid - 1;
      }

      const d0 = seg.cumDistM[lo]!;
      const d1 = seg.cumDistM[lo + 1]!;
      const frac = d1 > d0 ? (localM - d0) / (d1 - d0) : 0;
      const p0 = seg.points[lo]!;
      const p1 = seg.points[lo + 1]!;
      const lat = p0.lat + (p1.lat - p0.lat) * frac;
      const lon = p0.lon + (p1.lon - p0.lon) * frac;
      const ele =
        p0.ele !== null && p1.ele !== null && Number.isFinite(p0.ele) && Number.isFinite(p1.ele)
          ? p0.ele + (p1.ele - p0.ele) * frac
          : (p0.ele ?? p1.ele ?? null);

      const ahead = seg.points[Math.min(seg.points.length - 1, lo + 6)]!;
      const dLon = (ahead.lon - lon) * Math.cos((lat * Math.PI) / 180);
      const dLat = ahead.lat - lat;
      const trailBearing = (Math.atan2(dLon, dLat) * 180) / Math.PI;
      const normalizedTrailBearing = Number.isFinite(trailBearing) ? (trailBearing + 360) % 360 : 12;

      let zoom = 15.4;
      let pitch = 64;
      let bearing = normalizedTrailBearing;

      switch (cameraMode) {
        case 'aerial':
          zoom = 13.7;
          pitch = 52;
          bearing = normalizedTrailBearing;
          break;
        case 'topdown':
          zoom = 14.8;
          pitch = 0;
          bearing = 0;
          break;
        case 'orbit': {
          // Orbit smoothly around the highest point in the active segments
          let peakPt = seg.points[seg.points.length - 1]!;
          for (const s of timeline.segments) {
            for (const pt of s.points) {
              if ((pt.ele ?? -Infinity) > (peakPt.ele ?? -Infinity)) peakPt = pt;
            }
          }
          return {
            segmentIndex: seg.segmentIndex,
            totalSegments: timeline.segments.length,
            lat: peakPt.lat,
            lon: peakPt.lon,
            ele: peakPt.ele,
            zoom: 14.9,
            pitch: 66,
            bearing: (clamped * 360) % 360,
            distanceTraveledM: targetM,
            totalDistanceM: timeline.totalDistanceM,
            progress: clamped
          };
        }
        case 'low':
          zoom = 16.4;
          pitch = 72;
          bearing = normalizedTrailBearing;
          break;
        case 'trail':
        default:
          break;
      }

      return {
        segmentIndex: seg.segmentIndex,
        totalSegments: timeline.segments.length,
        lat,
        lon,
        ele,
        zoom,
        pitch,
        bearing,
        distanceTraveledM: targetM,
        totalDistanceM: timeline.totalDistanceM,
        progress: clamped
      };
    }
    acc += seg.lengthM;
  }

  return null;
}

import type { GeoPoint } from '../core/types';
import { distance3dMeters, haversineMeters } from '../geo/geoMath';

/**
 * Decode elevation in meters from Terrarium RGB:
 * (R * 256 + G + B / 256) - 32768
 */
export function decodeTerrariumElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Decode elevation in meters from Mapbox Terrain-RGB:
 * -10000 + ((R * 256 * 256 + G * 256 + B) * 0.1)
 */
export function decodeMapboxTerrainElevation(r: number, g: number, b: number): number {
  return -10000 + (r * 65536 + g * 256 + b) * 0.1;
}

export interface SlopeAspectResult {
  slopeDegrees: number;
  slopePercent: number;
  aspectDegrees: number; // 0 = North, 90 = East, 180 = South, 270 = West
  aspectCardinal: string;
}

/**
 * Compute terrain slope & aspect from a 3x3 elevation window using Horn's method.
 * cellSizeM: ground spacing in meters between adjacent DEM pixels at current latitude.
 */
export function computeSlopeAndAspect(grid3x3: readonly number[], cellSizeM: number): SlopeAspectResult {
  if (grid3x3.length < 9 || cellSizeM <= 0) {
    return { slopeDegrees: 0, slopePercent: 0, aspectDegrees: 0, aspectCardinal: 'N' };
  }
  const [z1, z2, z3, z4, , z6, z7, z8, z9] = grid3x3 as [
    number, number, number,
    number, number, number,
    number, number, number
  ];
  const dzdx = ((z3 + 2 * z6 + z9) - (z1 + 2 * z4 + z7)) / (8 * cellSizeM);
  const dzdy = ((z7 + 2 * z8 + z9) - (z1 + 2 * z2 + z3)) / (8 * cellSizeM);

  const riseRun = Math.hypot(dzdx, dzdy);
  const slopeRad = Math.atan(riseRun);
  const slopeDegrees = (slopeRad * 180) / Math.PI;
  const slopePercent = riseRun * 100;

  let aspectDeg = 0;
  if (riseRun > 1e-6) {
    // Downslope compass aspect in degrees (0 = North, 90 = East, 180 = South, 270 = West)
    // Image y increases southward, so downslope vector is (-dzdx, +dzdy)
    aspectDeg = (Math.atan2(-dzdx, dzdy) * 180) / Math.PI;
    aspectDeg = (aspectDeg + 360) % 360;
  }
  const cardinals = ['Bắc (N)', 'Đông Bắc (NE)', 'Đông (E)', 'Đông Nam (SE)', 'Nam (S)', 'Tây Nam (SW)', 'Tây (W)', 'Tây Bắc (NW)'];
  const idx = Math.round(aspectDeg / 45) % 8;

  return {
    slopeDegrees: Number(slopeDegrees.toFixed(1)),
    slopePercent: Number(slopePercent.toFixed(1)),
    aspectDegrees: Math.round(aspectDeg),
    aspectCardinal: cardinals[idx]!
  };
}

export interface TerrainMeasurePoint {
  lat: number;
  lon: number;
  demEleM: number | null;
}

export interface TerrainMeasureSummary {
  pointsCount: number;
  distance2dMeters: number;
  distance3dMeters: number;
  eleGainM: number | null;
  eleLossM: number | null;
}

export function summarizeMeasuredPath(points: TerrainMeasurePoint[]): TerrainMeasureSummary {
  if (points.length < 2) {
    return { pointsCount: points.length, distance2dMeters: 0, distance3dMeters: 0, eleGainM: null, eleLossM: null };
  }
  let d2 = 0;
  let d3 = 0;
  let gain = 0;
  let loss = 0;
  let hasEle = false;

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    d2 += haversineMeters(a.lat, a.lon, b.lat, b.lon);
    d3 += distance3dMeters(a.lat, a.lon, a.demEleM, b.lat, b.lon, b.demEleM);
    if (a.demEleM !== null && b.demEleM !== null && Number.isFinite(a.demEleM) && Number.isFinite(b.demEleM)) {
      hasEle = true;
      const diff = b.demEleM - a.demEleM;
      if (diff > 0) gain += diff;
      else loss += Math.abs(diff);
    }
  }
  return {
    pointsCount: points.length,
    distance2dMeters: d2,
    distance3dMeters: d3,
    eleGainM: hasEle ? Math.round(gain) : null,
    eleLossM: hasEle ? Math.round(loss) : null
  };
}

export function lonLatToTileXY(lon: number, lat: number, zoom: number): { x: number; y: number } {
  const n = 1 << zoom;
  const x = Math.floor(((lon + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return {
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y))
  };
}

export function computeCorridorBbox(segments: GeoPoint[][], bufferMeters = 2000): [number, number, number, number] | null {
  const pts = segments.flat();
  if (!pts.length) return null;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const p of pts) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
  }
  const midLat = (minLat + maxLat) / 2;
  const dLat = bufferMeters / 110540;
  const dLon = bufferMeters / (111320 * Math.max(0.1, Math.cos((midLat * Math.PI) / 180)));
  return [
    Number((minLon - dLon).toFixed(5)),
    Number((minLat - dLat).toFixed(5)),
    Number((maxLon + dLon).toFixed(5)),
    Number((maxLat + dLat).toFixed(5))
  ];
}

export function estimatePackTilesAndSize(
  bbox: [number, number, number, number],
  minZoom: number,
  maxZoom: number,
  avgKbPerTile = 28
): { tileCount: number; estimatedBytes: number } {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  let tileCount = 0;
  for (let z = Math.max(0, minZoom); z <= Math.min(17, maxZoom); z++) {
    const tl = lonLatToTileXY(minLon, maxLat, z);
    const br = lonLatToTileXY(maxLon, minLat, z);
    const cols = Math.max(1, br.x - tl.x + 1);
    const rows = Math.max(1, br.y - tl.y + 1);
    tileCount += cols * rows;
  }
  return {
    tileCount,
    estimatedBytes: tileCount * avgKbPerTile * 1024
  };
}

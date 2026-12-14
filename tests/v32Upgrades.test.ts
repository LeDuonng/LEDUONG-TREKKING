import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateFileExtension } from '../src/native/androidIntentBridge';
import { parseGpxText } from '../src/geo/parsers';
import { computeTrackerDetailedStats } from '../src/tracker/trackerStats';

describe('V3.2 Upgrades: File Validation, GAP, and Virtual GPX Parsing', () => {
  it('validates trekking and backup file extensions case-insensitively', () => {
    const routeExts = ['.gpx', '.kml', '.kmz', '.geojson', '.json'];
    expect(validateFileExtension('Nui_Ba_Den.GPX', routeExts)).toBe(true);
    expect(validateFileExtension('track.geojson', routeExts)).toBe(true);
    expect(validateFileExtension('region.pmtiles', ['.pmtiles'])).toBe(true);
    expect(validateFileExtension('photo.jpg', routeExts)).toBe(false);
  });

  it('computes Grade Adjusted Pace (GAP) faster than raw pace on steep uphill climbs', () => {
    const pts = [
      { lat: 11.370, lon: 106.170, ele: 100, timestamp: 1_000_000, speedKmh: 2.0 },
      { lat: 11.372, lon: 106.170, ele: 160, timestamp: 1_400_000, speedKmh: 2.0 },
      { lat: 11.374, lon: 106.170, ele: 230, timestamp: 1_800_000, speedKmh: 2.0 },
      { lat: 11.376, lon: 106.170, ele: 310, timestamp: 2_200_000, speedKmh: 2.0 },
      { lat: 11.378, lon: 106.170, ele: 390, timestamp: 2_600_000, speedKmh: 2.0 }
    ];
    const stats = computeTrackerDetailedStats({
      segments: [pts],
      distanceMeters: 890,
      movingTimeMs: 1_600_000,
      elapsedTimeMs: 1_600_000,
      restTimeMs: 0,
      gpsGapTimeMs: 0
    });
    expect(stats.avgPaceMinKm).not.toBeNull();
    expect(stats.gradeAdjustedPaceMinKm).not.toBeNull();
    expect(stats.gradeAdjustedPaceMinKm!).toBeLessThan(stats.avgPaceMinKm!);
  });

  it('parses bundled baden_cot_dien.gpx for home virtual trek simulation', () => {
    const gpxPath = resolve(process.cwd(), 'public/data/baden_cot_dien.gpx');
    const xml = readFileSync(gpxPath, 'utf8');
    const parsed = parseGpxText(xml, 'baden_cot_dien.gpx');
    const flat = parsed.segments.flat();
    expect(flat.length).toBeGreaterThan(10);
    expect(parsed.hasElevation).toBe(true);
  });
});

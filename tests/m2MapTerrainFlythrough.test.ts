import { describe, expect, it } from 'vitest';
import {
  buildFlythroughTimeline,
  computeFlythroughDurationMs,
  sampleFlythroughPose
} from '../src/map/flythroughEngine';
import { createDefaultLayerRegistry } from '../src/map/mapLayers';
import { PerformanceController, resolveQualityPreset } from '../src/map/performanceController';
import { computeSha256Hex } from '../src/map/regionPackManager';
import {
  computeCorridorBbox,
  computeSlopeAndAspect,
  decodeMapboxTerrainElevation,
  decodeTerrariumElevation,
  estimatePackTilesAndSize,
  summarizeMeasuredPath
} from '../src/map/terrainMath';

describe('M2 Terrain Math, Flythrough, Performance & Layers', () => {
  it('decodes Terrarium & Mapbox DEM elevations and computes Horn 3x3 slope & aspect', () => {
    expect(decodeTerrariumElevation(128, 0, 0)).toBeCloseTo(0, 3);
    expect(decodeTerrariumElevation(131, 218, 0)).toBeCloseTo(986, 1);
    expect(decodeMapboxTerrainElevation(1, 134, 160)).toBeCloseTo(0, 1);

    // Rising eastwards: dzdx > 0 -> aspect faces West (270 deg)
    const eastSlopeGrid = [
      100, 110, 120,
      100, 110, 120,
      100, 110, 120
    ];
    const sa = computeSlopeAndAspect(eastSlopeGrid, 10);
    expect(sa.slopeDegrees).toBeCloseTo(45, 1);
    expect(sa.slopePercent).toBeCloseTo(100, 1);
    expect(sa.aspectDegrees).toBe(270);

    // Rising northwards -> downslope faces South (180 deg)
    const northRisingGrid = [
      120, 120, 120,
      110, 110, 110,
      100, 100, 100
    ];
    expect(computeSlopeAndAspect(northRisingGrid, 10).aspectDegrees).toBe(180);
  });

  it('computes multi-point terrain measurement & GPX corridor pack estimates', () => {
    const sum = summarizeMeasuredPath([
      { lat: 11.3636, lon: 106.1665, demEleM: 45 },
      { lat: 11.3723, lon: 106.1666, demEleM: 400 },
      { lat: 11.3818, lon: 106.1697, demEleM: 986 }
    ]);
    expect(sum.distance2dMeters).toBeGreaterThan(1900);
    expect(sum.distance3dMeters).toBeGreaterThan(sum.distance2dMeters);
    expect(sum.eleGainM).toBe(941);
    expect(sum.eleLossM).toBe(0);

    const bbox = computeCorridorBbox([[{ lat: 11.36, lon: 106.16, ele: 45, timestamp: null }, { lat: 11.38, lon: 106.17, ele: 986, timestamp: null }]], 2000);
    expect(bbox).not.toBeNull();
    const est = estimatePackTilesAndSize(bbox!, 12, 15);
    expect(est.tileCount).toBeGreaterThan(10);
    expect(est.estimatedBytes).toBeGreaterThan(100_000);
  });

  it('builds distance-proportional multi-segment flythrough across all 5 camera modes', () => {
    const seg1 = [
      { lat: 11.360, lon: 106.160, ele: 50, timestamp: null },
      { lat: 11.365, lon: 106.160, ele: 200, timestamp: null }
    ];
    const seg2 = [
      { lat: 11.375, lon: 106.165, ele: 400, timestamp: null },
      { lat: 11.382, lon: 106.170, ele: 986, timestamp: null }
    ];

    const tl = buildFlythroughTimeline([seg1, seg2]);
    expect(tl.segments.length).toBe(2);
    const shortDur = computeFlythroughDurationMs(1000, 1);
    const longDur = computeFlythroughDurationMs(10000, 1);
    expect(longDur).toBeGreaterThan(shortDur * 5);
    expect(computeFlythroughDurationMs(5000, 4)).toBeLessThan(computeFlythroughDurationMs(5000, 1));

    for (const cam of ['trail', 'aerial', 'topdown', 'orbit', 'low'] as const) {
      const pMid = sampleFlythroughPose(tl, 0.75, cam);
      expect(pMid).not.toBeNull();
      expect(pMid!.segmentIndex).toBe(1);
      if (cam === 'topdown') expect(pMid!.pitch).toBe(0);
      if (cam === 'orbit') expect(pMid!.bearing).toBeCloseTo(270, 1);
    }

    const seg1Only = buildFlythroughTimeline([seg1, seg2], 0);
    expect(seg1Only.segments.length).toBe(1);
  });

  it('caps pixelRatio <= 1.5, throttles HUD <= 10Hz, and downshifts Adaptive Auto when p95 > 33.5ms', () => {
    const smooth = resolveQualityPreset('smooth', 3.5);
    expect(smooth.pixelRatio).toBe(1.0);
    expect(smooth.antialias).toBe(false);

    const high = resolveQualityPreset('high', 3.5);
    expect(high.pixelRatio).toBe(1.5);
    expect(high.hudIntervalMs).toBeGreaterThanOrEqual(100);

    let downshifted = false;
    const perf = new PerformanceController();
    perf.bindCallbacks({ onAdaptiveDownshift: () => { downshifted = true; } });
    perf.setMode('adaptive');
    for (let i = 0; i < 65; i++) perf.recordFrameDelta(45);
    expect(downshifted).toBe(true);
    expect(perf.getMode()).toBe('smooth');
  });

  it('marks online-only layers honestly when no offline Region Pack is installed, and computes SHA-256', async () => {
    const layers = createDefaultLayerRegistry([]);
    expect(layers.length).toBe(16);
    const sat = layers.find((l) => l.id === 'satellite')!;
    expect(sat.offlineReady).toBe(false);
    expect(sat.onlineOnly).toBe(true);

    const sha = await computeSha256Hex(new TextEncoder().encode('le-duong-trekking-v3'));
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
  });
});

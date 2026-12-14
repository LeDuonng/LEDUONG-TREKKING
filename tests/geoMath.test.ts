import { describe, expect, it } from 'vitest';
import { computeSegmentsMetrics, haversineMeters, UnifiedKalmanTracker } from '../src/geo/geoMath';
import type { GeoPoint } from '../src/core/types';

const point = (lat: number, lon: number, timestamp: number): GeoPoint => ({
  lat, lon, ele: null, timestamp, accuracy: 5, speedKmh: 0
});

describe('GPS geometry and segment integrity', () => {
  it('does not connect separate track segments when calculating distance', () => {
    const segments = [
      [point(0, 0, 1), point(0, 0.001, 2)],
      [point(0, 1, 3), point(0, 1.001, 4)]
    ];
    const result = computeSegmentsMetrics(segments);
    expect(result.pointCount).toBe(4);
    expect(result.distance2dMeters).toBeGreaterThan(220);
    expect(result.distance2dMeters).toBeLessThan(225);
  });

  it('splits a route after a GPS gap greater than 30 seconds', () => {
    const tracker = new UnifiedKalmanTracker();
    expect(tracker.ingest({ lat: 10, lon: 106, timestampMs: 1_000, accuracy: 5 }).accepted).toBe(true);
    tracker.ingest({ lat: 10.00001, lon: 106.00001, timestampMs: 11_000, accuracy: 5 });
    const third = tracker.ingest({ lat: 10.00002, lon: 106.00002, timestampMs: 42_000, accuracy: 5 });
    expect(third.startNewSegment).toBe(true);
    expect(tracker.segments).toHaveLength(2);
  });

  it('rejects duplicate timestamps and invalid coordinates', () => {
    const tracker = new UnifiedKalmanTracker();
    tracker.ingest({ lat: 10, lon: 106, timestampMs: 1000, accuracy: 5 });
    expect(tracker.ingest({ lat: 10, lon: 106, timestampMs: 1000, accuracy: 5 }).accepted).toBe(false);
    expect(tracker.ingest({ lat: 95, lon: 106, timestampMs: 2000, accuracy: 5 }).accepted).toBe(false);
  });

  it('uses a spherical distance close to 111.2 km for one degree longitude at the equator', () => {
    expect(haversineMeters(0, 0, 0, 1)).toBeGreaterThan(111_000);
    expect(haversineMeters(0, 0, 0, 1)).toBeLessThan(111_300);
  });
});

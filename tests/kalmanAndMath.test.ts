import { describe, expect, it } from 'vitest';
import { decimateChartValues, UnifiedKalmanTracker } from '../src/geo/geoMath';

describe('UnifiedKalmanTracker & Chart Decimation', () => {
  it('deduplicates identical timestamps without creating fake segment breaks', () => {
    const tracker = new UnifiedKalmanTracker();
    const t0 = 1765700000000;
    const r1 = tracker.ingest({ lat: 11.3636, lon: 106.1665, accuracy: 5, timestampMs: t0 });
    const r2 = tracker.ingest({ lat: 11.3636, lon: 106.1665, accuracy: 5, timestampMs: t0 });
    expect(r1.accepted).toBe(true);
    expect(r2.accepted).toBe(false);
    expect(tracker.segments.length).toBe(1);
  });

  it('splits segments on >30s GPS gap and never leaks stationary nativeSpeed', () => {
    const tracker = new UnifiedKalmanTracker();
    const t0 = 1765700000000;
    tracker.ingest({ lat: 11.3636, lon: 106.1665, accuracy: 5, speed: 2.0, timestampMs: t0 });
    const stationary = tracker.ingest({ lat: 11.363601, lon: 106.1665, accuracy: 5, speed: 2.0, timestampMs: t0 + 1000 });
    expect(stationary.point?.speedKmh).toBe(0);

    tracker.ingest({ lat: 11.3640, lon: 106.1665, accuracy: 5, timestampMs: t0 + 65_000 });
    expect(tracker.segments.length).toBe(2);
    expect(tracker.gpsGapTimeMs).toBe(64_000);
  });

  it('decimates 150,000 elevation values while preserving global min and max', () => {
    const raw = Array.from({ length: 150_000 }, (_, i) => (i === 12345 ? 12 : i === 98765 ? 1986 : 100 + (i % 200)));
    const dec = decimateChartValues(raw, 500);
    expect(dec.length).toBeLessThanOrEqual(504);
    expect(Math.min(...dec)).toBe(12);
    expect(Math.max(...dec)).toBe(1986);
  });
});

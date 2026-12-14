import { describe, expect, it } from 'vitest';
import { buildFlythroughTimeline, computeFlythroughDurationMs, sampleFlythroughPose } from '../src/map/flythroughEngine';
import type { GeoPoint } from '../src/core/types';

const point = (lat: number, lon: number): GeoPoint => ({ lat, lon, ele: 100, timestamp: null });

describe('multi-segment flythrough', () => {
  const timeline = buildFlythroughTimeline([
    [point(10, 106), point(10, 106.001)],
    [point(11, 107), point(11, 107.001)]
  ]);

  it('keeps disjoint GPX segments separate', () => {
    expect(timeline.segments).toHaveLength(2);
    expect(timeline.totalDistanceM).toBeGreaterThan(200);
    expect(timeline.totalDistanceM).toBeLessThan(230);
  });

  it('jumps between segments without interpolating a fake connector', () => {
    const pose = sampleFlythroughPose(timeline, 0.75, 'trail');
    expect(pose).not.toBeNull();
    expect(pose?.segmentIndex).toBe(1);
    expect(pose?.lat).toBeCloseTo(11, 3);
    expect(pose?.lon).toBeGreaterThan(107);
  });

  it('scales duration according to route length and playback speed', () => {
    const slow = computeFlythroughDurationMs(10_000, 0.5);
    const fast = computeFlythroughDurationMs(10_000, 2);
    expect(slow).toBeGreaterThan(fast);
  });
});

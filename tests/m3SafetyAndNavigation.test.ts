import { describe, expect, it } from 'vitest';
import {
  decodePlusCode,
  encodePlusCode,
  formatDmsPair,
  latLonToUtm,
  parseDmsInput,
  utmToLatLon
} from '../src/safety/coordConverter';
import { evaluateTripReadiness } from '../src/safety/readinessCheck';
import { buildSmsHref, buildSosMessage } from '../src/safety/safetyTools';
import { calculateSunAndTurnaround } from '../src/safety/sunCalculator';
import {
  buildRetraceBacktrack,
  buildWaypointBearingGuidance,
  OffRouteDetector
} from '../src/tracker/navigationEngine';
import { computeTrackerDetailedStats, estimateTerrainEtaMs } from '../src/tracker/trackerStats';

describe('M3 Coordinate Converter, Sun Calculator, Tracker Stats, Navigation & Safety', () => {
  it('converts DD <-> DMS <-> UTM <-> Plus Code accurately', () => {
    const lat = 11.3727;
    const lon = 106.1676;

    const dms = formatDmsPair(lat, lon);
    expect(dms).toContain('11°');
    expect(dms).toContain('106°');
    expect(parseDmsInput('11°22\'21.72"N')!).toBeCloseTo(11.3727, 4);

    const utm = latLonToUtm(lat, lon);
    expect(utm.zone).toBe(48);
    expect(utm.hemisphere).toBe('N');
    const back = utmToLatLon(utm.zone, utm.hemisphere, utm.easting, utm.northing);
    expect(back.lat).toBeCloseTo(lat, 5);
    expect(back.lon).toBeCloseTo(lon, 5);

    const plus = encodePlusCode(lat, lon);
    expect(plus).toContain('+');
    const plusBack = decodePlusCode(plus)!;
    expect(plusBack.lat).toBeCloseTo(lat, 3);
    expect(plusBack.lon).toBeCloseTo(lon, 3);
  });

  it('calculates offline NOAA Sunrise, Sunset, and Turnaround Time for Vietnam (UTC+7)', () => {
    const d = new Date('2026-12-14T10:00:00+07:00');
    const sun = calculateSunAndTurnaround(11.3727, 106.1676, d, 420, 90);
    expect(sun.sunriseMinutesLocal).toBeGreaterThan(320); // > 05:20
    expect(sun.sunriseMinutesLocal).toBeLessThan(390); // < 06:30
    expect(sun.sunsetMinutesLocal).toBeGreaterThan(1020); // > 17:00
    expect(sun.sunsetMinutesLocal).toBeLessThan(1110); // < 18:30
    expect(sun.sunriseText).toMatch(/^\d{2}:\d{2}$/);
    expect(sun.sunsetText).toMatch(/^\d{2}:\d{2}$/);
    expect(sun.suggestedTurnaroundText).toMatch(/^\d{2}:\d{2}$/);
  });

  it('computes km splits, VAM, ascent/descent, and terrain-adjusted ETA', () => {
    const t0 = 1765700000000;
    const seg = Array.from({ length: 120 }, (_, i) => ({
      lat: 11.36 + i * 0.00018, // ~20m per step -> ~2.4 km total
      lon: 106.1665,
      ele: 50 + i * 2,
      timestamp: t0 + i * 20_000,
      speedKmh: 3.6
    }));
    const stats = computeTrackerDetailedStats({
      segments: [seg],
      distanceMeters: 2380,
      movingTimeMs: 119 * 20_000,
      elapsedTimeMs: 119 * 20_000,
      restTimeMs: 0,
      gpsGapTimeMs: 0
    });
    expect(stats.splits.length).toBe(3); // 1km, 1km, ~380m
    expect(stats.totalAscentM).toBeGreaterThan(200);
    expect(stats.vamMetersPerHour).toBeGreaterThan(250);

    const eta = estimateTerrainEtaMs(2000, 300, 3.0);
    expect(eta.isEstimate).toBe(true);
    expect(eta.etaMs).toBeGreaterThan(40 * 60_000);
  });

  it('enforces debounce, accuracy compensation, hysteresis, and cooldown on OffRouteDetector', () => {
    const det = new OffRouteDetector();
    const routeSegs = [[
      { lat: 11.360, lon: 106.160, ele: null, timestamp: null },
      { lat: 11.370, lon: 106.160, ele: null, timestamp: null }
    ]];

    // Poor accuracy (>45m) -> uncertain
    expect(det.evaluate(11.365, 106.165, 60, 50, routeSegs, 1000).status).toBe('uncertain');

    // Far off-route (~540m east): requires 3 consecutive samples to trigger
    expect(det.evaluate(11.365, 106.165, 10, 50, routeSegs, 2000).status).toBe('ok');
    expect(det.evaluate(11.365, 106.165, 10, 50, routeSegs, 3000).status).toBe('ok');
    const r3 = det.evaluate(11.365, 106.165, 10, 50, routeSegs, 4000);
    expect(r3.status).toBe('offroute');
    expect(r3.shouldTriggerAlarm).toBe(true);

    // Within 15s cooldown -> still offroute but alarm throttled
    const r4 = det.evaluate(11.365, 106.165, 10, 50, routeSegs, 6000);
    expect(r4.status).toBe('offroute');
    expect(r4.shouldTriggerAlarm).toBe(false);

    // Hysteresis: 45m (> 0.8 * 50m = 40m) holds alert; 20m clears it
    expect(det.evaluate(11.365, 106.16041, 10, 50, routeSegs, 7000).status).toBe('offroute');
    expect(det.evaluate(11.365, 106.1601, 10, 50, routeSegs, 8000).status).toBe('ok');
  });

  it('provides 2-mode Backtrack and honest SOS message with coordinate age', () => {
    const segs = [[
      { lat: 11.360, lon: 106.160, ele: 50, timestamp: 1000 },
      { lat: 11.365, lon: 106.160, ele: 200, timestamp: 2000 }
    ]];
    const bt = buildRetraceBacktrack(11.365, 106.160, segs)!;
    expect(bt.mode).toBe('retrace');
    expect(bt.bearingDeg).toBeCloseTo(180, 0);

    const wpG = buildWaypointBearingGuidance(11.360, 106.160, { lat: 11.370, lon: 106.160, name: 'Đỉnh', desc: '' });
    expect(wpG.safetyDisclaimer).toContain('KHÔNG phải tuyến đường mòn an toàn');

    const now = 1765700600000;
    const staleMsg = buildSosMessage({
      tripName: 'Bà Đen',
      location: 'Tây Ninh',
      position: { lat: 11.37, lon: 106.16, ele: 500, accuracy: null, timestamp: now - 300_000 },
      batteryPct: 42,
      teamCount: 3,
      nowMs: now
    });
    expect(staleMsg).toContain('VỊ TRÍ LẦN CUỐI');
    expect(staleMsg).toContain('độ chính xác không rõ');
    expect(buildSmsHref('0901-234-567', 'SOS')).toContain('sms:0901-234-567?body=');
  });

  it('evaluates Trip Readiness across READY, NEEDS ATTENTION, NOT READY', () => {
    const rNot = evaluateTripReadiness({
      hasRegionPack: false,
      hasTrail: false,
      hasDem: false,
      storageAvailableBytes: 500_000_000,
      gpsPermissionState: 'denied',
      notificationPermission: 'default',
      batteryPct: 80,
      isIgnoringBatteryOpt: false,
      checklistMandatoryMissingCount: 2,
      hasEmergencyContact: false,
      weatherCacheUpdatedAt: null,
      lastBackupAt: null
    });
    expect(rNot.overall).toBe('NOT READY');

    const rReady = evaluateTripReadiness({
      hasRegionPack: true,
      hasTrail: true,
      hasDem: true,
      storageAvailableBytes: 500_000_000,
      gpsPermissionState: 'granted',
      notificationPermission: 'granted',
      batteryPct: 95,
      isIgnoringBatteryOpt: true,
      checklistMandatoryMissingCount: 0,
      hasEmergencyContact: true,
      weatherCacheUpdatedAt: '2026-12-14T08:00:00Z',
      lastBackupAt: '2026-12-14T08:00:00Z'
    });
    expect(rReady.overall).toBe('READY');
  });
});

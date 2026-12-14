import { describe, expect, it } from 'vitest';
import { decodePlusCode, encodePlusCode, latLonToUtm, parseDmsInput, utmToLatLon } from '../src/safety/coordConverter';

describe('coordinate conversions', () => {
  it('round-trips a southern Vietnam coordinate through UTM', () => {
    const original = { lat: 10.7769, lon: 106.7009 };
    const utm = latLonToUtm(original.lat, original.lon);
    const restored = utmToLatLon(utm.zone, utm.hemisphere, utm.easting, utm.northing);
    expect(utm.zone).toBe(48);
    expect(restored.lat).toBeCloseTo(original.lat, 4);
    expect(restored.lon).toBeCloseTo(original.lon, 4);
  });

  it('round-trips a full Plus Code within its cell precision', () => {
    const original = { lat: 10.7769, lon: 106.7009 };
    const code = encodePlusCode(original.lat, original.lon, 10);
    const decoded = decodePlusCode(code);
    expect(decoded).not.toBeNull();
    expect(Math.abs((decoded?.lat ?? 0) - original.lat)).toBeLessThan(0.0002);
    expect(Math.abs((decoded?.lon ?? 0) - original.lon)).toBeLessThan(0.0002);
  });

  it('rejects invalid minutes and seconds in DMS input', () => {
    expect(parseDmsInput('10°61\'00"N')).toBeNull();
    expect(parseDmsInput('10°10\'75"N')).toBeNull();
  });

  it('rejects invalid UTM coordinates', () => {
    expect(() => latLonToUtm(10, 181)).toThrow();
    expect(() => utmToLatLon(61, 'N', 500000, 1000000)).toThrow();
  });
});

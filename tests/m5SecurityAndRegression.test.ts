import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { escapeHtml, escapeXml } from '../src/core/sanitize';
import { buildGpxXml, MAX_FILE_BYTES, parseGpxText, parseKmlText, parseRouteFile } from '../src/geo/parsers';
import { buildFlythroughTimeline, sampleFlythroughPose } from '../src/map/flythroughEngine';
import { MAX_BACKUP_BYTES, parseBackupJson } from '../src/storage/backupV263';
import { DEFAULT_SETTINGS } from '../src/storage/database';

describe('M5 Security, Validation & Large GPX QA', () => {
  it('escapes HTML/XML payloads cleanly and rejects malformed or oversized files', async () => {
    const xssPayload = `<img src=x onerror="window.__XSS_FIRED__=1"><script>alert(1)</script>`;
    const escapedHtml = escapeHtml(xssPayload);
    expect(escapedHtml).not.toContain('<script>');
    expect(escapedHtml).not.toContain('<img');
    expect(escapedHtml).toContain('&lt;script&gt;');

    const gpxXss = `<?xml version="1.0"?><gpx version="1.1"><trk><name>${escapeXml(xssPayload)}</name><trkseg><trkpt lat="11.37" lon="106.16"/><trkpt lat="11.38" lon="106.17"/></trkseg></trk></gpx>`;
    const parsedGpx = parseGpxText(gpxXss, 'xss.gpx');
    const reExported = buildGpxXml({ name: parsedGpx.name, segments: parsedGpx.segments, waypoints: parsedGpx.waypoints });
    expect(reExported).not.toContain('<script>');
    expect(reExported).toContain('&lt;script&gt;');

    await expect(
      parseRouteFile({
        name: 'huge.gpx',
        size: MAX_FILE_BYTES + 1,
        arrayBuffer: async () => new ArrayBuffer(0)
      })
    ).rejects.toThrow();

    expect(() =>
      parseBackupJson('{ invalid json }', DEFAULT_SETTINGS)
    ).toThrow();
    expect(MAX_BACKUP_BYTES).toBe(80 * 1024 * 1024);
  });

  it('handles GPX edge cases: missing elevation, invalid coordinates filtered, and 150,000-pt Flythrough load', () => {
    // Missing elevation & out-of-range coords
    const messyGpx = `<?xml version="1.0"?><gpx version="1.1"><trk><name>Edge</name><trkseg>
      <trkpt lat="999" lon="500"><ele>100</ele></trkpt>
      <trkpt lat="11.3636" lon="106.1665"></trkpt>
      <trkpt lat="11.3727" lon="106.1676"></trkpt>
    </trkseg></trk></gpx>`;
    const edge = parseGpxText(messyGpx, 'edge.gpx');
    expect(edge.segments[0]?.length).toBe(2);
    expect(edge.hasElevation).toBe(false);
    expect(edge.minEle).toBeNull();

    // 150,000-point multi-segment GPX into FlythroughEngine
    const seg1 = Array.from({ length: 75_000 }, (_, i) => ({
      lat: 11.3 + i * 0.000001,
      lon: 106.16,
      ele: 100 + (i % 500),
      timestamp: null
    }));
    const seg2 = Array.from({ length: 75_000 }, (_, i) => ({
      lat: 11.4 + i * 0.000001,
      lon: 106.17,
      ele: 300 + (i % 600),
      timestamp: null
    }));
    const timeline = buildFlythroughTimeline([seg1, seg2]);
    expect(timeline.totalDistanceM).toBeGreaterThan(15000);
    const poseMid = sampleFlythroughPose(timeline, 0.5, 'trail');
    expect(poseMid).not.toBeNull();
    expect(Number.isFinite(poseMid!.lat)).toBe(true);

    // KML export & import sanity
    const kml = `<?xml version="1.0"?><kml><Document><name>Short</name><Placemark><LineString><coordinates>106.16,11.36,50 106.17,11.37,150</coordinates></LineString></Placemark></Document></kml>`;
    expect(parseKmlText(kml).segments[0]?.length).toBe(2);
  });

  it('contains zero external CDN tags in built dist/index.html and disables insecure mixed content', () => {
    const htmlPath = path.resolve('dist/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).not.toMatch(/https?:\/\/(cdn\.|unpkg\.com|cdn\.jsdelivr\.net|fonts\.googleapis\.com)/i);
    expect(html).toContain('LE DUONG TREKKING');

    const capConfig = fs.readFileSync(path.resolve('capacitor.config.ts'), 'utf8');
    expect(capConfig).toContain('allowMixedContent: false');
    expect(capConfig).toContain('webContentsDebuggingEnabled: false');
  });
});

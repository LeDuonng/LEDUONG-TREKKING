import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  buildGeoJson,
  buildGpxXml,
  buildKmlXml,
  parseGeoJsonText,
  parseGpxText,
  parseKmlText,
  parseKmzBytes
} from '../src/geo/parsers';

describe('Geo Parsers (GPX, KML, KMZ, GeoJSON)', () => {
  it('parses user-provided baden_cot_dien.gpx accurately', () => {
    const gpx = fs.readFileSync(path.resolve('public/data/baden_cot_dien.gpx'), 'utf8');
    const res = parseGpxText(gpx, 'baden_cot_dien.gpx');
    expect(res.segments.length).toBe(1);
    expect(res.segments[0]!.length).toBe(214);
    expect(res.waypoints.length).toBe(3);
    expect(Math.round(res.distance2dMeters)).toBe(2316);
    expect(Math.round(res.distance3dMeters)).toBe(2518);
    expect(res.hasElevation).toBe(true);
    expect(res.elevationQuality).toBe('reference');
    expect(res.minEle).toBe(45);
    expect(res.maxEle).toBe(986);
  });

  it('preserves multi-segment GPX boundaries and supports 150,000 track points', () => {
    const parts: string[] = ['<?xml version="1.0"?><gpx version="1.1"><trk><name>Long 150k</name>'];
    parts.push('<trkseg>');
    for (let i = 0; i < 75_000; i++) {
      parts.push(`<trkpt lat="${(11.3 + i * 0.000001).toFixed(6)}" lon="106.16"><ele>100</ele></trkpt>`);
    }
    parts.push('</trkseg><trkseg>');
    for (let i = 0; i < 75_000; i++) {
      parts.push(`<trkpt lat="${(11.4 + i * 0.000001).toFixed(6)}" lon="106.17"><ele>200</ele></trkpt>`);
    }
    parts.push('</trkseg></trk></gpx>');

    const res = parseGpxText(parts.join(''), 'long150k.gpx');
    expect(res.segments.length).toBe(2);
    expect(res.segments[0]!.length).toBe(75_000);
    expect(res.segments[1]!.length).toBe(75_000);
    expect(res.minEle).toBe(100);
    expect(res.maxEle).toBe(200);
  });

  it('parses KML, KMZ, and GeoJSON and round-trips exports', () => {
    const kml = `<?xml version="1.0" encoding="UTF-8"?>
      <kml xmlns="http://www.opengis.net/kml/2.2">
        <Document>
          <name>Nui Dinh Test</name>
          <Placemark><name>Suoi Da</name><Point><coordinates>107.12,10.52,80</coordinates></Point></Placemark>
          <Placemark><name>Track</name><LineString><coordinates>107.12,10.52,80 107.13,10.53,220</coordinates></LineString></Placemark>
        </Document>
      </kml>`;

    const kmlRes = parseKmlText(kml, 'dinh.kml');
    expect(kmlRes.name).toBe('Nui Dinh Test');
    expect(kmlRes.segments[0]!.length).toBe(2);
    expect(kmlRes.waypoints[0]!.name).toBe('Suoi Da');

    const kmzBytes = zipSync({ 'doc.kml': strToU8(kml) });
    const kmzRes = parseKmzBytes(kmzBytes, 'dinh.kmz');
    expect(kmzRes.sourceFormat).toBe('kmz');
    expect(kmzRes.segments[0]!.length).toBe(2);

    const gpxExport = buildGpxXml({ name: kmlRes.name, segments: kmlRes.segments, waypoints: kmlRes.waypoints });
    expect(parseGpxText(gpxExport).segments[0]!.length).toBe(2);

    const kmlExport = buildKmlXml({ name: kmlRes.name, segments: kmlRes.segments, waypoints: kmlRes.waypoints });
    expect(parseKmlText(kmlExport).segments[0]!.length).toBe(2);

    const geoStr = buildGeoJson({ name: kmlRes.name, segments: kmlRes.segments, waypoints: kmlRes.waypoints });
    const geoRes = parseGeoJsonText(geoStr, 'dinh.geojson');
    expect(geoRes.segments[0]!.length).toBe(2);
    expect(geoRes.waypoints.length).toBe(1);
  });
});

import { unzipSync } from 'fflate';
import { cleanText, escapeXml, isValidLatLon } from '../core/sanitize';
import type { ElevationQuality, GeoPoint, Trail, Waypoint } from '../core/types';
import { computeSegmentsMetrics } from './geoMath';

export const MAX_ROUTE_POINTS = 150_000;
export const MAX_ROUTE_WAYPOINTS = 10_000;
export const MAX_FILE_BYTES = 64 * 1024 * 1024; // 64 MB cap for large 150k GPX/KMZ

export interface ParsedRouteResult {
  name: string;
  segments: GeoPoint[][];
  waypoints: Waypoint[];
  distance2dMeters: number;
  distance3dMeters: number;
  hasElevation: boolean;
  elevationQuality: ElevationQuality;
  elevationSource: string;
  eleGain: number | null;
  eleLoss: number | null;
  minEle: number | null;
  maxEle: number | null;
  notes: string;
  sourceFormat: 'gpx' | 'kml' | 'kmz' | 'geojson';
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function getXmlAttr(attrBlock: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = attrBlock.match(re);
  return m ? decodeXmlEntities(m[1] ?? m[2] ?? '') : null;
}

function getTagText(innerXml: string, tagName: string): string {
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tagName}>`, 'i');
  const m = innerXml.match(re);
  if (!m) return '';
  return decodeXmlEntities(m[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim();
}

/**
 * High-speed GPX 1.1 parser supporting up to 150,000 points without building
 * hundreds of thousands of DOM nodes (critical for mid-range Android WebView).
 */
export function parseGpxText(xmlText: string, fileName = 'route.gpx'): ParsedRouteResult {
  const text = String(xmlText ?? '').trim();
  if (!text || !/<(?:[\w-]+:)?gpx[\s>]/i.test(text) || !/<\/(?:[\w-]+:)?gpx>/i.test(text)) {
    throw new Error('Định dạng tệp GPX/XML không hợp lệ.');
  }

  // Extract metadata
  const metaMatch = text.match(/<(?:[\w-]+:)?metadata(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?metadata>/i);
  const metaXml = metaMatch ? metaMatch[1]! : '';
  const metaName = getTagText(metaXml, 'name');
  const metaDesc = getTagText(metaXml, 'desc');

  const gpxOpenMatch = text.match(/<(?:[\w-]+:)?gpx\b([^>]*)>/i);
  const creator = gpxOpenMatch ? (getXmlAttr(gpxOpenMatch[1] ?? '', 'creator') ?? '') : '';

  const trkNameMatch = text.match(/<(?:[\w-]+:)?trk(?:\s[^>]*)?>[\s\S]*?<(?:[\w-]+:)?name(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?name>/i);
  const rteNameMatch = text.match(/<(?:[\w-]+:)?rte(?:\s[^>]*)?>[\s\S]*?<(?:[\w-]+:)?name(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?name>/i);
  const rawName = (trkNameMatch ? decodeXmlEntities(trkNameMatch[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '')
    || metaName
    || (rteNameMatch ? decodeXmlEntities(rteNameMatch[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim() : '')
    || cleanText(fileName.replace(/\.gpx$/i, ''), 120)
    || 'Tuyến GPX';

  const elevationQuality: ElevationQuality = /OpenTopoMap|đường đồng mức|bổ sung cao độ|enriched/i.test(`${metaDesc} ${creator}`)
    ? 'reference'
    : 'provided';
  const elevationSource = elevationQuality === 'reference'
    ? 'Độ cao tham chiếu từ nguồn GPX (OpenTopoMap/đường đồng mức)'
    : 'GPX có trường elevation (nguồn đo chưa xác minh)';

  const parsePointSequence = (chunk: string, tag: 'trkpt' | 'rtept'): GeoPoint[] => {
    const out: GeoPoint[] = [];
    const re = new RegExp(`<(?:[\\w-]+:)?${tag}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:[\\w-]+:)?${tag}>)`, 'gi');
    let m: RegExpExecArray | null;
    while ((m = re.exec(chunk)) !== null) {
      const attrs = m[1] ?? '';
      const inner = m[2] ?? '';
      const lat = parseFloat(getXmlAttr(attrs, 'lat') ?? '');
      const lon = parseFloat(getXmlAttr(attrs, 'lon') ?? '');
      if (!isValidLatLon(lat, lon)) continue;
      const eleRaw = inner ? getTagText(inner, 'ele') : '';
      const eleNum = eleRaw !== '' ? parseFloat(eleRaw) : NaN;
      const timeRaw = inner ? getTagText(inner, 'time') : '';
      const ts = timeRaw ? Date.parse(timeRaw) : NaN;
      out.push({
        lat,
        lon,
        ele: Number.isFinite(eleNum) ? eleNum : null,
        timestamp: Number.isFinite(ts) ? ts : null
      });
    }
    return out;
  };

  // Preserve <trkseg> boundaries cleanly
  const segments: GeoPoint[][] = [];
  const segRe = /<(?:[\w-]+:)?trkseg(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?trkseg>/gi;
  let segM: RegExpExecArray | null;
  while ((segM = segRe.exec(text)) !== null) {
    const pts = parsePointSequence(segM[1]!, 'trkpt');
    if (pts.length) segments.push(pts);
  }

  if (!segments.length) {
    const trkPts = parsePointSequence(text, 'trkpt');
    if (trkPts.length) segments.push(trkPts);
  }
  if (!segments.length) {
    const rtePts = parsePointSequence(text, 'rtept');
    if (rtePts.length) segments.push(rtePts);
  }

  const waypoints: Waypoint[] = [];
  const wptRe = /<(?:[\w-]+:)?wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?wpt>)/gi;
  let wM: RegExpExecArray | null;
  while ((wM = wptRe.exec(text)) !== null) {
    const attrs = wM[1] ?? '';
    const inner = wM[2] ?? '';
    const lat = parseFloat(getXmlAttr(attrs, 'lat') ?? '');
    const lon = parseFloat(getXmlAttr(attrs, 'lon') ?? '');
    if (!isValidLatLon(lat, lon)) continue;
    const eleRaw = inner ? getTagText(inner, 'ele') : '';
    const eleNum = eleRaw !== '' ? parseFloat(eleRaw) : NaN;
    waypoints.push({
      lat,
      lon,
      ele: Number.isFinite(eleNum) ? eleNum : null,
      name: cleanText(inner ? getTagText(inner, 'name') : '', 120) || 'Điểm đánh dấu GPX',
      desc: cleanText(inner ? getTagText(inner, 'desc') : '', 300)
    });
  }

  const totalPoints = segments.reduce((sum, seg) => sum + seg.length, 0);
  if (totalPoints > MAX_ROUTE_POINTS || waypoints.length > MAX_ROUTE_WAYPOINTS) {
    throw new Error(`Tệp GPX vượt quá giới hạn (${MAX_ROUTE_POINTS.toLocaleString('vi-VN')} điểm track, ${MAX_ROUTE_WAYPOINTS.toLocaleString('vi-VN')} waypoint).`);
  }
  if (totalPoints === 0 && waypoints.length === 0) {
    throw new Error('Tệp GPX không chứa dữ liệu tọa độ hợp lệ (trkpt/rtept/wpt).');
  }

  const metrics = computeSegmentsMetrics(segments);
  return {
    name: cleanText(rawName, 120),
    segments,
    waypoints,
    distance2dMeters: metrics.distance2dMeters,
    distance3dMeters: metrics.distance3dMeters,
    hasElevation: metrics.hasElevation,
    elevationQuality: metrics.hasElevation ? elevationQuality : 'unknown',
    elevationSource: metrics.hasElevation ? elevationSource : 'Không có dữ liệu độ cao trong GPX',
    eleGain: metrics.eleGain,
    eleLoss: metrics.eleLoss,
    minEle: metrics.minEle,
    maxEle: metrics.maxEle,
    notes: cleanText(metaDesc, 500),
    sourceFormat: 'gpx'
  };
}

function parseKmlCoordString(coordText: string): GeoPoint[] {
  const tokens = coordText.trim().split(/\s+/).filter(Boolean);
  const pts: GeoPoint[] = [];
  for (const tok of tokens) {
    const parts = tok.split(',');
    const lon = parseFloat(parts[0] ?? '');
    const lat = parseFloat(parts[1] ?? '');
    const ele = parts[2] !== undefined && parts[2] !== '' ? parseFloat(parts[2]) : NaN;
    if (!isValidLatLon(lat, lon)) continue;
    pts.push({
      lat,
      lon,
      ele: Number.isFinite(ele) ? ele : null,
      timestamp: null
    });
  }
  return pts;
}

export function parseKmlText(xmlText: string, fileName = 'route.kml', sourceFormat: 'kml' | 'kmz' = 'kml'): ParsedRouteResult {
  const text = String(xmlText ?? '').trim();
  if (!text || !/<(?:[\w-]+:)?kml[\s>]/i.test(text)) {
    throw new Error('Định dạng tệp KML không hợp lệ.');
  }

  const docNameMatch = text.match(/<(?:[\w-]+:)?Document(?:\s[^>]*)?>[\s\S]*?<(?:[\w-]+:)?name(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?name>/i);
  const name = cleanText(
    docNameMatch ? decodeXmlEntities(docNameMatch[1]!.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')) : fileName.replace(/\.(kml|kmz)$/i, ''),
    120
  ) || 'Tuyến KML';

  const segments: GeoPoint[][] = [];
  const waypoints: Waypoint[] = [];

  const placemarkRe = /<(?:[\w-]+:)?Placemark(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?Placemark>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = placemarkRe.exec(text)) !== null) {
    const body = pm[1]!;
    const pmName = cleanText(getTagText(body, 'name'), 120) || 'Điểm mốc KML';
    const pmDesc = cleanText(getTagText(body, 'description'), 300);

    // LineString coordinates
    const lineRe = /<(?:[\w-]+:)?LineString(?:\s[^>]*)?>[\s\S]*?<(?:[\w-]+:)?coordinates(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?coordinates>[\s\S]*?<\/(?:[\w-]+:)?LineString>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = lineRe.exec(body)) !== null) {
      const pts = parseKmlCoordString(lm[1]!);
      if (pts.length) segments.push(pts);
    }

    // gx:Track coordinates
    const gxCoordRe = /<gx:coord(?:\s[^>]*)?>([\s\S]*?)<\/gx:coord>/gi;
    const gxPts: GeoPoint[] = [];
    let gm: RegExpExecArray | null;
    while ((gm = gxCoordRe.exec(body)) !== null) {
      const p = gm[1]!.trim().split(/\s+/);
      const lon = parseFloat(p[0] ?? '');
      const lat = parseFloat(p[1] ?? '');
      const ele = p[2] !== undefined ? parseFloat(p[2]) : NaN;
      if (isValidLatLon(lat, lon)) {
        gxPts.push({ lat, lon, ele: Number.isFinite(ele) ? ele : null, timestamp: null });
      }
    }
    if (gxPts.length) segments.push(gxPts);

    // Point placemark -> Waypoint
    const ptRe = /<(?:[\w-]+:)?Point(?:\s[^>]*)?>[\s\S]*?<(?:[\w-]+:)?coordinates(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?coordinates>[\s\S]*?<\/(?:[\w-]+:)?Point>/gi;
    let ptm: RegExpExecArray | null;
    while ((ptm = ptRe.exec(body)) !== null) {
      const parsed = parseKmlCoordString(ptm[1]!);
      if (parsed[0]) {
        waypoints.push({
          lat: parsed[0].lat,
          lon: parsed[0].lon,
          ele: parsed[0].ele,
          name: pmName,
          desc: pmDesc
        });
      }
    }
  }

  const totalPoints = segments.reduce((s, seg) => s + seg.length, 0);
  if (totalPoints > MAX_ROUTE_POINTS || waypoints.length > MAX_ROUTE_WAYPOINTS) {
    throw new Error(`Tệp KML vượt quá giới hạn (${MAX_ROUTE_POINTS.toLocaleString('vi-VN')} điểm).`);
  }
  if (totalPoints === 0 && waypoints.length === 0) {
    throw new Error('Tệp KML không chứa tuyến hoặc điểm hợp lệ.');
  }

  const metrics = computeSegmentsMetrics(segments);
  return {
    name,
    segments,
    waypoints,
    distance2dMeters: metrics.distance2dMeters,
    distance3dMeters: metrics.distance3dMeters,
    hasElevation: metrics.hasElevation,
    elevationQuality: metrics.hasElevation ? 'provided' : 'unknown',
    elevationSource: metrics.hasElevation ? 'KML có cao độ (nguồn chưa xác minh)' : 'Không có dữ liệu độ cao',
    eleGain: metrics.eleGain,
    eleLoss: metrics.eleLoss,
    minEle: metrics.minEle,
    maxEle: metrics.maxEle,
    notes: '',
    sourceFormat
  };
}

export function parseKmzBytes(bytes: Uint8Array, fileName = 'route.kmz'): ParsedRouteResult {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error('Tệp KMZ vượt quá giới hạn 64MB.');
  }
  const files = unzipSync(bytes);
  const kmlNames = Object.keys(files).filter((k) => k.toLowerCase().endsWith('.kml'));
  if (!kmlNames.length) {
    throw new Error('Tệp KMZ không chứa tệp .kml nào bên trong.');
  }
  const preferred = kmlNames.find((k) => k.toLowerCase() === 'doc.kml') ?? kmlNames[0]!;
  const kmlText = new TextDecoder('utf-8').decode(files[preferred]);
  return parseKmlText(kmlText, fileName, 'kmz');
}

export function parseGeoJsonText(jsonText: string, fileName = 'route.geojson'): ParsedRouteResult {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('GeoJSON không hợp lệ.');
  }

  const features: Array<Record<string, unknown>> = [];
  if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
    for (const f of parsed.features) {
      if (f && typeof f === 'object') features.push(f as Record<string, unknown>);
    }
  } else if (parsed.type === 'Feature') {
    features.push(parsed);
  } else if (typeof parsed.type === 'string' && parsed.coordinates) {
    features.push({ type: 'Feature', properties: {}, geometry: parsed });
  } else {
    throw new Error('Cấu trúc GeoJSON không được hỗ trợ.');
  }

  const segments: GeoPoint[][] = [];
  const waypoints: Waypoint[] = [];
  let routeName = cleanText(fileName.replace(/\.(geo)?json$/i, ''), 120) || 'Tuyến GeoJSON';

  const toPoints = (coords: unknown[]): GeoPoint[] => {
    const pts: GeoPoint[] = [];
    for (const c of coords) {
      if (!Array.isArray(c) || c.length < 2) continue;
      const lon = Number(c[0]);
      const lat = Number(c[1]);
      const ele = c[2] !== undefined && c[2] !== null && Number.isFinite(Number(c[2])) ? Number(c[2]) : null;
      if (isValidLatLon(lat, lon)) pts.push({ lat, lon, ele, timestamp: null });
    }
    return pts;
  };

  for (const feat of features) {
    const props = (feat.properties && typeof feat.properties === 'object' ? feat.properties : {}) as Record<string, unknown>;
    const geom = feat.geometry as Record<string, unknown> | null;
    if (!geom || typeof geom !== 'object') continue;
    if (typeof props.name === 'string' && props.name.trim() && routeName === cleanText(fileName.replace(/\.(geo)?json$/i, ''), 120)) {
      routeName = cleanText(props.name, 120);
    }

    if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
      const pts = toPoints(geom.coordinates);
      if (pts.length) segments.push(pts);
    } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
      for (const line of geom.coordinates) {
        if (Array.isArray(line)) {
          const pts = toPoints(line);
          if (pts.length) segments.push(pts);
        }
      }
    } else if (geom.type === 'Point' && Array.isArray(geom.coordinates)) {
      const lon = Number(geom.coordinates[0]);
      const lat = Number(geom.coordinates[1]);
      const ele = geom.coordinates[2] !== undefined && Number.isFinite(Number(geom.coordinates[2])) ? Number(geom.coordinates[2]) : null;
      if (isValidLatLon(lat, lon)) {
        waypoints.push({
          lat,
          lon,
          ele,
          name: cleanText(props.name, 120) || 'Điểm GeoJSON',
          desc: cleanText(props.description ?? props.desc, 300)
        });
      }
    }
  }

  const totalPoints = segments.reduce((s, seg) => s + seg.length, 0);
  if (totalPoints > MAX_ROUTE_POINTS || waypoints.length > MAX_ROUTE_WAYPOINTS) {
    throw new Error(`Tệp GeoJSON vượt quá giới hạn (${MAX_ROUTE_POINTS.toLocaleString('vi-VN')} điểm).`);
  }
  if (totalPoints === 0 && waypoints.length === 0) {
    throw new Error('GeoJSON không chứa LineString/MultiLineString/Point hợp lệ.');
  }

  const metrics = computeSegmentsMetrics(segments);
  return {
    name: routeName,
    segments,
    waypoints,
    distance2dMeters: metrics.distance2dMeters,
    distance3dMeters: metrics.distance3dMeters,
    hasElevation: metrics.hasElevation,
    elevationQuality: metrics.hasElevation ? 'provided' : 'unknown',
    elevationSource: metrics.hasElevation ? 'GeoJSON có cao độ (nguồn chưa xác minh)' : 'Không có dữ liệu độ cao',
    eleGain: metrics.eleGain,
    eleLoss: metrics.eleLoss,
    minEle: metrics.minEle,
    maxEle: metrics.maxEle,
    notes: '',
    sourceFormat: 'geojson'
  };
}

export async function parseRouteFile(file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }): Promise<ParsedRouteResult> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Tệp vượt quá giới hạn 64MB.');
  }
  const lower = file.name.toLowerCase();
  const buf = new Uint8Array(await file.arrayBuffer());
  if (lower.endsWith('.kmz')) {
    return parseKmzBytes(buf, file.name);
  }
  const text = new TextDecoder('utf-8').decode(buf);
  if (lower.endsWith('.kml')) return parseKmlText(text, file.name, 'kml');
  if (lower.endsWith('.geojson') || lower.endsWith('.json')) return parseGeoJsonText(text, file.name);
  return parseGpxText(text, file.name);
}

export function buildGpxXml(trail: Pick<Trail, 'name' | 'segments' | 'waypoints'>): string {
  const nowIso = new Date().toISOString();
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="LE DUONG TREKKING V3" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata>\n    <name>${escapeXml(trail.name)}</name>\n    <time>${nowIso}</time>\n  </metadata>`
  ];
  for (const w of trail.waypoints) {
    if (!isValidLatLon(w.lat, w.lon)) continue;
    lines.push(`  <wpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}">`);
    if (w.ele !== null && w.ele !== undefined && Number.isFinite(w.ele)) lines.push(`    <ele>${w.ele.toFixed(1)}</ele>`);
    lines.push(`    <name>${escapeXml(w.name)}</name>`);
    if (w.desc) lines.push(`    <desc>${escapeXml(w.desc)}</desc>`);
    lines.push('  </wpt>');
  }
  lines.push(`  <trk>\n    <name>${escapeXml(trail.name)}</name>`);
  for (const seg of trail.segments) {
    if (!seg.length) continue;
    lines.push('    <trkseg>');
    for (const pt of seg) {
      if (!isValidLatLon(pt.lat, pt.lon)) continue;
      lines.push(`      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">`);
      if (pt.ele !== null && Number.isFinite(pt.ele)) lines.push(`        <ele>${pt.ele.toFixed(1)}</ele>`);
      if (pt.timestamp && Number.isFinite(pt.timestamp) && pt.timestamp > 0) {
        lines.push(`        <time>${new Date(pt.timestamp).toISOString()}</time>`);
      }
      lines.push('      </trkpt>');
    }
    lines.push('    </trkseg>');
  }
  lines.push('  </trk>\n</gpx>');
  return lines.join('\n');
}

export function buildKmlXml(trail: Pick<Trail, 'name' | 'segments' | 'waypoints'>): string {
  const flat = trail.segments.flat();
  const mid = flat[Math.floor(flat.length * 0.5)] ?? flat[0] ?? { lat: 0, lon: 0 };
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${escapeXml(trail.name)}</name>`,
    `    <LookAt><longitude>${mid.lon.toFixed(6)}</longitude><latitude>${mid.lat.toFixed(6)}</latitude><heading>10</heading><tilt>45</tilt><range>3200</range></LookAt>`,
    '    <Style id="trail3d"><LineStyle><color>ff1673f9</color><width>5</width></LineStyle></Style>'
  ];
  for (const wp of trail.waypoints) {
    if (!isValidLatLon(wp.lat, wp.lon)) continue;
    const eleStr = wp.ele !== null && wp.ele !== undefined && Number.isFinite(wp.ele) ? wp.ele.toFixed(1) : '0';
    lines.push(`    <Placemark><name>${escapeXml(wp.name)}</name>${wp.desc ? `<description>${escapeXml(wp.desc)}</description>` : ''}<Point><altitudeMode>${wp.ele != null ? 'absolute' : 'clampToGround'}</altitudeMode><coordinates>${wp.lon.toFixed(6)},${wp.lat.toFixed(6)},${eleStr}</coordinates></Point></Placemark>`);
  }
  if (trail.segments.some((s) => s.length > 0)) {
    lines.push(`    <Placemark>\n      <name>${escapeXml(trail.name)}</name>\n      <styleUrl>#trail3d</styleUrl>\n      <MultiGeometry>`);
    for (const seg of trail.segments) {
      if (!seg.length) continue;
      const coords = seg
        .map((pt) => `${pt.lon.toFixed(6)},${pt.lat.toFixed(6)},${pt.ele !== null && Number.isFinite(pt.ele) ? pt.ele.toFixed(1) : '0'}`)
        .join(' ');
      lines.push(`        <LineString><tessellate>1</tessellate><altitudeMode>${seg.every((p) => p.ele !== null && Number.isFinite(p.ele)) ? 'absolute' : 'clampToGround'}</altitudeMode><coordinates>${coords}</coordinates></LineString>`);
    }
    lines.push('      </MultiGeometry>\n    </Placemark>');
  }
  lines.push('  </Document>\n</kml>');
  return lines.join('\n');
}

export function buildGeoJson(trail: Pick<Trail, 'name' | 'segments' | 'waypoints'>): string {
  const features: unknown[] = [];
  if (trail.segments.length === 1 && trail.segments[0]!.length > 0) {
    features.push({
      type: 'Feature',
      properties: { name: trail.name },
      geometry: {
        type: 'LineString',
        coordinates: trail.segments[0]!.map((p) => (p.ele !== null ? [p.lon, p.lat, p.ele] : [p.lon, p.lat]))
      }
    });
  } else if (trail.segments.length > 1) {
    features.push({
      type: 'Feature',
      properties: { name: trail.name },
      geometry: {
        type: 'MultiLineString',
        coordinates: trail.segments.map((s) => s.map((p) => (p.ele !== null ? [p.lon, p.lat, p.ele] : [p.lon, p.lat])))
      }
    });
  }
  for (const wp of trail.waypoints) {
    features.push({
      type: 'Feature',
      properties: { name: wp.name, description: wp.desc },
      geometry: {
        type: 'Point',
        coordinates: wp.ele !== null && wp.ele !== undefined ? [wp.lon, wp.lat, wp.ele] : [wp.lon, wp.lat]
      }
    });
  }
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

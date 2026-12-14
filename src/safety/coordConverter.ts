export interface UtmCoords {
  zone: number;
  hemisphere: 'N' | 'S';
  easting: number;
  northing: number;
  band: string;
}

export function toDmsString(deg: number, isLat: boolean): string {
  const hemi = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFloat = (abs - d) * 60;
  const m = Math.floor(minFloat);
  const s = (minFloat - m) * 60;
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(2).padStart(5, '0')}"${hemi}`;
}

export function formatDmsPair(lat: number, lon: number): string {
  return `${toDmsString(lat, true)} ${toDmsString(lon, false)}`;
}

export function parseDmsInput(input: string): number | null {
  const m = input.trim().match(/^(-?\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)?\D*(\d+(?:\.\d+)?)?\D*([NSEWnsew])?$/);
  if (!m) return null;
  const d = Math.abs(Number(m[1]));
  const min = m[2] ? Number(m[2]) : 0;
  const sec = m[3] ? Number(m[3]) : 0;
  if (!Number.isFinite(d) || !Number.isFinite(min) || !Number.isFinite(sec)) return null;
  if (min < 0 || min >= 60 || sec < 0 || sec >= 60) return null;
  const hemi = (m[4] || '').toUpperCase();
  const signedInput = Number(m[1]) < 0;
  const negativeHemisphere = hemi === 'S' || hemi === 'W';
  const positiveHemisphere = hemi === 'N' || hemi === 'E';
  if (signedInput && positiveHemisphere) return null;
  let dec = d + min / 60 + sec / 3600;
  if (negativeHemisphere || (!hemi && signedInput)) dec = -dec;
  return dec;
}

const UTM_BANDS = 'CDEFGHJKLMNPQRSTUVWX';

export function latLonToUtm(lat: number, lon: number): UtmCoords {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -80 || lat > 84 || lon < -180 || lon > 180) {
    throw new Error('Tọa độ UTM không hợp lệ. Vĩ độ phải từ -80° đến +84°, kinh độ từ -180° đến +180°.');
  }
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const k0 = 0.9996;

  const zone = Math.min(60, Math.floor((lon + 180) / 6) + 1);
  const lon0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);
  const phi = (lat * Math.PI) / 180;
  const lam = (lon * Math.PI) / 180;

  const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const T = Math.tan(phi) ** 2;
  const C = ep2 * Math.cos(phi) ** 2;
  const A = Math.cos(phi) * (lam - lon0);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * phi -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * phi) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * phi) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * phi));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T ** 2 + 72 * C - 58 * ep2) * A ** 5) / 120) +
    500000.0;

  let northing =
    k0 *
    (M +
      N *
        Math.tan(phi) *
        (A ** 2 / 2 +
          ((5 - T + 9 * C + 4 * C ** 2) * A ** 4) / 24 +
          ((61 - 58 * T + T ** 2 + 600 * C - 330 * ep2) * A ** 6) / 720));

  const hemisphere: 'N' | 'S' = lat >= 0 ? 'N' : 'S';
  if (lat < 0) northing += 10000000.0;

  const bandIdx = Math.max(0, Math.min(UTM_BANDS.length - 1, Math.floor((lat + 80) / 8)));
  return {
    zone,
    hemisphere,
    band: UTM_BANDS[bandIdx]!,
    easting: Math.round(easting * 100) / 100,
    northing: Math.round(northing * 100) / 100
  };
}

export function utmToLatLon(zone: number, hemisphere: 'N' | 'S', easting: number, northing: number): { lat: number; lon: number } {
  if (!Number.isInteger(zone) || zone < 1 || zone > 60 || (hemisphere !== 'N' && hemisphere !== 'S') ||
      !Number.isFinite(easting) || !Number.isFinite(northing) || easting < 100000 || easting > 900000 || northing < 0 || northing > 10000000) {
    throw new Error('Tham số UTM không hợp lệ.');
  }
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const k0 = 0.9996;

  const x = easting - 500000.0;
  const y = hemisphere === 'S' ? northing - 10000000.0 : northing;
  const lon0 = ((zone - 1) * 6 - 180 + 3) * (Math.PI / 180);

  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const N1 = a / Math.sqrt(1 - e2 * Math.sin(phi1) ** 2);
  const T1 = Math.tan(phi1) ** 2;
  const C1 = ep2 * Math.cos(phi1) ** 2;
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * Math.sin(phi1) ** 2, 1.5);
  const D = x / (N1 * k0);

  const latRad =
    phi1 -
    ((N1 * Math.tan(phi1)) / R1) *
      (D ** 2 / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * ep2 - 3 * C1 ** 2) * D ** 6) / 720);

  const lonRad =
    lon0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * ep2 + 24 * T1 ** 2) * D ** 5) / 120) /
      Math.cos(phi1);

  return {
    lat: Number(((latRad * 180) / Math.PI).toFixed(6)),
    lon: Number(((lonRad * 180) / Math.PI).toFixed(6))
  };
}

// Open Location Code (Plus Codes) standard base-20 alphabet
const OLC_ALPHABET = '23456789CFGHJMPQRVWX';
const OLC_PAIRS = [20, 1, 0.05, 0.0025, 0.000125];

export function encodePlusCode(lat: number, lon: number, codeLength = 10): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    throw new Error('Tọa độ Plus Code không hợp lệ.');
  }
  if (codeLength !== 8 && codeLength !== 10) throw new Error('Độ dài Plus Code hỗ trợ là 8 hoặc 10 ký tự.');
  const clampedLat = Math.max(-90, Math.min(90, lat));
  let normLon = ((lon + 180) % 360 + 360) % 360 - 180;
  let latVal = clampedLat === 90 ? 180 - 1e-10 : clampedLat + 90;
  let lonVal = normLon + 180;

  let code = '';
  for (let i = 0; i < 5 && code.length < codeLength; i++) {
    const res = OLC_PAIRS[i]!;
    const latDigit = Math.floor(latVal / res);
    const lonDigit = Math.floor(lonVal / res);
    latVal -= latDigit * res;
    lonVal -= lonDigit * res;
    code += OLC_ALPHABET[latDigit]! + OLC_ALPHABET[lonDigit]!;
    if (i === 3) code += '+';
  }
  return code;
}

export function decodePlusCode(plusCode: string): { lat: number; lon: number } | null {
  const clean = plusCode.trim().toUpperCase().replace('+', '');
  if ((clean.length !== 8 && clean.length !== 10) || clean.length % 2 !== 0) return null;
  let lat = 0;
  let lon = 0;
  let lastRes = 20;
  for (let i = 0; i < clean.length / 2; i++) {
    const res = OLC_PAIRS[i];
    if (!res) break;
    lastRes = res;
    const ld = OLC_ALPHABET.indexOf(clean[i * 2]!);
    const nd = OLC_ALPHABET.indexOf(clean[i * 2 + 1]!);
    if (ld < 0 || nd < 0) return null;
    lat += ld * res;
    lon += nd * res;
  }
  return {
    lat: Number((lat - 90 + lastRes / 2).toFixed(6)),
    lon: Number((lon - 180 + lastRes / 2).toFixed(6))
  };
}

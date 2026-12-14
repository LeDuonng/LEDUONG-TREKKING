export interface SunTimesResult {
  sunriseMinutesLocal: number | null;
  sunsetMinutesLocal: number | null;
  sunriseText: string;
  sunsetText: string;
  goldenHourStartText: string;
  remainingDaylightMin: number | null;
  suggestedTurnaroundText: string;
}

function degToRad(d: number): number {
  return (d * Math.PI) / 180;
}
function radToDeg(r: number): number {
  return (r * 180) / Math.PI;
}

function formatLocalMinutes(mins: number): string {
  const norm = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Offline NOAA Solar Calculation for Sunrise, Sunset, Golden Hour,
 * and trekking Turnaround Time (1.5h before sunset or custom descent buffer).
 */
export function calculateSunAndTurnaround(
  lat: number,
  lon: number,
  date: Date = new Date(),
  tzOffsetMinutes: number = -date.getTimezoneOffset(),
  descentSafetyBufferMin = 90
): SunTimesResult {
  // Julian Day at 00:00 UTC of local date
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  const jdn = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  const jd = jdn + 0.5 - tzOffsetMinutes / 1440;
  const t = (jd - 2451545.0) / 36525.0;

  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const mAnom = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const ecc = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);

  const c =
    Math.sin(degToRad(mAnom)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(degToRad(2 * mAnom)) * (0.019993 - 0.000101 * t) +
    Math.sin(degToRad(3 * mAnom)) * 0.000289;

  const trueLong = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(degToRad(omega));

  const meanObliq = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const obliqCorr = meanObliq + 0.00256 * Math.cos(degToRad(omega));
  const declin = radToDeg(Math.asin(Math.sin(degToRad(obliqCorr)) * Math.sin(degToRad(appLong))));

  const varY = Math.tan(degToRad(obliqCorr / 2)) ** 2;
  const eqOfTime =
    4 *
    radToDeg(
      varY * Math.sin(2 * degToRad(l0)) -
        2 * ecc * Math.sin(degToRad(mAnom)) +
        4 * ecc * varY * Math.sin(degToRad(mAnom)) * Math.cos(2 * degToRad(l0)) -
        0.5 * varY * varY * Math.sin(4 * degToRad(l0)) -
        1.25 * ecc * ecc * Math.sin(2 * degToRad(mAnom))
    );

  // Sunrise/Sunset zenith = 90.833 deg
  const cosHa =
    Math.cos(degToRad(90.833)) / (Math.cos(degToRad(lat)) * Math.cos(degToRad(declin))) -
    Math.tan(degToRad(lat)) * Math.tan(degToRad(declin));

  if (cosHa < -1 || cosHa > 1) {
    return {
      sunriseMinutesLocal: null,
      sunsetMinutesLocal: null,
      sunriseText: 'Không xác định',
      sunsetText: 'Không xác định',
      goldenHourStartText: 'Không xác định',
      remainingDaylightMin: null,
      suggestedTurnaroundText: 'Không xác định'
    };
  }

  const haDeg = radToDeg(Math.acos(cosHa));
  const solarNoonMin = 720 - 4 * lon - eqOfTime + tzOffsetMinutes;
  const sunriseMin = solarNoonMin - haDeg * 4;
  const sunsetMin = solarNoonMin + haDeg * 4;

  const nowLocalMin = date.getHours() * 60 + date.getMinutes();
  const remainingDaylightMin =
    nowLocalMin >= sunriseMin && nowLocalMin <= sunsetMin
      ? Math.round(sunsetMin - nowLocalMin)
      : nowLocalMin < sunriseMin
        ? Math.round(sunsetMin - sunriseMin)
        : 0;

  const turnaroundMin = Math.max(sunriseMin, sunsetMin - descentSafetyBufferMin);

  return {
    sunriseMinutesLocal: Math.round(sunriseMin),
    sunsetMinutesLocal: Math.round(sunsetMin),
    sunriseText: formatLocalMinutes(sunriseMin),
    sunsetText: formatLocalMinutes(sunsetMin),
    goldenHourStartText: formatLocalMinutes(sunsetMin - 45),
    remainingDaylightMin,
    suggestedTurnaroundText: formatLocalMinutes(turnaroundMin)
  };
}

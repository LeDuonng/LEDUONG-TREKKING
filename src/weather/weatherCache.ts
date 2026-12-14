import type { WeatherCacheRecord } from '../core/types';
import type { DatabaseService } from '../storage/database';

export interface WeatherViewResult {
  mode: 'online-fresh' | 'offline-cache' | 'unavailable';
  record: WeatherCacheRecord | null;
  ageMinutes: number | null;
  isStale: boolean;
  message: string;
}

export function describeWeatherAge(fetchedAtIso: string, nowMs = Date.now()): { ageMinutes: number; isStale: boolean; label: string } {
  const ts = Date.parse(fetchedAtIso);
  if (!Number.isFinite(ts)) return { ageMinutes: 9999, isStale: true, label: 'Không rõ thời điểm' };
  const ageMinutes = Math.max(0, Math.round((nowMs - ts) / 60000));
  const isStale = ageMinutes > 180; // > 3 hours
  const label =
    ageMinutes < 60
      ? `${ageMinutes} phút trước`
      : ageMinutes < 1440
        ? `${Math.floor(ageMinutes / 60)} giờ ${ageMinutes % 60} phút trước`
        : `${Math.floor(ageMinutes / 1440)} ngày trước`;
  return { ageMinutes, isStale, label };
}

export async function fetchAndCacheWeather(
  db: DatabaseService,
  opts: { key: string; locationName: string; lat: number; lon: number }
): Promise<WeatherViewResult> {
  const cached = await db.getWeatherCache(opts.key);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (!cached) {
      return {
        mode: 'unavailable',
        record: null,
        ageMinutes: null,
        isStale: true,
        message: 'Đang Offline và chưa có dữ liệu thời tiết được cache cho khu vực này. Không tự suy đoán thời tiết hiện tại.'
      };
    }
    const age = describeWeatherAge(cached.fetchedAt);
    return {
      mode: 'offline-cache',
      record: cached,
      ageMinutes: age.ageMinutes,
      isStale: age.isStale,
      message: age.isStale
        ? `Dữ liệu cache đã cũ (${age.label}). Không dùng thay thế thời tiết trực tiếp.`
        : `Dữ liệu đã cache từ ${age.label}.`
    };
  }

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 5000);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${opts.lat.toFixed(4)}&longitude=${opts.lon.toFixed(4)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(t);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = (await res.json()) as {
      current: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code?: number };
      daily: { temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
    };

    const code = Number(data.current.weather_code ?? 0);
    const record: WeatherCacheRecord = {
      key: opts.key,
      locationName: opts.locationName,
      lat: opts.lat,
      lon: opts.lon,
      fetchedAt: new Date().toISOString(),
      currentTempC: Math.round(data.current.temperature_2m),
      humidityPct: Math.round(data.current.relative_humidity_2m),
      windKmh: Math.round(data.current.wind_speed_10m),
      weatherCode: code,
      dailyMinC: Math.round(data.daily.temperature_2m_min[0] ?? data.current.temperature_2m),
      dailyMaxC: Math.round(data.daily.temperature_2m_max[0] ?? data.current.temperature_2m),
      rainProbPct: Math.round(data.daily.precipitation_probability_max[0] ?? 0),
      hasThunderstormRisk: code >= 95,
      source: 'Open-Meteo'
    };
    await db.saveWeatherCache(record);

    return {
      mode: 'online-fresh',
      record,
      ageMinutes: 0,
      isStale: false,
      message: 'Dữ liệu thời tiết vừa cập nhật trực tuyến.'
    };
  } catch {
    if (cached) {
      const age = describeWeatherAge(cached.fetchedAt);
      return {
        mode: 'offline-cache',
        record: cached,
        ageMinutes: age.ageMinutes,
        isStale: age.isStale,
        message: `Không lấy được dữ liệu mới; đang hiển thị cache từ ${age.label}.`
      };
    }
    return {
      mode: 'unavailable',
      record: null,
      ageMinutes: null,
      isStale: true,
      message: 'Không kết nối được máy chủ thời tiết và chưa có dữ liệu cache.'
    };
  }
}

import { describe, expect, it } from 'vitest';
import { describeWeatherAge } from '../src/weather/weatherCache';

describe('weather cache age labels', () => {
  it('marks data older than three hours as stale', () => {
    const now = Date.UTC(2026, 11, 14, 12, 0, 0);
    const value = describeWeatherAge(new Date(now - 4 * 60 * 60 * 1000).toISOString(), now);
    expect(value.isStale).toBe(true);
    expect(value.ageMinutes).toBe(240);
  });

  it('handles malformed timestamps explicitly', () => {
    const value = describeWeatherAge('not-a-date', 0);
    expect(value.isStale).toBe(true);
    expect(value.label).toBe('Không rõ thời điểm');
  });
});

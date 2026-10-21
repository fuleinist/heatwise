// Shared test fixtures. Deterministic data only.

import type { Forecast } from '../src/weather.js';

// A raw payload with the same shape the Open-Meteo API returns.
export function rawPayload(): Record<string, unknown> {
  return {
    latitude: -33.73,
    longitude: 151.05,
    timezone: 'Australia/Sydney',
    utc_offset_seconds: 39600,
    daily: {
      time: ['2026-10-21', '2026-10-22'],
      temperature_2m_max: [24.1, 26.8],
      temperature_2m_min: [13.2, 15.6],
      apparent_temperature_max: [24.9, 27.4],
      apparent_temperature_min: [12.8, 15.1],
      relative_humidity_2m_mean: [72, 68],
    },
    hourly: {
      time: [
        '2026-10-21T00:00',
        '2026-10-21T12:00',
        '2026-10-21T15:00',
        '2026-10-21T18:00',
        '2026-10-22T00:00',
        '2026-10-22T12:00',
        '2026-10-22T15:00',
        '2026-10-22T18:00',
      ],
      temperature_2m: [13.5, 23.2, 24.1, 20.0, 15.9, 25.9, 26.8, 22.1],
      apparent_temperature: [12.9, 23.0, 24.9, 19.6, 15.2, 26.2, 27.4, 21.5],
      relative_humidity_2m: [82, 60, 55, 63, 79, 57, 52, 61],
    },
  };
}

// A normalized forecast with a five-day heatwave (2026-01-12 .. 2026-01-16).
export function heatForecast(): Forecast {
  const time = [
    '2026-01-10',
    '2026-01-11',
    '2026-01-12',
    '2026-01-13',
    '2026-01-14',
    '2026-01-15',
    '2026-01-16',
    '2026-01-17',
    '2026-01-18',
    '2026-01-19',
  ];
  const tMax = [27, 29, 33, 36, 41, 39, 32, 26, 24, 25];
  const tMin = [16, 16.5, 21, 23, 26, 25, 22, 16, 14, 15];
  const atMax = [27.5, 30, 34, 38, 43, 41, 33, 26.5, 24.5, 25.5];
  const atMin = [15.5, 16, 21, 23, 26, 25, 22, 15.5, 13.5, 14.5];
  const rh = [65, 60, 55, 50, 45, 42, 48, 62, 70, 68];

  const hourlyTime: string[] = [];
  const hourlyT: number[] = [];
  const hourlyAt: number[] = [];
  const hourlyRh: number[] = [];

  for (let d = 0; d < time.length; d++) {
    for (let h = 0; h < 24; h++) {
      const day = time[d];
      hourlyTime.push(`${day}T${String(h).padStart(2, '0')}:00`);
      const f = (1 + Math.sin(((h - 9) / 24) * Math.PI * 2)) / 2;
      const t = tMin[d] + (tMax[d] - tMin[d]) * f;
      hourlyT.push(Math.round(t * 10) / 10);
      hourlyAt.push(Math.round((t + 1.5 * f - 0.5) * 10) / 10);
      hourlyRh.push(rh[d]);
    }
  }

  return {
    latitude: -33.9,
    longitude: 151.2,
    timezone: 'Australia/Sydney',
    utcOffsetSeconds: 39600,
    daily: {
      time,
      temperature_2m_max: tMax,
      temperature_2m_min: tMin,
      apparent_temperature_max: atMax,
      apparent_temperature_min: atMin,
      relative_humidity_2m_mean: rh,
    },
    hourly: {
      time: hourlyTime,
      temperature_2m: hourlyT,
      apparent_temperature: hourlyAt,
      relative_humidity_2m: hourlyRh,
    },
  };
}

// A mild stretch with no heat stress.
export function mildForecast(): Forecast {
  const base = heatForecast();
  return {
    ...base,
    daily: {
      time: base.daily.time,
      temperature_2m_max: base.daily.time.map(() => 24),
      temperature_2m_min: base.daily.time.map(() => 13),
      apparent_temperature_max: base.daily.time.map(() => 24),
      apparent_temperature_min: base.daily.time.map(() => 12.5),
      relative_humidity_2m_mean: base.daily.time.map(() => 60),
    },
    hourly: {
      time: base.hourly.time,
      temperature_2m: base.hourly.temperature_2m.map(() => 18),
      apparent_temperature: base.hourly.apparent_temperature.map(() => 17),
      relative_humidity_2m: base.hourly.relative_humidity_2m.map(() => 60),
    },
  };
}
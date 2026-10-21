// Open-Meteo forecast client. Zero runtime dependencies.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface DailySeries {
  time: string[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  apparent_temperature_max: number[];
  apparent_temperature_min: number[];
  relative_humidity_2m_mean: number[];
}

export interface HourlySeries {
  time: string[];
  temperature_2m: number[];
  apparent_temperature: number[];
  relative_humidity_2m: number[];
}

export interface Forecast {
  latitude: number;
  longitude: number;
  timezone: string;
  utcOffsetSeconds: number;
  daily: DailySeries;
  hourly: HourlySeries;
}

export interface ForecastCache {
  fetchedAt: string;
  sourceUrl: string;
  forecast: Forecast;
}

export interface Home {
  latitude: number;
  longitude: number;
}

export interface FetchOptions {
  pastDays?: number;
  forecastDays?: number;
  base?: string;
}

export interface HomeWindowOptions {
  pastDays?: number;
  forecastDays?: number;
  base?: string;
}

export const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast';

export const DAILY_VARS = [
  'temperature_2m_max',
  'temperature_2m_min',
  'apparent_temperature_max',
  'apparent_temperature_min',
  'relative_humidity_2m_mean',
] as const;

export const HOURLY_VARS = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m'] as const;

export const PAST_DAYS_DEFAULT = 3;
export const FORECAST_DAYS_DEFAULT = 7;

export function buildForecastUrl(home: Home, opts: HomeWindowOptions = {}): string {
  const base = opts.base ?? FORECAST_BASE;
  const params = new URLSearchParams({
    latitude: String(home.latitude),
    longitude: String(home.longitude),
    daily: DAILY_VARS.join(','),
    hourly: HOURLY_VARS.join(','),
    timezone: 'auto',
    past_days: String(opts.pastDays ?? PAST_DAYS_DEFAULT),
    forecast_days: String(opts.forecastDays ?? FORECAST_DAYS_DEFAULT),
  });
  return `${base}?${params.toString()}`;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function section(payload: Record<string, unknown>, key: string): Record<string, unknown> {
  const s = payload[key];
  if (!isObject(s)) throw new Error(`bad forecast payload: missing ${key}`);
  return s;
}

function timeArray(s: Record<string, unknown>, where: string): string[] {
  const t = s.time;
  if (!Array.isArray(t) || t.length === 0 || t.some((v) => typeof v !== 'string')) {
    throw new Error(`bad forecast payload: ${where}.time must be a non-empty string array`);
  }
  return t as string[];
}

function numArray(s: Record<string, unknown>, key: string, len: number, where: string): number[] {
  const arr = s[key];
  if (!Array.isArray(arr) || arr.length !== len) {
    throw new Error(`bad forecast payload: ${where}.${key} must hold ${len} values`);
  }
  return arr.map((v, i) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error(`bad forecast payload: ${where}.${key}[${i}] is not a number`);
    }
    return v;
  });
}

export function parseForecast(payload: unknown): Forecast {
  if (!isObject(payload)) throw new Error('bad forecast payload: not an object');
  const dailyRaw = section(payload, 'daily');
  const hourlyRaw = section(payload, 'hourly');

  const dailyTime = timeArray(dailyRaw, 'daily');
  const hourlyTime = timeArray(hourlyRaw, 'hourly');

  const latitude = payload.latitude;
  const longitude = payload.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    throw new Error('bad forecast payload: missing latitude or longitude');
  }
  const timezone = payload.timezone;
  if (typeof timezone !== 'string') throw new Error('bad forecast payload: missing timezone');
  const offset = payload.utc_offset_seconds;
  if (typeof offset !== 'number' || !Number.isFinite(offset)) {
    throw new Error('bad forecast payload: missing utc_offset_seconds');
  }

  const daily: DailySeries = {
    time: dailyTime,
    temperature_2m_max: numArray(dailyRaw, 'temperature_2m_max', dailyTime.length, 'daily'),
    temperature_2m_min: numArray(dailyRaw, 'temperature_2m_min', dailyTime.length, 'daily'),
    apparent_temperature_max: numArray(dailyRaw, 'apparent_temperature_max', dailyTime.length, 'daily'),
    apparent_temperature_min: numArray(dailyRaw, 'apparent_temperature_min', dailyTime.length, 'daily'),
    relative_humidity_2m_mean: numArray(dailyRaw, 'relative_humidity_2m_mean', dailyTime.length, 'daily'),
  };

  const hourly: HourlySeries = {
    time: hourlyTime,
    temperature_2m: numArray(hourlyRaw, 'temperature_2m', hourlyTime.length, 'hourly'),
    apparent_temperature: numArray(hourlyRaw, 'apparent_temperature', hourlyTime.length, 'hourly'),
    relative_humidity_2m: numArray(hourlyRaw, 'relative_humidity_2m', hourlyTime.length, 'hourly'),
  };

  return { latitude, longitude, timezone, utcOffsetSeconds: offset, daily, hourly };
}

export function isForecast(v: unknown): v is Forecast {
  if (!isObject(v)) return false;
  if (typeof v.timezone !== 'string') return false;
  if (typeof v.utcOffsetSeconds !== 'number') return false;
  const d = v.daily;
  const h = v.hourly;
  if (!isObject(d) || !isObject(h)) return false;
  if (!Array.isArray(d.time) || !Array.isArray(h.time)) return false;
  if (d.time.length === 0 || h.time.length === 0) return false;
  const checks: Array<[Record<string, unknown>, string[]]> = [
    [d, [ 'temperature_2m_max', 'temperature_2m_min', 'apparent_temperature_max', 'apparent_temperature_min', 'relative_humidity_2m_mean' ]],
    [h, [ 'temperature_2m', 'apparent_temperature', 'relative_humidity_2m' ]],
  ];
  for (const [record, keys] of checks) {
    const len = (record.time as unknown[]).length;
    for (const key of keys) {
      const arr = record[key];
      if (!Array.isArray(arr) || arr.length !== len) return false;
    }
  }
  return true;
}

export function forecastCachePath(dataDir: string): string {
  return join(dataDir, 'cache', 'forecast.json');
}

export function isCache(v: unknown): v is ForecastCache {
  return (
    isObject(v) &&
    typeof v.fetchedAt === 'string' &&
    typeof v.sourceUrl === 'string' &&
    isForecast(v.forecast)
  );
}

export function loadCache(path: string): ForecastCache | null {
  try {
    const v: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return isCache(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveCache(path: string, cache: ForecastCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cache, null, 2) + '\n', 'utf8');
}

export function isFresh(cache: ForecastCache, now: Date, maxAgeHours: number): boolean {
  const t = Date.parse(cache.fetchedAt);
  return Number.isFinite(t) && now.getTime() - t <= maxAgeHours * 3_600_000;
}

export async function fetchForecast(home: Home, opts: FetchOptions = {}): Promise<ForecastCache> {
  const url = buildForecastUrl(home, opts);
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) {
    let reason = '';
    try {
      const body = (await res.json()) as { reason?: unknown };
      if (typeof body?.reason === 'string') reason = body.reason;
    } catch {
      // keep the status only
    }
    throw new Error(`open-meteo error ${res.status}${reason ? `: ${reason}` : ''}`);
  }
  const payload: unknown = await res.json();
  return { fetchedAt: new Date().toISOString(), sourceUrl: url, forecast: parseForecast(payload) };
}
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildForecastUrl,
  parseForecast,
  isForecast,
  forecastCachePath,
  isCache,
  loadCache,
  saveCache,
  isFresh,
  fetchForecast,
  FORECAST_BASE,
  DAILY_VARS,
  HOURLY_VARS,
} from '../src/weather.js';
import { rawPayload } from './fixtures.js';

const HOME = { latitude: -33.73, longitude: 151.05 };

async function withFetchStub<T>(stub: (url: string) => Response, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = ((input: unknown) => Promise.resolve(stub(String(input)))) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-weather-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('buildForecastUrl uses documented defaults', () => {
  const url = buildForecastUrl(HOME);
  assert.ok(url.startsWith(`${FORECAST_BASE}?`));
  const params = new URL(url).searchParams;
  assert.equal(params.get('latitude'), '-33.73');
  assert.equal(params.get('longitude'), '151.05');
  assert.equal(params.get('daily'), DAILY_VARS.join(','));
  assert.equal(params.get('hourly'), HOURLY_VARS.join(','));
  assert.equal(params.get('timezone'), 'auto');
  assert.equal(params.get('past_days'), '3');
  assert.equal(params.get('forecast_days'), '7');
});

test('buildForecastUrl accepts overrides', () => {
  const url = buildForecastUrl(HOME, { pastDays: 5, forecastDays: 10, base: 'https://example.test/fc' });
  assert.ok(url.startsWith('https://example.test/fc?'));
  const params = new URL(url).searchParams;
  assert.equal(params.get('past_days'), '5');
  assert.equal(params.get('forecast_days'), '10');
});

test('parseForecast reads a full payload', () => {
  const f = parseForecast(rawPayload());
  assert.equal(f.timezone, 'Australia/Sydney');
  assert.equal(f.utcOffsetSeconds, 39600);
  assert.equal(f.latitude, -33.73);
  assert.equal(f.daily.time.length, 2);
  assert.deepEqual(f.daily.temperature_2m_max, [24.1, 26.8]);
  assert.equal(f.hourly.time.length, 8);
  assert.equal(f.hourly.apparent_temperature[6], 27.4);
});

test('parseForecast rejects bad payloads', () => {
  assert.throws(() => parseForecast('x'), /not an object/);
  assert.throws(() => parseForecast({}), /missing daily/);
  const noHourly = rawPayload();
  delete noHourly.hourly;
  assert.throws(() => parseForecast(noHourly), /missing hourly/);
  const badTime = rawPayload();
  (badTime.daily as Record<string, unknown>).time = 'x';
  assert.throws(() => parseForecast(badTime), /daily\.time/);
});

test('parseForecast rejects length mismatches and non-numbers', () => {
  const short = rawPayload();
  (short.daily as Record<string, unknown>).temperature_2m_max = [1];
  assert.throws(() => parseForecast(short), /temperature_2m_max/);
  const badValue = rawPayload();
  (badValue.hourly as Record<string, unknown>).temperature_2m = ['x', 'x', 'x', 'x', 'x', 'x', 'x', 'x'];
  assert.throws(() => parseForecast(badValue), /not a number/);
});

test('parseForecast rejects missing metadata', () => {
  const noTz = rawPayload();
  delete noTz.timezone;
  assert.throws(() => parseForecast(noTz), /timezone/);
  const noOffset = rawPayload();
  delete noOffset.utc_offset_seconds;
  assert.throws(() => parseForecast(noOffset), /utc_offset_seconds/);
  const noLat = rawPayload();
  delete noLat.latitude;
  assert.throws(() => parseForecast(noLat), /latitude/);
});

test('isForecast guards the normalized shape', () => {
  assert.equal(isForecast(parseForecast(rawPayload())), true);
  assert.equal(isForecast({}), false);
  assert.equal(isForecast(null), false);
  const broken = parseForecast(rawPayload());
  broken.daily.temperature_2m_max = [];
  assert.equal(isForecast(broken), false);
});

test('forecastCachePath points to the cache file', () => {
  assert.equal(forecastCachePath('data'), join('data', 'cache', 'forecast.json'));
});

test('saveCache and loadCache round trip', () => {
  withTempDir((dir) => {
    const path = forecastCachePath(dir);
    const cache = {
      fetchedAt: '2026-10-22T06:00:00.000Z',
      sourceUrl: buildForecastUrl(HOME),
      forecast: parseForecast(rawPayload()),
    };
    saveCache(path, cache);
    const loaded = loadCache(path);
    assert.ok(loaded);
    assert.equal(loaded.fetchedAt, cache.fetchedAt);
    assert.equal(loaded.forecast.daily.time.length, 2);
    assert.equal(loaded.forecast.hourly.time.length, 8);
  });
});

test('loadCache returns null for missing or bad files', () => {
  withTempDir((dir) => {
    assert.equal(loadCache(join(dir, 'nope.json')), null);
    const bad = join(dir, 'bad.json');
    saveCache(bad, { fetchedAt: 'x', sourceUrl: 'y', forecast: {} as never });
    assert.equal(loadCache(bad), null);
  });
});

test('isCache checks the wrapper shape', () => {
  assert.equal(isCache({}), false);
  assert.equal(isCache({ fetchedAt: 'x', sourceUrl: 'y', forecast: {} }), false);
  assert.equal(
    isCache({ fetchedAt: 'x', sourceUrl: 'y', forecast: parseForecast(rawPayload()) }),
    true,
  );
});

test('isFresh respects the age window', () => {
  const now = new Date('2026-10-22T06:00:00.000Z');
  const mk = (fetchedAt: string): { fetchedAt: string; sourceUrl: string; forecast: never } =>
    ({ fetchedAt, sourceUrl: 'u', forecast: null as never });
  assert.equal(isFresh(mk('2026-10-22T05:00:00.000Z'), now, 3), true);
  assert.equal(isFresh(mk('2026-10-22T03:00:00.000Z'), now, 3), true);
  assert.equal(isFresh(mk('2026-10-22T02:59:00.000Z'), now, 3), false);
  assert.equal(isFresh(mk('2026-10-22T01:00:00.000Z'), now, 3), false);
  assert.equal(isFresh(mk('not a date'), now, 3), false);
});

test('fetchForecast returns a parsed cache', async () => {
  await withFetchStub(
    (url) => {
      assert.ok(url.includes('latitude=-33.73'));
      return new Response(JSON.stringify(rawPayload()), { status: 200 });
    },
    async () => {
      const cache = await fetchForecast(HOME);
      assert.equal(cache.forecast.timezone, 'Australia/Sydney');
      assert.ok(cache.sourceUrl.includes('api.open-meteo.com'));
      assert.ok(Number.isFinite(Date.parse(cache.fetchedAt)));
    },
  );
});

test('fetchForecast maps HTTP errors with a reason', async () => {
  await withFetchStub(
    () => new Response(JSON.stringify({ reason: 'Invalid parameter' }), { status: 400 }),
    async () => {
      await assert.rejects(fetchForecast(HOME), /open-meteo error 400: Invalid parameter/);
    },
  );
});

test('fetchForecast maps HTTP errors without a JSON body', async () => {
  await withFetchStub(
    () => new Response('oops', { status: 500 }),
    async () => {
      await assert.rejects(fetchForecast(HOME), /open-meteo error 500$/);
    },
  );
});
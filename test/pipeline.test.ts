import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureForecast } from '../src/pipeline.js';
import { saveCache, forecastCachePath, loadCache } from '../src/weather.js';
import { heatForecast, rawPayload } from './fixtures.js';
import type { HeatwiseConfig } from '../src/config.js';

function config(dataDir: string): HeatwiseConfig {
  return {
    version: 1,
    dataDir,
    home: { name: 'TestHome', latitude: -33.9, longitude: 151.2 },
    household: [{ id: 'sam', name: 'Sam' }],
    contacts: [],
    pets: [],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
  };
}

function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-pipeline-'));
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

async function withFetchStub<T>(stub: (url: string) => Response, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = ((input: unknown) => Promise.resolve(stub(String(input)))) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
}

test('ensureForecast returns a fresh cache without a network call', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    saveCache(forecastCachePath(dataDir), {
      fetchedAt: new Date().toISOString(),
      sourceUrl: 'seed',
      forecast: heatForecast(),
    });
    await withFetchStub(
      () => {
        throw new Error('network must not be used');
      },
      async () => {
        const res = await ensureForecast(config(dataDir));
        assert.equal(res.fresh, true);
        assert.equal(res.fetched, false);
        assert.equal(res.cache.forecast.daily.time.length, 10);
      },
    );
  });
});

test('ensureForecast keeps a stale cache in offline mode', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    saveCache(forecastCachePath(dataDir), {
      fetchedAt: '2026-01-01T00:00:00.000Z',
      sourceUrl: 'seed',
      forecast: heatForecast(),
    });
    const res = await ensureForecast(config(dataDir), {
      offline: true,
      now: new Date('2026-10-22T06:00:00.000Z'),
    });
    assert.equal(res.fresh, false);
    assert.equal(res.fetched, false);
  });
});

test('ensureForecast fails offline without a cache', async () => {
  await withTempDir(async (dir) => {
    await assert.rejects(
      ensureForecast(config(join(dir, 'data')), { offline: true }),
      /no cached forecast/,
    );
  });
});

test('ensureForecast fetches and saves when the cache is missing', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    await withFetchStub(
      () => new Response(JSON.stringify(rawPayload()), { status: 200 }),
      async () => {
        const res = await ensureForecast(config(dataDir));
        assert.equal(res.fetched, true);
        assert.equal(res.fresh, true);
        const saved = loadCache(forecastCachePath(dataDir));
        assert.ok(saved);
        assert.equal(saved.forecast.timezone, 'Australia/Sydney');
      },
    );
  });
});

test('ensureForecast refetches when forced', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    saveCache(forecastCachePath(dataDir), {
      fetchedAt: new Date().toISOString(),
      sourceUrl: 'seed',
      forecast: heatForecast(),
    });
    let calls = 0;
    await withFetchStub(
      () => {
        calls += 1;
        return new Response(JSON.stringify(rawPayload()), { status: 200 });
      },
      async () => {
        const res = await ensureForecast(config(dataDir), { force: true });
        assert.equal(res.fetched, true);
        assert.equal(calls, 1);
      },
    );
  });
});
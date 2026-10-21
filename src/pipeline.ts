// Shared orchestration for CLI commands.

import type { HeatwiseConfig } from './config.js';
import type { ForecastCache } from './weather.js';
import { fetchForecast, forecastCachePath, isFresh, loadCache, saveCache } from './weather.js';

export const CACHE_HOURS_DEFAULT = 6;

export interface EnsureOptions {
  offline?: boolean;
  force?: boolean;
  now?: Date;
  maxAgeHours?: number;
}

export interface EnsureResult {
  cache: ForecastCache;
  fresh: boolean;
  fetched: boolean;
}

export async function ensureForecast(
  config: HeatwiseConfig,
  opts: EnsureOptions = {},
): Promise<EnsureResult> {
  const path = forecastCachePath(config.dataDir);
  const now = opts.now ?? new Date();
  const cached = loadCache(path);
  if (!opts.force && cached && isFresh(cached, now, opts.maxAgeHours ?? CACHE_HOURS_DEFAULT)) {
    return { cache: cached, fresh: true, fetched: false };
  }
  if (opts.offline) {
    if (cached) return { cache: cached, fresh: false, fetched: false };
    throw new Error('no cached forecast. Run "heatwise fetch", or drop --offline.');
  }
  const fetched = await fetchForecast({
    latitude: config.home.latitude,
    longitude: config.home.longitude,
  });
  saveCache(path, fetched);
  return { cache: fetched, fresh: true, fetched: true };
}
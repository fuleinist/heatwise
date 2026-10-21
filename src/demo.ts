// Offline demo: a synthetic heatwave scenario. No network use.

import type { HeatwiseConfig } from './config.js';
import type { Forecast } from './weather.js';
import { buildHeatReport } from './heat.js';
import type { HeatReport } from './heat.js';
import { buildPlan } from './plan.js';
import type { Plan } from './plan.js';

export const DEMO_TODAY = '2026-01-12';

// Riverbend is fictional. The scenario is a strong January heatwave.
export function demoForecast(): Forecast {
  const time = [
    '2026-01-09',
    '2026-01-10',
    '2026-01-11',
    '2026-01-12',
    '2026-01-13',
    '2026-01-14',
    '2026-01-15',
    '2026-01-16',
    '2026-01-17',
    '2026-01-18',
  ];
  const tMax = [29, 35, 38, 42, 44, 43, 39, 33, 26, 25];
  const tMin = [18, 22, 24, 27, 28, 27, 25, 20, 15, 14];
  const atMax = [30.5, 36.5, 39.5, 43.5, 45.5, 44.5, 40.5, 34.5, 27, 26];
  const atMin = [18.5, 22.5, 24.5, 27.5, 28.5, 27.5, 25.5, 20.5, 15.5, 14.5];
  const rh = [55, 50, 45, 40, 38, 40, 45, 55, 65, 70];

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
    latitude: -27.55,
    longitude: 151.95,
    timezone: 'Australia/Brisbane',
    utcOffsetSeconds: 36000,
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

export function demoConfig(): HeatwiseConfig {
  return {
    version: 1,
    dataDir: 'data',
    home: { name: 'Riverbend', latitude: -27.55, longitude: 151.95 },
    household: [
      { id: 'sam', name: 'Sam', age: 41 },
      { id: 'june', name: 'June', age: 78, flags: ['elderly'] },
      { id: 'mila', name: 'Mila', age: 1, flags: ['infant'] },
    ],
    contacts: [
      { id: 'ted', name: 'Ted', relationship: 'neighbour', flags: ['elderly', 'lives-alone'] },
    ],
    pets: ['Biscuit'],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
  };
}

export interface DemoResult {
  config: HeatwiseConfig;
  report: HeatReport;
  plan: Plan;
}

export function runDemo(): DemoResult {
  const config = demoConfig();
  const report = buildHeatReport(demoForecast(), {
    today: DEMO_TODAY,
    dayTempC: config.thresholds.dayTempC,
    nightTempC: config.thresholds.nightTempC,
  });
  const plan = buildPlan(report, config);
  return { config, report, plan };
}
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHeatReport,
  levelForScore,
  levelRank,
  isAtLeast,
  LEVELS,
} from '../src/heat.js';
import type { DayHeat } from '../src/heat.js';
import { heatForecast, mildForecast } from './fixtures.js';
import { localDateISO } from '../src/util.js';

const TODAY = '2026-01-12';

function index(days: DayHeat[]): Map<string, DayHeat> {
  const m = new Map<string, DayHeat>();
  for (const d of days) m.set(d.date, d);
  return m;
}

test('buildHeatReport covers every day in the forecast', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  assert.equal(report.days.length, 10);
  assert.equal(report.today, TODAY);
  assert.equal(report.dayTempC, 32);
  assert.equal(report.nightTempC, 20);
  assert.equal(report.days[0].date, '2026-01-10');
  assert.equal(report.days.at(-1)?.date, '2026-01-19');
});

test('buildHeatReport marks the heatwave run', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-11')?.runDay, null);
  assert.equal(byDate.get('2026-01-12')?.runDay, 1);
  assert.equal(byDate.get('2026-01-13')?.runDay, 2);
  assert.equal(byDate.get('2026-01-14')?.runDay, 3);
  assert.equal(byDate.get('2026-01-15')?.runDay, 4);
  assert.equal(byDate.get('2026-01-16')?.runDay, 5);
  assert.equal(byDate.get('2026-01-17')?.runDay, null);
  for (const d of ['2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16']) {
    assert.equal(byDate.get(d)?.runLength, 5);
  }
});

test('buildHeatReport assigns levels for the scenario', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  assert.deepEqual(
    report.days.map((d) => d.level),
    ['low', 'moderate', 'high', 'extreme', 'extreme', 'extreme', 'severe', 'low', 'low', 'low'],
  );
});

test('scores follow the documented model', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-10')?.score, 0.15);
  assert.equal(byDate.get('2026-01-12')?.score, 0.63);
  assert.equal(byDate.get('2026-01-13')?.score, 0.93);
  assert.equal(byDate.get('2026-01-14')?.score, 1);
  const day16 = byDate.get('2026-01-16')?.score ?? 0;
  assert.ok(Math.abs(day16 - 0.785) <= 0.006, `day 16 score ${day16}`);
});

test('hotDay and hotNight use the thresholds', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-11')?.hotDay, false);
  assert.equal(byDate.get('2026-01-11')?.hotNight, false);
  assert.equal(byDate.get('2026-01-12')?.hotDay, true);
  assert.equal(byDate.get('2026-01-12')?.hotNight, true);
  assert.equal(byDate.get('2026-01-17')?.hotDay, false);
  assert.equal(byDate.get('2026-01-17')?.hotNight, false);
});

test('reasons explain each stressed day', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.deepEqual(byDate.get('2026-01-10')?.reasons, []);
  assert.deepEqual(byDate.get('2026-01-12')?.reasons, [
    'daytime heat (feels 34 °C)',
    'hot night (min 21 °C)',
  ]);
  const day13 = byDate.get('2026-01-13')?.reasons ?? [];
  assert.ok(day13.includes('day 2 of a heat streak'));
});

test('hotWindow comes from the hourly series', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-10')?.hotWindow, null);
  assert.deepEqual(byDate.get('2026-01-14')?.hotWindow, { start: '08:00', end: '22:00' });
  assert.equal(byDate.get('2026-01-14')?.hoursOver30, 15);
});

test('coolEvening finds the ventilation window', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-14')?.coolEvening, null);
  assert.equal(byDate.get('2026-01-17')?.coolEvening, '19:00');
});

test('reliefDate finds the cool day after the run', () => {
  const midRun = buildHeatReport(heatForecast(), { today: '2026-01-13' });
  assert.equal(midRun.reliefDate, '2026-01-17');
  const beforeRun = buildHeatReport(heatForecast(), { today: '2026-01-10' });
  assert.equal(beforeRun.reliefDate, '2026-01-17');
  const after = buildHeatReport(heatForecast(), { today: '2026-01-17' });
  assert.equal(after.reliefDate, null);
});

test('mild weather keeps every day low with no relief event', () => {
  const report = buildHeatReport(mildForecast(), { today: TODAY });
  assert.ok(report.days.every((d: DayHeat) => d.level === 'low'));
  assert.ok(report.days.every((d: DayHeat) => d.runDay === null));
  assert.equal(report.reliefDate, null);
});

test('custom thresholds change stress flags and runs', () => {
  const report = buildHeatReport(heatForecast(), { today: TODAY, dayTempC: 28 });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-11')?.hotDay, true);
  assert.equal(byDate.get('2026-01-11')?.runDay, 1);
  assert.equal(byDate.get('2026-01-11')?.runLength, 6);
  assert.equal(byDate.get('2026-01-10')?.runDay, null);
});

test('a two-day stressed streak is not a run', () => {
  const f = heatForecast();
  f.daily.apparent_temperature_max[8] = 33;
  f.daily.temperature_2m_min[8] = 21;
  f.daily.apparent_temperature_max[9] = 33;
  f.daily.temperature_2m_min[9] = 21;
  const report = buildHeatReport(f, { today: TODAY });
  const byDate = index(report.days);
  assert.equal(byDate.get('2026-01-18')?.hotDay, true);
  assert.equal(byDate.get('2026-01-18')?.runDay, null);
  assert.equal(byDate.get('2026-01-19')?.runDay, null);
  assert.equal(byDate.get('2026-01-16')?.runDay, 5);
});

test('missing hourly data leaves windows empty', () => {
  const f = heatForecast();
  const keep = f.hourly.time.map((t) => !t.startsWith('2026-01-14'));
  f.hourly.time = f.hourly.time.filter((_, i) => keep[i]);
  f.hourly.temperature_2m = f.hourly.temperature_2m.filter((_, i) => keep[i]);
  f.hourly.apparent_temperature = f.hourly.apparent_temperature.filter((_, i) => keep[i]);
  f.hourly.relative_humidity_2m = f.hourly.relative_humidity_2m.filter((_, i) => keep[i]);
  const report = buildHeatReport(f, { today: TODAY });
  const day14 = report.days.find((d: DayHeat) => d.date === '2026-01-14');
  assert.equal(day14?.hotWindow, null);
  assert.equal(day14?.coolEvening, null);
  assert.equal(day14?.hoursOver30, 0);
});

test('today defaults to the home-local date', () => {
  const report = buildHeatReport(heatForecast());
  assert.equal(report.today, localDateISO(39600));
});

test('levelForScore maps scores to levels', () => {
  assert.equal(levelForScore(0), 'low');
  assert.equal(levelForScore(0.2499), 'low');
  assert.equal(levelForScore(0.25), 'moderate');
  assert.equal(levelForScore(0.4499), 'moderate');
  assert.equal(levelForScore(0.45), 'high');
  assert.equal(levelForScore(0.6499), 'high');
  assert.equal(levelForScore(0.65), 'severe');
  assert.equal(levelForScore(0.8499), 'severe');
  assert.equal(levelForScore(0.85), 'extreme');
  assert.equal(levelForScore(1), 'extreme');
});

test('level helpers rank and compare', () => {
  assert.deepEqual([...LEVELS], ['low', 'moderate', 'high', 'severe', 'extreme']);
  assert.equal(levelRank('low'), 0);
  assert.equal(levelRank('extreme'), 4);
  assert.equal(isAtLeast('high', 'moderate'), true);
  assert.equal(isAtLeast('low', 'moderate'), false);
  assert.equal(isAtLeast('extreme', 'severe'), true);
});
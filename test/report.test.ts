import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatReport } from '../src/heat.js';
import { buildPlan } from '../src/plan.js';
import { renderPlanText, renderRiskText, PHASE_LABELS } from '../src/report.js';
import type { HeatwiseConfig } from '../src/config.js';
import { heatForecast } from './fixtures.js';

function config(): HeatwiseConfig {
  return {
    version: 1,
    dataDir: 'data',
    home: { name: 'TestHome', latitude: -33.9, longitude: 151.2 },
    household: [{ id: 'june', name: 'June', age: 78, flags: ['elderly'] }],
    contacts: [{ id: 'ted', name: 'Ted', flags: ['elderly', 'lives-alone'] }],
    pets: ['Biscuit'],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
  };
}

function report() {
  return buildHeatReport(heatForecast(), { today: '2026-01-12' });
}

test('renderRiskText shows the table and the marker', () => {
  const text = renderRiskText(report(), { name: 'TestHome' });
  assert.ok(text.includes('Heat risk — TestHome (Australia/Sydney)'));
  assert.ok(text.includes('Today: 2026-01-12.'));
  assert.ok(text.includes('* 2026-01-12'));
  assert.ok(text.includes('no stress'));
  assert.ok(text.includes('daytime heat (feels 34 °C)'));
  assert.ok(text.includes('Relief: 2026-01-17.'));
});

test('renderRiskText lists every day', () => {
  const text = renderRiskText(report());
  const dayLines = text.split('\n').filter((l) => /^[* ] \d{4}-\d{2}-\d{2}/.test(l));
  assert.equal(dayLines.length, 10);
});

test('renderPlanText shows days, phases, checks, and notes', () => {
  const plan = buildPlan(report(), config());
  const text = renderPlanText(plan, { name: 'TestHome' });
  assert.ok(text.includes('Heatwise plan — TestHome (Australia/Sydney)'));
  assert.ok(text.includes('== 2026-01-12 — High heat risk'));
  assert.ok(text.includes(PHASE_LABELS.prepare));
  assert.ok(text.includes(PHASE_LABELS.during));
  assert.ok(text.includes(PHASE_LABELS.evening));
  assert.ok(text.includes('- 09:00  Ted (older adult, lives alone)'));
  assert.ok(text.includes('June (older adult):'));
  assert.ok(text.includes('Pets (Biscuit):'));
});

test('renderPlanText explains an empty window', () => {
  const stale = buildHeatReport(heatForecast(), { today: '2026-02-01' });
  const plan = buildPlan(stale, config());
  const text = renderPlanText(plan);
  assert.ok(text.includes('No upcoming days in the forecast.'));
});

test('renderPlanText keeps low days short', () => {
  const plan = buildPlan(report(), config());
  const text = renderPlanText(plan);
  const block = text.split('== 2026-01-18')[1] ?? '';
  assert.ok(block.includes('Low heat risk'));
  assert.ok(!block.includes('Get ready'));
  assert.ok(!block.includes('Check-ins:'));
});
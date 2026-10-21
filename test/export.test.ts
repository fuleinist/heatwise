import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatReport } from '../src/heat.js';
import { buildPlan } from '../src/plan.js';
import { renderPlanMarkdown, renderPlanHtml, renderRiskCsv } from '../src/export.js';
import type { HeatwiseConfig } from '../src/config.js';
import { heatForecast } from './fixtures.js';

function config(over: Partial<HeatwiseConfig> = {}): HeatwiseConfig {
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
    ...over,
  };
}

function report() {
  return buildHeatReport(heatForecast(), { today: '2026-01-12' });
}

test('renderPlanMarkdown writes a full sheet', () => {
  const plan = buildPlan(report(), config());
  const md = renderPlanMarkdown(plan, { name: 'TestHome' });
  assert.ok(md.startsWith('# Heatwise plan'));
  assert.ok(md.includes('## 2026-01-12 — High heat risk'));
  assert.ok(md.includes('**Check-ins**'));
  assert.ok(md.includes('- 09:00 — Ted (older adult, lives alone)'));
  assert.ok(md.includes('**Notes**'));
  assert.ok(md.includes('General planning help, not medical advice.'));
});

test('renderPlanHtml writes a self-contained page', () => {
  const plan = buildPlan(report(), config());
  const html = renderPlanHtml(plan, { name: 'TestHome' });
  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('<style>'));
  assert.ok(html.includes('</html>'));
  assert.ok(!html.includes('<script'));
  assert.equal(html.split('<section').length - 1, 7);
  assert.ok(html.includes('High heat risk'));
  assert.ok(html.includes('class="badge"'));
});

test('renderPlanHtml escapes markup', () => {
  const plan = buildPlan(report(), config());
  const html = renderPlanHtml(plan, { name: '<Home & Co>' });
  assert.ok(html.includes('&lt;Home &amp; Co&gt;'));
  assert.ok(!html.includes('<Home & Co>'));
});

test('renderRiskCsv writes the documented header and one row per day', () => {
  const csv = renderRiskCsv(report());
  const lines = csv.split('\n');
  assert.equal(lines[0], 'date,level,score,at_max_c,t_min_c,hot_day,hot_night,run_day,check_ins');
  assert.equal(lines.length, 11);
  const row = lines.find((l) => l.startsWith('2026-01-14,'));
  assert.ok(row);
  const cells = (row as string).split(',');
  assert.equal(cells.length, 9);
  assert.equal(cells[1], 'extreme');
  assert.equal(cells[2], '1.00');
  assert.equal(cells[7], '3');
});

test('renderRiskCsv uses the plan for check-in counts', () => {
  const r = report();
  const plan = buildPlan(r, config());
  const csv = renderRiskCsv(r, plan);
  const high = csv.split('\n').find((l) => l.startsWith('2026-01-12,'));
  assert.ok(high);
  assert.equal((high as string).split(',')[8], '2');
  const before = csv.split('\n').find((l) => l.startsWith('2026-01-10,'));
  assert.ok(before);
  assert.equal((before as string).split(',')[8], '0');
  assert.equal((before as string).split(',')[7], '');
});
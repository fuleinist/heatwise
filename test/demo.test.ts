import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoForecast, demoConfig, runDemo, DEMO_TODAY } from '../src/demo.js';
import { validateConfig } from '../src/config.js';

test('demoForecast covers ten days in Brisbane', () => {
  const f = demoForecast();
  assert.equal(f.timezone, 'Australia/Brisbane');
  assert.equal(f.daily.time.length, 10);
  assert.equal(f.hourly.time.length, 240);
  assert.equal(f.daily.time[0], '2026-01-09');
});

test('demoConfig passes validation', () => {
  const { errors } = validateConfig(demoConfig());
  assert.deepEqual(errors, []);
});

test('runDemo builds a heatwave report', () => {
  const { report } = runDemo();
  assert.equal(report.today, DEMO_TODAY);
  assert.ok(report.days.some((d) => d.level === 'extreme'));
  assert.equal(report.reliefDate, '2026-01-17');
  const today = report.days.find((d) => d.date === DEMO_TODAY);
  assert.ok(today);
  assert.ok(today.runDay !== null && today.runDay >= 2, `runDay ${today.runDay}`);
});

test('runDemo builds a plan with check-ins and actions', () => {
  const { plan } = runDemo();
  assert.equal(plan.days.length, 7);
  const first = plan.days[0];
  assert.ok(first.checkIns.length >= 2);
  assert.ok(first.actions.length >= 5);
  assert.ok(first.notes.length >= 1);
});

test('runDemo is deterministic', () => {
  const a = runDemo();
  const b = runDemo();
  assert.equal(JSON.stringify(a.report), JSON.stringify(b.report));
  assert.equal(JSON.stringify(a.plan), JSON.stringify(b.plan));
});
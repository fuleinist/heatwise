import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatReport } from '../src/heat.js';
import { buildPlan, missingCheckIns, dueCheckInsForToday } from '../src/plan.js';
import type { DayPlan } from '../src/plan.js';
import type { HeatwiseConfig } from '../src/config.js';
import type { CheckInEntry } from '../src/checkins.js';
import { parseCheckIn } from '../src/checkins.js';
import { heatForecast, mildForecast } from './fixtures.js';

function config(over: Partial<HeatwiseConfig> = {}): HeatwiseConfig {
  return {
    version: 1,
    dataDir: 'data',
    home: { name: 'Home', latitude: -33.9, longitude: 151.2 },
    household: [
      { id: 'sam', name: 'Sam' },
      { id: 'june', name: 'June', age: 78, flags: ['elderly'] },
    ],
    contacts: [
      { id: 'ted', name: 'Ted', flags: ['elderly', 'lives-alone'] },
      { id: 'bo', name: 'Bo' },
    ],
    pets: ['Biscuit'],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
    ...over,
  };
}

function checkEntry(over: Record<string, unknown> = {}): CheckInEntry {
  return parseCheckIn({
    id: 'c-20260112-9',
    date: '2026-01-12',
    time: '09:00',
    contactId: 'ted',
    status: 'ok',
    loggedAt: '2026-01-12T09:00:00.000Z',
    ...over,
  }) as CheckInEntry;
}

function day(plan: { days: DayPlan[] }, date: string): DayPlan {
  const d = plan.days.find((x) => x.date === date);
  assert.ok(d, `plan day ${date} missing`);
  return d;
}

test('buildPlan covers the next seven days', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  assert.equal(plan.days.length, 7);
  assert.equal(plan.days[0].date, '2026-01-12');
  assert.equal(plan.days.at(-1)?.date, '2026-01-18');
  assert.equal(plan.today, '2026-01-12');
  assert.equal(plan.reliefDate, '2026-01-17');
});

test('buildPlan respects the days option and the config', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  assert.equal(buildPlan(report, config(), { days: 3 }).days.length, 3);
  assert.equal(buildPlan(report, config({ plan: { days: 2, checkInWindows: ['08:00', '20:00'] } })).days.length, 2);
});

test('buildPlan carries the level of each day', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  assert.deepEqual(
    plan.days.map((d) => d.level),
    ['high', 'extreme', 'extreme', 'extreme', 'severe', 'low', 'low'],
  );
});

test('high days add charge, pet, and peak-hour actions', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const texts = day(plan, '2026-01-12').actions.map((a) => a.text);
  assert.ok(texts.some((t) => t.includes('Charge phones')));
  assert.ok(texts.some((t) => t.includes('Biscuit')));
  assert.ok(texts.some((t) => t.includes('Hottest hours near')));
});

test('extreme days add the emergency actions', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const texts = day(plan, '2026-01-13').actions.map((a) => a.text);
  assert.ok(texts.some((t) => t.includes('emergency')));
  assert.ok(texts.some((t) => t.includes('11:00–17:00')));
  assert.ok(texts.some((t) => t.includes('000')));
});

test('moderate days keep the basic actions only', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-11' });
  const plan = buildPlan(report, config());
  const texts = day(plan, '2026-01-11').actions.map((a) => a.text);
  assert.ok(texts.some((t) => t.includes('Close blinds')));
  assert.ok(!texts.some((t) => t.includes('Charge phones')));
  assert.ok(!texts.some((t) => t.includes('emergency')));
});

test('low days keep no actions and no notes', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  assert.deepEqual(day(plan, '2026-01-18').actions, []);
  assert.deepEqual(day(plan, '2026-01-18').notes, []);
});

test('notes carry the flag guidance for people and pets', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const notes = day(plan, '2026-01-12').notes;
  assert.ok(notes.some((n) => n.startsWith('June (older adult):')));
  assert.ok(notes.some((n) => n.startsWith('Ted (')));
  assert.ok(notes.some((n) => n.startsWith('Pets (Biscuit):')));
});

test('relief day carries its headline and note', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const relief = day(plan, '2026-01-17');
  assert.ok(relief.headline.includes('Cool change arrives'));
  assert.ok(relief.actions.some((a) => a.text.includes('cool change')));
});

test('check-ins follow the level and skip unflagged contacts', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const high = day(plan, '2026-01-12').checkIns;
  assert.equal(high.length, 2);
  assert.deepEqual(high.map((t) => t.time), ['09:00', '19:00']);
  assert.ok(high.every((t) => t.contactId === 'ted'));
  const low = day(plan, '2026-01-18').checkIns;
  assert.deepEqual(low, []);
  const moderateReport = buildHeatReport(heatForecast(), { today: '2026-01-11' });
  const moderate = day(buildPlan(moderateReport, config()), '2026-01-11').checkIns;
  assert.equal(moderate.length, 1);
  assert.equal(moderate[0].time, '09:00');
});

test('missingCheckIns covers each half of the day', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const today = day(plan, '2026-01-12');
  assert.equal(missingCheckIns(today, []).length, 2);
  assert.equal(missingCheckIns(today, [checkEntry()]).length, 1);
  const evening = missingCheckIns(today, [checkEntry({ time: '19:30' })]);
  assert.equal(evening.length, 1);
  assert.equal(evening[0].time, '09:00');
  const both = missingCheckIns(today, [checkEntry(), checkEntry({ id: 'c-20260112-10', time: '19:30' })]);
  assert.deepEqual(both, []);
});

test('dueCheckInsForToday reads the today plan', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  const due = dueCheckInsForToday(plan, [checkEntry({ time: '19:30' })]);
  assert.equal(due.length, 1);
  assert.equal(due[0].time, '09:00');
});

test('mild weather keeps the plan quiet', () => {
  const report = buildHeatReport(mildForecast(), { today: '2026-01-12' });
  const plan = buildPlan(report, config());
  for (const d of plan.days) {
    assert.deepEqual(d.actions, []);
    assert.deepEqual(d.checkIns, []);
    assert.deepEqual(d.notes, []);
  }
});

test('a stale forecast leaves no upcoming days', () => {
  const report = buildHeatReport(heatForecast(), { today: '2026-02-01' });
  const plan = buildPlan(report, config());
  assert.deepEqual(plan.days, []);
});
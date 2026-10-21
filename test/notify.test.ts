import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatReport } from '../src/heat.js';
import { buildPlan } from '../src/plan.js';
import { buildNotifyMessage, sendNotify } from '../src/notify.js';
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

function plan(today: string) {
  return buildPlan(buildHeatReport(heatForecast(), { today }), config());
}

test('buildNotifyMessage summarises the day', () => {
  const m = buildNotifyMessage(plan('2026-01-12'));
  assert.equal(m.title, 'Heatwise: 2026-01-12 — high heat risk');
  assert.ok(m.body.includes('High heat risk'));
  assert.ok(m.body.includes('Do: '));
  assert.ok(m.body.includes('Check on: Ted 09:00, Ted 19:00.'));
  assert.ok(m.body.includes('Relief: cool change due 2026-01-17.'));
  assert.equal(m.priority, 4);
});

test('buildNotifyMessage raises priority for extreme days', () => {
  const m = buildNotifyMessage(plan('2026-01-13'));
  assert.equal(m.priority, 5);
});

test('buildNotifyMessage handles an empty forecast', () => {
  const m = buildNotifyMessage(plan('2026-02-01'));
  assert.ok(m.title.includes('no upcoming days'));
  assert.equal(m.priority, 2);
});

test('sendNotify dry run sends nothing', async () => {
  const orig = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return new Response('', { status: 200 });
  }) as typeof fetch;
  try {
    const res = await sendNotify({ server: 'https://ntfy.sh', topic: 't' }, buildNotifyMessage(plan('2026-01-12')), { dryRun: true });
    assert.equal(res.ok, true);
    assert.equal(res.dryRun, true);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = orig;
  }
});

test('sendNotify posts the JSON payload', async () => {
  const orig = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response('{"ok":true}', { status: 200 });
  }) as typeof fetch;
  try {
    const res = await sendNotify(
      { server: 'https://ntfy.sh/', topic: 'tests' },
      { title: 't', body: 'b', priority: 4, tags: ['thermometer'] },
    );
    assert.equal(res.ok, true);
    assert.equal(res.dryRun, false);
    assert.equal(res.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://ntfy.sh');
    const payload = JSON.parse(String(calls[0].init?.body));
    assert.equal(payload.topic, 'tests');
    assert.equal(payload.title, 't');
    assert.equal(payload.message, 'b');
    assert.equal(payload.priority, 4);
  } finally {
    globalThis.fetch = orig;
  }
});

test('sendNotify reports a failed send', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response('no', { status: 500 })) as typeof fetch;
  try {
    const res = await sendNotify({ server: 'https://ntfy.sh', topic: 't' }, { title: 't', body: 'b', priority: 3, tags: [] });
    assert.equal(res.ok, false);
    assert.equal(res.status, 500);
  } finally {
    globalThis.fetch = orig;
  }
});
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/cli.js';
import { saveCache, forecastCachePath } from '../src/weather.js';
import { heatForecast, rawPayload } from './fixtures.js';

const NOW = '2026-01-12T10:00:00+11:00';

async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const logOrig = console.log;
  const errOrig = console.error;
  console.log = (...a: unknown[]) => {
    out.push(a.map((x) => String(x)).join(' '));
  };
  console.error = (...a: unknown[]) => {
    err.push(a.map((x) => String(x)).join(' '));
  };
  try {
    const code = await main(args);
    return { code, out: out.join('\n'), err: err.join('\n') };
  } finally {
    console.log = logOrig;
    console.error = errOrig;
  }
}

function withTempDir(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-cli-'));
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

function makeConfig(dir: string, over: Record<string, unknown> = {}): string {
  const cfg = {
    version: 1,
    dataDir: join(dir, 'data'),
    home: { name: 'TestHome', latitude: -33.9, longitude: 151.2 },
    household: [{ id: 'sam', name: 'Sam' }],
    contacts: [{ id: 'ted', name: 'Ted', flags: ['elderly', 'lives-alone'] }],
    pets: [],
    thresholds: { dayTempC: 32, nightTempC: 20 },
    plan: { days: 7, checkInWindows: ['09:00', '19:00'] },
    notify: { server: 'https://ntfy.sh', topic: '' },
    ...over,
  };
  const p = join(dir, 'heatwise.json');
  writeFileSync(p, JSON.stringify(cfg, null, 2), 'utf8');
  return p;
}

function seedCache(dir: string): void {
  saveCache(forecastCachePath(join(dir, 'data')), {
    fetchedAt: new Date().toISOString(),
    sourceUrl: 'seed',
    forecast: heatForecast(),
  });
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

test('help and version', async () => {
  const help = await run(['-h']);
  assert.equal(help.code, 0);
  assert.ok(help.out.includes('Usage: heatwise'));
  assert.ok(help.out.includes('blackout'));
  const version = await run(['-v']);
  assert.equal(version.code, 0);
  assert.ok(version.out.includes('heatwise 0.1.0'));
});

test('no command prints usage and fails', async () => {
  const r = await run([]);
  assert.equal(r.code, 2);
  assert.ok(r.out.includes('Usage: heatwise'));
});

test('unknown command fails', async () => {
  const r = await run(['frobnicate']);
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('unknown command'));
});

test('bad options fail early', async () => {
  const r = await run(['risk', '--days', '99']);
  assert.equal(r.code, 2);
  assert.ok(r.err.includes('--days'));
});

test('init writes a template and refuses overwrite', async () => {
  await withTempDir(async (dir) => {
    const p = join(dir, 'heatwise.json');
    const first = await run(['init', '--config', p]);
    assert.equal(first.code, 0);
    assert.ok(existsSync(p));
    const second = await run(['init', '--config', p]);
    assert.equal(second.code, 1);
    assert.ok(second.err.includes('already exists'));
    const third = await run(['init', '--config', p, '--force']);
    assert.equal(third.code, 0);
  });
});

test('validate reports OK and JSON', async () => {
  await withTempDir(async (dir) => {
    const p = join(dir, 'heatwise.json');
    await run(['init', '--config', p]);
    const r = await run(['validate', '--config', p]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('OK: 1 warning(s).'));
    const j = await run(['validate', '--config', p, '--json']);
    const parsed = JSON.parse(j.out);
    assert.equal(parsed.ok, true);
  });
});

test('validate reports errors', async () => {
  await withTempDir(async (dir) => {
    const p = join(dir, 'heatwise.json');
    writeFileSync(p, JSON.stringify({ version: 1, home: { latitude: 999, longitude: 0 }, household: [] }), 'utf8');
    const r = await run(['validate', '--config', p]);
    assert.equal(r.code, 3);
    assert.ok(r.out.includes('error: home.latitude'));
    const badJson = join(dir, 'bad.json');
    writeFileSync(badJson, '{oops', 'utf8');
    const p3 = await run(['plan', '--config', badJson]);
    assert.equal(p3.code, 3);
    assert.ok(p3.err.includes('not valid JSON'));
  });
});

test('fetch downloads and saves the cache', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    await withFetchStub(
      () => new Response(JSON.stringify(rawPayload()), { status: 200 }),
      async () => {
        const r = await run(['fetch', '--config', p, '--now', NOW]);
        assert.equal(r.code, 0);
        assert.ok(r.out.includes('Fetched 2 days (2026-10-21..2026-10-22)'));
        assert.ok(existsSync(forecastCachePath(join(dir, 'data'))));
      },
    );
  });
});

test('risk shows the table for the seeded forecast', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['risk', '--config', p, '--offline', '--now', NOW]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('* 2026-01-12'));
    assert.ok(r.out.includes('high'));
  });
});

test('risk prints JSON on request', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['risk', '--config', p, '--offline', '--now', NOW, '--json']);
    const parsed = JSON.parse(r.out);
    assert.equal(parsed.today, '2026-01-12');
    assert.equal(parsed.days.length, 10);
  });
});

test('offline commands fail without a cache', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    const r = await run(['plan', '--config', p, '--offline']);
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('no cached forecast'));
  });
});

test('plan shows days and check-ins', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['plan', '--config', p, '--offline', '--now', NOW]);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('== 2026-01-12'));
    assert.ok(r.out.includes('Check-ins:'));
    assert.ok(r.out.includes('Ted (older adult, lives alone)'));
  });
});

test('plan respects --days', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['plan', '--config', p, '--offline', '--now', NOW, '--days', '2']);
    assert.equal((r.out.match(/== 2026-/g) ?? []).length, 2);
  });
});

test('check --due lists outstanding checks', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['check', '--config', p, '--offline', '--now', NOW, '--due']);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('09:00  Ted (older adult, lives alone)'));
    assert.ok(r.out.includes('19:00  Ted (older adult, lives alone)'));
  });
});

test('check logs entries and tracks the day', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const first = await run(['check', '--config', p, '--offline', '--now', NOW, '--contact', 'ted', '--status', 'ok']);
    assert.equal(first.code, 0);
    assert.ok(first.out.includes('Logged c-20260112-1: Ted — ok at 10:00 on 2026-01-12.'));
    assert.ok(first.out.includes('Still due: Ted 19:00.'));
    const second = await run([
      'check', '--config', p, '--offline', '--now', NOW,
      '--contact', 'ted', '--status', 'need-help', '--time', '19:30', '--note', 'needs a fan',
    ]);
    assert.equal(second.code, 0);
    assert.ok(second.out.includes('All check-ins done for that day.'));
    const due = await run(['check', '--config', p, '--offline', '--now', NOW, '--due']);
    assert.ok(due.out.includes('No check-ins due today.'));
    const list = await run(['check', '--config', p, '--offline', '--now', NOW, '--list']);
    assert.ok(list.out.includes('needs a fan'));
  });
});

test('check rejects bad input', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const noArgs = await run(['check', '--config', p, '--offline', '--now', NOW]);
    assert.equal(noArgs.code, 1);
    assert.ok(noArgs.err.includes('--contact is required'));
    const badContact = await run(['check', '--config', p, '--offline', '--now', NOW, '--contact', 'xyz', '--status', 'ok']);
    assert.equal(badContact.code, 1);
    assert.ok(badContact.err.includes('unknown contact'));
  });
});

test('export writes markdown, HTML, and CSV', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const md = await run(['export', '--config', p, '--offline', '--now', NOW]);
    assert.equal(md.code, 0);
    const mdPath = join(dir, 'data', 'export', 'plan-2026-01-12.md');
    assert.ok(existsSync(mdPath));
    assert.ok(readFileSync(mdPath, 'utf8').startsWith('# Heatwise plan'));
    const html = await run(['export', '--config', p, '--offline', '--now', NOW, '--format', 'html']);
    assert.equal(html.code, 0);
    const htmlPath = join(dir, 'data', 'export', 'plan-2026-01-12.html');
    assert.ok(readFileSync(htmlPath, 'utf8').startsWith('<!doctype html>'));
    const csv = await run(['export', '--config', p, '--offline', '--now', NOW, '--format', 'csv']);
    assert.equal(csv.code, 0);
    const csvPath = join(dir, 'data', 'export', 'risk-2026-01-12.csv');
    const lines = readFileSync(csvPath, 'utf8').trim().split('\n');
    assert.equal(lines[0], 'date,level,score,at_max_c,t_min_c,hot_day,hot_night,run_day,check_ins');
    assert.equal(lines.length, 11);
  });
});

test('notify dry run prints the alert', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['notify', '--config', p, '--offline', '--now', NOW, '--dry-run']);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('[dry-run]'));
    assert.ok(r.out.includes('Heatwise: 2026-01-12'));
    assert.ok(r.out.includes('Check on: Ted 09:00, Ted 19:00.'));
  });
});

test('notify needs a topic without dry-run', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const r = await run(['notify', '--config', p, '--offline', '--now', NOW]);
    assert.equal(r.code, 1);
    assert.ok(r.err.includes('notify.topic is empty'));
  });
});

test('demo runs offline and writes HTML', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'heatwise-demo-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const r = await run(['demo']);
    assert.equal(r.code, 0);
    assert.ok(r.out.includes('Riverbend'));
    assert.ok(r.out.includes('Demo used no network.'));
    assert.ok(existsSync(join(dir, 'data', 'demo', 'plan.html')));
  } finally {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('blackout prints JSON with blocks and text output', async () => {
  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const j = await run([
      'blackout',
      '--config',
      p,
      '--offline',
      '--now',
      '2026-01-12T18:00:00+11:00',
      '--json',
    ]);
    assert.equal(j.code, 0);
    const parsed = JSON.parse(j.out);
    assert.ok(Array.isArray(parsed.blocks));
    assert.equal(parsed.blocks.length, 2);
    assert.equal(parsed.blocks[0].action, 'shut');
    assert.equal(parsed.blocks[1].action, 'ventilate');

    const text = await run([
      'blackout',
      '--config',
      p,
      '--offline',
      '--now',
      '2026-01-12T18:00:00+11:00',
    ]);
    assert.equal(text.code, 0);
    assert.ok(text.out.includes('Blackout cooling plan'));
    assert.ok(text.out.includes('Cooling centre: none loaded.'));
  });
});

test('blackout validates options and centres file', async () => {
  const badHours = await run(['blackout', '--hours', '99']);
  assert.equal(badHours.code, 2);
  assert.ok(badHours.err.includes('--hours'));

  const badIndoor = await run(['blackout', '--indoor', '99']);
  assert.equal(badIndoor.code, 2);
  assert.ok(badIndoor.err.includes('--indoor'));

  await withTempDir(async (dir) => {
    const p = makeConfig(dir);
    seedCache(dir);
    const missing = await run([
      'blackout',
      '--config',
      p,
      '--offline',
      '--now',
      '2026-01-12T18:00:00+11:00',
      '--centres',
      join(dir, 'missing-centres.json'),
    ]);
    assert.equal(missing.code, 1);
    assert.ok(missing.err.includes('cannot read cooling centres file'));

    const withCentres = await run([
      'blackout',
      '--config',
      p,
      '--offline',
      '--now',
      '2026-01-12T18:00:00+11:00',
      '--centres',
      join(process.cwd(), 'examples', 'cooling-centres.example.json'),
      '--json',
    ]);
    assert.equal(withCentres.code, 0);
    const parsed = JSON.parse(withCentres.out);
    assert.ok(parsed.coolingCentre);
    assert.equal(typeof parsed.coolingCentre.name, 'string');
    assert.equal(typeof parsed.coolingCentre.distanceKm, 'number');
  });
});